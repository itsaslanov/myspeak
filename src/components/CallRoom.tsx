import { useEffect, useRef, useState } from "react";
import type { Socket } from "socket.io-client";
import { getAdminToken } from "../lib/api";
import { useAutoDismiss } from "../hooks/useAutoDismiss";
import { useCallSession } from "../hooks/useCallSession";
import { useCallTimer } from "../hooks/useCallTimer";
import { useRoomChat } from "../hooks/useRoomChat";
import type { Config, Group, Participant } from "../types";
import SystemToast from "./SystemToast";
import ChatPanel from "./callroom/ChatPanel";
import ControlDock from "./callroom/ControlDock";
import RoomHeader from "./callroom/RoomHeader";
import VoiceStage from "./callroom/VoiceStage";
import { voiceMetaFor, voiceStateFor } from "./callroom/voiceState";

interface CallRoomProps {
  group: Group;
  displayName: string;
  avatar: string;
  socket: Socket | null;
  config: Config;
  passcode: string;
  onLeave: () => void;
}

export default function CallRoom({ group, displayName, avatar, socket, config, passcode, onLeave }: CallRoomProps) {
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
    onLeave,
    chat: chat.events,
    setError: errorToast.set,
    showToast: errorToast.show,
  });
  const callSeconds = useCallTimer(session.joining, session.status);
  const [showVolume, setShowVolume] = useState(false);
  const [showMembers, setShowMembers] = useState(false);
  const chatInputRef = useRef<HTMLTextAreaElement | null>(null);
  const isAdmin = !!getAdminToken();

  const { uid, participants, micEnabled, micStatus, speakingMap } = session;
  const micActive = !error && !/error|denied|unavailable|failed/i.test(micStatus) && micEnabled;
  const micToggleDisabled = !session.hasAudioTrack || session.joining;
  const voiceEnabled = Boolean(config.agoraAppId);
  const voiceMeta = voiceMetaFor(voiceEnabled);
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
        setShowMembers(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [chat.showChat]);

  /** Voice participation state, phrased the way a person would say it. */
  const voiceStatusLine = (() => {
    const speakers = participants.filter((p) => speakingMap[String(p.uid)]);
    if (speakers.length === 1) return `${speakers[0].displayName} speaking`;
    if (speakers.length > 1) return `${speakers.length} speaking`;
    const n = participants.length;
    return `${n} ${n === 1 ? "person" : "people"} in voice`;
  })();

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

      <div
        onClick={() => setShowMembers(false)}
        aria-hidden="true"
        className={`fixed inset-0 z-30 bg-black/60 backdrop-blur-sm transition-opacity duration-300 md:hidden ${
          showMembers ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      />

      <div className="flex min-h-0 flex-1 flex-col">
        <RoomHeader
          group={group}
          voiceStatusLine={voiceStatusLine}
          status={session.status}
          micActive={micActive}
          callSeconds={callSeconds}
          onShowMembers={() => setShowMembers(true)}
        />

        {/* Main content: voice grid + chat panel */}
        <div className="flex min-h-0 flex-1">
          <div className="flex min-h-0 flex-1 flex-col">
            <VoiceStage
              groupId={group.id}
              participants={participants}
              uid={uid}
              displayName={displayName}
              avatar={avatar}
              isAdmin={isAdmin}
              speakingMap={speakingMap}
              stateFor={stateFor}
              voiceMeta={voiceMeta}
              micEnabled={micEnabled}
              micToggleDisabled={micToggleDisabled}
              onToggleMic={session.toggleMic}
            />
            <ControlDock
              micEnabled={micEnabled}
              micActive={micActive}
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
