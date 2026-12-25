import { useEffect, useRef, useState } from "react";
import type { Socket } from "socket.io-client";
import { getAdminToken } from "../lib/api";
import { useAutoDismiss } from "../hooks/useAutoDismiss";
import { useCallSession } from "../hooks/useCallSession";
import { useCallTimer } from "../hooks/useCallTimer";
import { useInviteLink } from "../hooks/useInviteLink";
import { useRoomChat } from "../hooks/useRoomChat";
import type { Config, Group, Participant } from "../types";
import SystemToast from "./SystemToast";
import VoiceSettings from "./VoiceSettings";
import ChatPanel from "./callroom/ChatPanel";
import ControlDock from "./callroom/ControlDock";
import KnockRequests from "./callroom/KnockRequests";
import RoomHeader from "./callroom/RoomHeader";
import VoiceStage from "./callroom/VoiceStage";
import { voiceStateFor } from "./callroom/voiceState";

interface CallRoomProps {
  group: Group;
  displayName: string;
  avatar: string;
  socket: Socket | null;
  config: Config;
  passcode: string;
  /** Invite token from a shared link; stands in for the passcode. */
  invite?: string;
  /** Single-use pass from an approved knock. */
  admission?: string;
  /** The server refused the passcode, invite or pass. */
  onAccessDenied: (message: string) => void;
  onLeave: () => void;
}

export default function CallRoom({ group, displayName, avatar, socket, config, passcode, invite = "", admission = "", onAccessDenied, onLeave }: CallRoomProps) {
  // Room-wide errors. `show` auto-dismisses so a transient warning never
  // lingers on screen; `set` is for messages that must stay up.
  const errorToast = useAutoDismiss();
  const error = errorToast.message;
  const chat = useRoomChat(socket, group.id);
  const session = useCallSession({
    group,
    displayName,
    avatar,
    socket,
    config,
    passcode,
    invite,
    admission,
    onAccessDenied,
    onLeave,
    chat: chat.events,
    setError: errorToast.set,
    showToast: errorToast.show,
  });
  const callSeconds = useCallTimer(session.joining, session.status);
  const [showVolume, setShowVolume] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const chatInputRef = useRef<HTMLTextAreaElement | null>(null);
  const isAdmin = !!getAdminToken();

  const { uid, participants, micEnabled, micStatus, speakingMap } = session;
  // Invites are only issued once the server has seated you in the room.
  const inRoom = participants.some((p) => Number(p.uid) === uid);
  const inviteLink = useInviteLink(socket, group, inRoom);
  const micActive = !error && !/error|denied|unavailable|failed/i.test(micStatus) && micEnabled;
  const micToggleDisabled = !session.hasAudioTrack || session.joining;
  const voiceEnabled = Boolean(config.agoraAppId);
  const stateFor = (p: Participant) =>
    voiceStateFor(p, {
      uid,
      joined: session.joined,
      joining: session.joining,
      micEnabled,
      remoteVoice: session.remoteVoice,
      voiceEnabled,
    });

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        const el = chatInputRef.current;
        // If the composer has text, let it clear itself instead of closing the panel.
        if (el && document.activeElement === el && el.value) return;
        chat.setShowChat(false);
        setShowSettings(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [chat.showChat]);


  return (
    <main className="relative flex h-dvh overflow-hidden bg-[#070709]">
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-32 left-1/3 h-[26rem] w-[26rem] -translate-x-1/2 rounded-full bg-blue-500/[0.08] blur-[120px]" />
        <div className="absolute -bottom-40 right-0 h-[24rem] w-[24rem] translate-x-1/4 rounded-full bg-indigo-500/[0.05] blur-[120px]" />
      </div>
      {error && (
        <SystemToast
          message={error}
          className="absolute inset-x-0 top-[max(0.75rem,env(safe-area-inset-top))] z-50 px-3 md:px-4"
        />
      )}
      {group.hasPasscode && (
        <KnockRequests socket={socket} onChime={() => chat.sounds.testChime(chat.sounds.chimeId)} />
      )}
      {showSettings && (
        <VoiceSettings
          current={chat.sounds.chimeId}
          onChange={chat.sounds.setChimeId}
          onTest={chat.sounds.testChime}
          onClose={() => setShowSettings(false)}
        />
      )}


      <div className="flex min-h-0 flex-1 flex-col">
        <RoomHeader
          group={group}
          occupied={participants.length}
          status={session.status}
          networkQuality={session.networkQuality}
          callSeconds={callSeconds}
          onBack={session.handleLeave}
          onOpenSettings={() => setShowSettings(true)}
          inviteLink={inviteLink}
        />

        {/* Main content: voice grid + chat panel */}
        <div className="flex min-h-0 flex-1">
          <div className="flex min-h-0 flex-1 flex-col">
            <VoiceStage
              participants={participants}
              maxUsers={group.maxUsers}
              uid={uid}
              displayName={displayName}
              avatar={avatar}
              isAdmin={isAdmin}
              speakingMap={speakingMap}
              stateFor={stateFor}
              micToggleDisabled={micToggleDisabled}
              onToggleMic={session.toggleMic}
              inviteLink={inviteLink}
            />
            <ControlDock
              micEnabled={micEnabled}
              micActive={micActive}
              speaking={!!speakingMap[String(uid)]}
              micToggleDisabled={micToggleDisabled}
              onToggleMic={session.toggleMic}
              showVolume={showVolume}
              onToggleVolume={() => setShowVolume((v) => !v)}
              micVolume={session.micVolume}
              onVolumeChange={session.handleVolumeChange}
              showChat={chat.showChat}
              onToggleChat={() => chat.setShowChat((c) => !c)}
              unreadCount={chat.unreadCount}
              onLeave={session.handleLeave}
            />
          </div>

          <ChatPanel
            socket={socket}
            showChat={chat.showChat}
            onClose={() => chat.setShowChat(false)}
            participants={participants}
            displayName={displayName}
            isAdmin={isAdmin}
            messages={chat.messages}
            typingUsers={chat.typingUsers}
            chatPinned={chat.chatPinned}
            setChatPinned={chat.setChatPinned}
            inputRef={chatInputRef}
          />
        </div>
      </div>
    </main>
  );
}
