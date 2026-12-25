import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import AgoraRTC from "agora-rtc-sdk-ng";
import type { IAgoraRTCClient, IMicrophoneAudioTrack } from "agora-rtc-sdk-ng";
import type { Socket } from "socket.io-client";
import { getAdminToken, getClientId, request } from "../lib/api";
import type { AgoraTokenResponse, Config, Group, Participant, PresenceJoinReply } from "../types";
import type { RoomChatEvents } from "./useRoomChat";

AgoraRTC.setLogLevel(4);

function createUid() {
  return Math.floor(100000 + Math.random() * 900000000);
}

interface CallSessionOptions {
  group: Group;
  displayName: string;
  avatar: string;
  socket: Socket | null;
  config: Config;
  passcode: string;
  invite?: string;
  admission?: string;
  onAccessDenied: (message: string) => void;
  onLeave: () => void;
  chat: RoomChatEvents;
  /** Sets the room-wide error message without auto-dismiss. */
  setError: (message: string) => void;
  /** Shows a room-wide error message that clears itself. */
  showToast: (message: string) => void;
}

/**
 * The lifecycle of being in a room: join presence over the socket, fetch an
 * Agora token, connect voice and publish the mic, follow who is speaking,
 * and tear it all down on leave, kick, takeover or room deletion.
 */
