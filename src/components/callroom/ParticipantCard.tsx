import { Check, Mic, MicOff, Plus, WifiOff } from "lucide-react";
import { useEffect, useState } from "react";
import type { Participant } from "../../types";
import AdminBadge from "../AdminBadge";
import Avatar from "../Avatar";
import type { VoiceState } from "./voiceState";

/** What a card shows: speaking and listening are both "live", split by voice activity. */
export type CardState = "speaking" | "listening" | "muted" | "offline";

export function cardStateFor(voice: VoiceState, speaking: boolean): CardState {
  if (voice === "offline") return "offline";
  if (voice === "muted") return "muted";
  return speaking ? "speaking" : "listening";
}

const STATE_STYLE: Record<
  CardState,
  { label: string; text: string; chip: string; card: string; avatar: string; ring: string }
> = {
  speaking: {
    label: "Speaking",
    text: "text-emerald-400",
    chip: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/25",
    card: "ring-emerald-500/35 shadow-[0_0_40px_-18px_rgba(16,185,129,0.6)]",
    avatar: "",
    ring: "border-emerald-400/50",
  },
  listening: {
    label: "Listening",
    text: "text-zinc-500",
    chip: "bg-white/[0.05] text-zinc-400 ring-white/[0.08]",
    card: "ring-white/[0.06]",
    avatar: "",
    ring: "border-white/[0.08]",
  },
  muted: {
    label: "Muted",
    text: "text-red-400",
    chip: "bg-red-500/15 text-red-400 ring-red-500/25",
    card: "ring-white/[0.06]",
    avatar: "grayscale opacity-70",
    ring: "border-white/[0.06]",
  },
  offline: {
    label: "No connection",
    text: "text-amber-400",
    chip: "bg-amber-500/15 text-amber-300 ring-amber-500/25",
    card: "ring-white/[0.06]",
    avatar: "opacity-60 saturate-50",
    ring: "border-amber-400/25",
  },
};

const CARD_BASE =
  "relative flex aspect-[5/7] w-full flex-col overflow-hidden rounded-[22px] bg-white/[0.02] ring-1 ring-inset transition-shadow duration-500";

interface ParticipantCardProps {
  participant: Participant;
  isSelf: boolean;
  state: CardState;
  /** Only for your own card: the mic chip becomes a mute toggle. */
  micToggleDisabled?: boolean;
  onToggleMic?: () => void;
}

/** One person: their chosen avatar in the centre, name and state below, mic chip in the corner. */
export function ParticipantCard({ participant, isSelf, state, micToggleDisabled, onToggleMic }: ParticipantCardProps) {
  const style = STATE_STYLE[state];
  const ChipIcon = state === "muted" ? MicOff : state === "offline" ? WifiOff : Mic;
  const avatarValue = participant.avatar || participant.displayName.charAt(0).toUpperCase();
  const chipClass = `flex h-9 w-9 shrink-0 items-center justify-center rounded-full ring-1 ring-inset ${style.chip}`;

  return (
    <article
      aria-label={`${participant.displayName}${isSelf ? " (you)" : ""}: ${style.label}`}
      className={`${CARD_BASE} ${style.card}`}
    >
      {state === "speaking" && (
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(70%_50%_at_50%_40%,rgba(16,185,129,0.12),transparent_70%)]" />
      )}

      <div className="relative flex flex-1 items-center justify-center">
        <div className="relative flex h-24 w-24 items-center justify-center sm:h-28 sm:w-28">
          {state === "speaking" &&
            [0, 0.8, 1.6].map((delay) => (
              <span
                key={delay}
                aria-hidden="true"
                className="seat-ripple absolute inset-0 rounded-full border border-emerald-400/50"
                style={{ animationDelay: `${delay}s` }}
              />
            ))}
          {/* The quiet resting ring around every avatar. */}
          <span aria-hidden="true" className={`absolute -inset-3 rounded-full border ${style.ring}`} />
          <span
            className={`relative h-full w-full overflow-hidden rounded-full bg-zinc-800 text-2xl font-semibold text-zinc-300 shadow-[0_10px_30px_-12px_rgba(0,0,0,0.9)] transition duration-500 ${style.avatar} ${
              state === "speaking" ? "ring-2 ring-emerald-400/70" : ""
            }`}
          >
            <span className="flex h-full w-full items-center justify-center">
              <Avatar value={avatarValue} />
            </span>
          </span>
        </div>
      </div>

      <div className="relative flex items-end justify-between gap-2 px-4 pb-4">
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-1.5">
            <p className="truncate text-[15px] font-semibold text-zinc-100">{participant.displayName}</p>
            {isSelf && <span className="shrink-0 text-xs text-zinc-500">You</span>}
            {participant.admin && <AdminBadge size={14} className="shrink-0" />}
          </div>
          <p className={`mt-0.5 flex items-center gap-1.5 text-xs font-medium ${style.text}`}>
            {state === "speaking" && (
              <span className="flex h-3 items-center gap-[2px]" aria-hidden="true">
                {["wave-bar", "wave-bar-2", "wave-bar-3", "wave-bar"].map((cls, i) => (
                  <span key={i} className={`${cls} h-full w-[2px] rounded-full bg-emerald-400`} style={{ animationDelay: `${i * 0.12}s` }} />
                ))}
              </span>
            )}
            {style.label}
          </p>
        </div>

        {isSelf && onToggleMic ? (
          <button
            type="button"
            onClick={onToggleMic}
            disabled={micToggleDisabled}
            aria-label={state === "muted" ? "Unmute microphone" : "Mute microphone"}
            className={`${chipClass} transition hover:brightness-125 active:scale-95 disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60`}
          >
            <ChipIcon size={15} />
          </button>
        ) : (
          <span className={chipClass} aria-hidden="true">
            <ChipIcon size={15} />
          </span>
        )}
      </div>
    </article>
  );
}

/** An empty seat. Tapping it copies the invite link so you can invite someone. */
export function OpenSeatCard({ inviteLink }: { inviteLink: string | null }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function copyLink() {
    if (!inviteLink) return;
    try {
      await navigator.clipboard.writeText(inviteLink);
      setCopied(true);
    } catch {
      // Clipboard blocked (permissions or insecure context): nothing to undo.
    }
  }

  return (
    <button
      type="button"
      onClick={copyLink}
      aria-label="Open seat. Copy the room link to invite someone"
      className="relative flex aspect-[5/7] w-full flex-col items-center overflow-hidden rounded-[22px] border border-dashed border-white/[0.12] text-center transition hover:border-white/[0.22] hover:bg-white/[0.02] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
    >
      <span className="flex flex-1 items-center justify-center">
        <span className="flex h-24 w-24 items-center justify-center rounded-full border border-dashed border-white/[0.14] text-zinc-500 sm:h-28 sm:w-28">
          {copied ? <Check size={20} className="text-emerald-400" /> : <Plus size={20} />}
        </span>
      </span>
      <span className="px-4 pb-4" aria-live="polite">
        <span className="block text-[15px] font-semibold text-zinc-200">{copied ? "Link copied" : "Open seat"}</span>
        <span className="mt-0.5 block text-xs text-zinc-500">
          {copied ? "Send it to a friend" : "Share the link to invite"}
        </span>
      </span>
    </button>
  );
}
