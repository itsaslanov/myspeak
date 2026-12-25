import type { Participant } from "../../types";
import { OpenSeatCard, ParticipantCard, cardStateFor } from "./ParticipantCard";
import type { VoiceState } from "./voiceState";

/** Never draw more than this many cards' worth of open seats in a big room. */
const MAX_CARDS_WITH_OPEN_SEATS = 8;

interface VoiceStageProps {
  participants: Participant[];
  maxUsers: number;
  uid: number;
  displayName: string;
  avatar: string;
  isAdmin: boolean;
  speakingMap: Record<string, boolean>;
  stateFor: (p: Participant) => VoiceState;
  micToggleDisabled: boolean;
  onToggleMic: () => void;
  inviteLink: string | null;
}

/** Everyone in the room as cards (you first), followed by open seats. */
export default function VoiceStage({
  participants,
  maxUsers,
  uid,
  displayName,
  avatar,
  isAdmin,
  speakingMap,
  stateFor,
  micToggleDisabled,
  onToggleMic,
  inviteLink,
}: VoiceStageProps) {
  const selfInList = participants.find((p) => Number(p.uid) === uid);
  // Show yourself right away, even before the server echoes your presence.
  const self: Participant =
    selfInList ??
    ({ socketId: "self", uid, displayName, avatar, admin: isAdmin, joinedAt: "" } as Participant);
  const others = participants
    .filter((p) => Number(p.uid) !== uid)
    .sort((a, b) => {
      if (!!a.admin !== !!b.admin) return a.admin ? -1 : 1;
      return new Date(a.joinedAt).getTime() - new Date(b.joinedAt).getTime();
    });
  const people = [self, ...others];
  const openSeats = Math.max(0, Math.min(maxUsers - people.length, MAX_CARDS_WITH_OPEN_SEATS - people.length));

  return (
    <div className="relative min-h-0 flex-1 overflow-y-auto px-3 pb-2 pt-4 md:px-6 md:pt-6">
      <div className="mx-auto grid w-full max-w-4xl grid-cols-2 gap-3 sm:grid-cols-3 md:gap-4 lg:grid-cols-4">
        {people.map((p) => {
          const isSelf = Number(p.uid) === uid;
          return (
            <ParticipantCard
              key={p.socketId}
              participant={p}
              isSelf={isSelf}
              state={cardStateFor(stateFor(p), !!speakingMap[String(p.uid)])}
              micToggleDisabled={micToggleDisabled}
              onToggleMic={isSelf ? onToggleMic : undefined}
            />
          );
        })}
        {Array.from({ length: openSeats }, (_, i) => (
          <OpenSeatCard key={`open-${i}`} inviteLink={inviteLink} />
        ))}
      </div>
    </div>
  );
}