export function useCallSession({
  group,
  displayName,
  avatar,
  socket,
  config,
  passcode,
  invite = "",
  admission = "",
  onAccessDenied,
  onLeave,
  chat,
  setError,
  showToast,
}: CallSessionOptions) {
  const uid = useMemo(createUid, []);
  const clientRef = useRef<IAgoraRTCClient | null>(null);
  const audioTrackRef = useRef<IMicrophoneAudioTrack | null>(null);
  const [participants, setParticipants] = useState<Participant[]>(group.participants || []);
  const [joined, setJoined] = useState(false);
  const [joining, setJoining] = useState(true);
  const [micEnabled, setMicEnabled] = useState(true);
  const [micStatus, setMicStatus] = useState("Checking microphone");
  const [status, setStatus] = useState("Connecting");
  const [micVolume, setMicVolume] = useState(100);
  const [speakingMap, setSpeakingMap] = useState<Record<string, boolean>>({});
  // Which remote uids are actually in the voice channel (user-joined) and which
  // of them currently publish audio (user-published). Someone in the room who
  // never shows up here has no working voice connection.
  const [remoteVoice, setRemoteVoice] = useState<Record<string, { joined: boolean; audio: boolean }>>({});
  // Agora's last-mile quality for this connection, 0 (unknown) to 6 (down):
  // the worse of uplink and downlink, reported every ~2 s once joined.
  const [networkQuality, setNetworkQuality] = useState(0);

  // Tell everyone else when your mic turns on/off. Do it over the socket so it
  // is visible even if Agora voice never connected.
  useEffect(() => {
    if (!socket) return;
    socket.emit("presence:mic", { muted: !micEnabled });
  }, [socket, micEnabled, joined]);

  async function cleanupAgora() {
    const client = clientRef.current;
    const tracks = [audioTrackRef.current].filter(Boolean) as IMicrophoneAudioTrack[];
    if (client) {
      if (tracks.length) {
        try { await client.unpublish(tracks); } catch {}
      }
      try { await client.leave(); } catch {}
      client.removeAllListeners?.();
    }
    tracks.forEach((track) => {
      try { track.stop(); track.close(); } catch {}
    });
    clientRef.current = null;
    audioTrackRef.current = null;
    setJoined(false);
    setRemoteVoice({});
    setNetworkQuality(0);
  }

  useEffect(() => {
    let disposed = false;
    let deleteTimer: ReturnType<typeof setTimeout> | null = null;

    function updatePresence(nextGroup: Group) {
      if (nextGroup?.id === group.id) {
        setParticipants(nextGroup.participants || []);
      }
    }

    function handleDeleted(payload: { id: string }) {
      if (payload?.id === group.id) {
        setError("This room was closed by the admin.");
        cleanupAgora();
        deleteTimer = setTimeout(() => onLeave(), 1500);
      }
    }

    function joinPresence(): Promise<PresenceJoinReply> {
      if (!socket) {
        return Promise.resolve({ ok: false, error: "Presence server is not ready." });
      }
      return new Promise<PresenceJoinReply>((resolve) => {
        const timer = window.setTimeout(
          () => resolve({ ok: false, error: "Could not reach the presence server." }), 5000
        );
        socket.emit(
          "presence:join",
          { groupId: group.id, displayName, uid, passcode, invite, admission, adminToken: getAdminToken(), avatar, clientId: getClientId() },
          (reply: PresenceJoinReply) => {
            window.clearTimeout(timer);
            resolve(reply);
          }
        );
      });
    }

    async function startCall() {
      if (!socket) {
        setStatus("Waiting for server");
        setJoining(true);
        return;
      }
      try {
        setJoining(true);
        setError("");
        setStatus("Connecting");
        const presence = await joinPresence();
        if (disposed) return;
        if (!presence.ok && presence.accessDenied) {
          onAccessDenied(presence.error || "You need access to this room.");
          return;
        }
        if (!presence.ok) throw new Error(presence.error || "Could not join this room.");
        setParticipants(presence.group?.participants || []);
        chat.loadHistory();
        if (!config.agoraAppId) { setStatus("Waiting for Agora"); return; }
        setStatus("Starting voice");
        const tokenResponse = await request<AgoraTokenResponse>("/api/agora/token", {
          method: "POST",
          body: { groupId: group.id, uid, ticket: presence.joinTicket },
        });
        if (disposed) return;
        const client = AgoraRTC.createClient({ mode: "rtc", codec: "vp8" });
        client.enableAudioVolumeIndicator();
        clientRef.current = client;

        const trackRemote = (
          remoteUid: string | number,
          patch: Partial<{ joined: boolean; audio: boolean }>
        ) => {
          if (disposed) return;
          const key = String(remoteUid);
          setRemoteVoice((prev) => {
            const current = prev[key] || { joined: false, audio: false };
            return { ...prev, [key]: { ...current, ...patch } };
          });
        };

        // Users who were already in the channel before us.
        client.on("published-user-list", (users) => {
          users.forEach((u) => trackRemote(u.uid, { joined: true, audio: !!u.hasAudio }));
        });
        client.on("user-joined", (user) => trackRemote(user.uid, { joined: true }));
        client.on("user-left", (user) => trackRemote(user.uid, { joined: false, audio: false }));
        client.on("user-published", async (user, mediaType) => {
          if (mediaType === "audio") trackRemote(user.uid, { joined: true, audio: true });
          if (mediaType !== "audio") return;
          await client.subscribe(user, mediaType);
          user.audioTrack?.play();
        });
        client.on("user-unpublished", (user, mediaType) => {
          if (mediaType === "audio") trackRemote(user.uid, { audio: false });
        });
        client.on("network-quality", (stats) => {
          if (disposed) return;
          setNetworkQuality(Math.max(stats.uplinkNetworkQuality, stats.downlinkNetworkQuality));
        });
        client.on("volume-indicator", (volumes: Array<{ uid: string | number; level: number }>) => {
          if (disposed) return;
          const next: Record<string, boolean> = {};
          volumes.forEach((v) => {
            if (v.level > 5) next[String(v.uid)] = true;
          });
          const localTrack = audioTrackRef.current;
          if (localTrack) {
            try {
              if (localTrack.getVolumeLevel() > 0.05) next[String(uid)] = true;
            } catch {}
          }
          setSpeakingMap(next);
        });
        let audioTrack: IMicrophoneAudioTrack | null = null;
        try {
          setMicStatus("Requesting mic permission");
          audioTrack = await AgoraRTC.createMicrophoneAudioTrack({ encoderConfig: "speech_standard" });
          setMicStatus("");
        } catch (err) {
          setMicEnabled(false);
          setMicStatus((err as Error)?.message ? `Mic error: ${(err as Error).message}` : "Microphone unavailable");
        }
        if (disposed) { audioTrack?.close(); return; }
        await client.join(tokenResponse.appId, tokenResponse.channelName, tokenResponse.token || null, tokenResponse.uid);
        if (audioTrack) {
          audioTrackRef.current = audioTrack;
          await client.publish([audioTrack]);
          setMicEnabled(true);
        }
        setJoined(true);
        setStatus("Connected");
      } catch (err) {
        setError((err as Error).message);
        setStatus("Disconnected");
      } finally {
        if (!disposed) setJoining(false);
      }
    }

    function handleKicked() {
      setError("You have been kicked by the admin.");
      cleanupAgora();
      setTimeout(() => onLeave(), 1500);
    }

    function handleReplaced() {
      // The same person opened this room in another tab/window and took over
      // this session, so bow out here instead of showing up twice.
      setError("Opened in another tab.");
      cleanupAgora();
      deleteTimer = setTimeout(() => onLeave(), 1500);
    }

    socket?.on("presence:update", updatePresence);
    socket?.on("group:deleted", handleDeleted);
    socket?.on("chat:message", chat.handleChatMessage);
    socket?.on("chat:typing", chat.handleTyping);
    socket?.on("chat:cleared", chat.handleCleared);
    socket?.on("kicked", handleKicked);
    socket?.on("presence:replaced", handleReplaced);
    startCall();
    return () => {
      disposed = true;
      if (deleteTimer) clearTimeout(deleteTimer);
      socket?.off("presence:update", updatePresence);
      socket?.off("group:deleted", handleDeleted);
      socket?.off("chat:message", chat.handleChatMessage);
      socket?.off("chat:typing", chat.handleTyping);
      socket?.off("chat:cleared", chat.handleCleared);
      socket?.off("kicked", handleKicked);
      socket?.off("presence:replaced", handleReplaced);
      socket?.emit("presence:leave", { groupId: group.id });
      socket?.emit("chat:typing", { typing: false });
      cleanupAgora();
    };
  }, [group.id, socket]);

  async function handleLeave() {
    await cleanupAgora();
    socket?.emit("presence:leave", { groupId: group.id });
    onLeave();
  }

  async function toggleMic() {
    const track = audioTrackRef.current;
    if (!track) return;
    const next = !micEnabled;
    try {
      await track.setEnabled(next);
      setMicEnabled(next);
      setMicStatus("");
    } catch (err) {
      showToast((err as Error).message || "Could not change mic state.");
      setMicStatus("Mic control failed");
    }
  }

  async function handleVolumeChange(e: React.ChangeEvent<HTMLInputElement>) {
    const level = Number(e.target.value);
    setMicVolume(level);
    const track = audioTrackRef.current;
    if (track) {
      try { await track.setVolume(level); } catch {}
    }
  }

  return {
    uid,
    participants,
    joined,
    joining,
    micEnabled,
    micStatus,
    status,
    micVolume,
    speakingMap,
    remoteVoice,
    networkQuality,
    /** Read during render: whether a local mic track exists yet. */
    hasAudioTrack: Boolean(audioTrackRef.current),
    toggleMic,
    handleVolumeChange,
    handleLeave,
  };
}
