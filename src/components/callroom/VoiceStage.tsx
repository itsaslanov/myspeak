import { useEffect, useState } from "react";
import type { Participant } from "../../types";
import ParticipantStrip from "./ParticipantStrip";
import SpotlightCard from "./SpotlightCard";
import type { VoiceMeta, VoiceState } from "./voiceState";

interface VoiceStageProps {
  groupId: string;
  participants: Participant[];
  uid: number;
  displayName: string;
  avatar: string;
  isAdmin: boolean;
  speakingMap: Record<string, boolean>;
  stateFor: (p: Participant) => VoiceState;
  voiceMeta: Record<VoiceState, VoiceMeta>;
  micEnabled: boolean;
  micToggleDisabled: boolean;
  onToggleMic: () => void;
}

/** Spotlight card plus the strip of everyone else. */
export default function VoiceStage({
  groupId,
  participants,
  uid,
  displayName,
  avatar,
  isAdmin,
  speakingMap,
  stateFor,
  voiceMeta,
  micEnabled,
  micToggleDisabled,
  onToggleMic,
}: VoiceStageProps) {
  // Tapping someone else in the strip swaps them into the big spotlight card.
  // null === you are in the spotlight (the default).
  const [pinnedUid, setPinnedUid] = useState<number | null>(null);

  // If the person you spotlighted leaves the room, fall back to yourself.
  useEffect(() => {
    if (pinnedUid == null) return;
    if (!participants.some((p) => Number(p.uid) === pinnedUid)) setPinnedUid(null);
  }, [participants, pinnedUid]);

  // Starting in a different room always begins with your own card in the spotlight.
  useEffect(() => {
    setPinnedUid(null);
  }, [groupId]);

  const self =
    participants.find((p) => Number(p.uid) === uid) ||
    ({
      socketId: "self",
      uid,
      displayName,
      avatar,
      admin: isAdmin,
      joinedAt: new Date().toISOString(),
    } as Participant);
  // Everyone in the room, making sure you are always represented
  // even before the server has echoed your presence back.
  const allPeople = participants.some((p) => Number(p.uid) === uid)
    ? participants
    : [...participants, self];
  // Spotlight is YOU by default, or whoever you tapped in the strip.
  const pinned =
    pinnedUid != null
      ? allPeople.find((p) => Number(p.uid) === pinnedUid)
      : undefined;
  const active = pinned || self;
  // Everyone except the spotlighted person: admins first, then by join time.
  const strip = allPeople
    .filter((p) => Number(p.uid) !== Number(active.uid))
    .sort((a, b) => {
      if (!!a.admin !== !!b.admin) return a.admin ? -1 : 1;
      return new Date(a.joinedAt).getTime() - new Date(b.joinedAt).getTime();
    });
  const activeState = stateFor(active);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden px-3 pb-1 pt-3 md:px-6 md:pb-4 md:pt-6">
      <div className="relative z-10 flex w-full -translate-y-[4%] flex-col items-center justify-center gap-3.5 md:gap-5">
        <SpotlightCard
          key={`${active.socketId}-spotlight`}
          active={active}
          activeIsSelf={Number(active.uid) === uid}
          speaking={!!speakingMap[String(active.uid)]}
          state={activeState}
          meta={voiceMeta[activeState]}
          micEnabled={micEnabled}
          micToggleDisabled={micToggleDisabled}
          onToggleMic={onToggleMic}
          onUnpin={() => setPinnedUid(null)}
        />
        <ParticipantStrip
          strip={strip}
          totalCount={allPeople.length}
          uid={uid}
          speakingMap={speakingMap}
          stateFor={stateFor}
          voiceMeta={voiceMeta}
          onPin={setPinnedUid}
        />
      </div>
    </div>
  );
}
