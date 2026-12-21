import type { Participant } from "../../types";
import AdminBadge from "../AdminBadge";
import Avatar from "../Avatar";
import { identityFor } from "./identity";
import type { VoiceMeta, VoiceState } from "./voiceState";

interface ParticipantStripProps {
  /** Everyone except the spotlighted person, already sorted. */
  strip: Participant[];
  totalCount: number;
  uid: number;
  speakingMap: Record<string, boolean>;
  stateFor: (p: Participant) => VoiceState;
  voiceMeta: Record<VoiceState, VoiceMeta>;
  onPin: (uid: number | null) => void;
}

/** Everyone else in the room — tap a card to bring it to the spotlight. */
export default function ParticipantStrip({ strip, totalCount, uid, speakingMap, stateFor, voiceMeta, onPin }: ParticipantStripProps) {
  if (strip.length === 0) return null;

  return (
    <div className="w-full max-w-md px-1 sm:max-w-lg">
      <p className="mb-2.5 text-center text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
        In this room · {totalCount}
      </p>
      <div className="flex flex-wrap items-start justify-center gap-x-3.5 gap-y-3 md:gap-x-4">
        {strip.map((p) => {
          const isSpeaking = !!speakingMap[String(p.uid)];
          const me = identityFor(p.displayName);
          const isSelfCard = Number(p.uid) === uid;
          const state = stateFor(p);
          const meta = voiceMeta[state];
          const StateIcon = meta.Icon;
          return (
            <button
              type="button"
              key={p.socketId}
              onClick={() => onPin(isSelfCard ? null : Number(p.uid))}
              aria-label={
                isSelfCard
                  ? "Show yourself in the spotlight"
                  : `Show ${p.displayName} in the spotlight`
              }
              className="flex w-[3.5rem] shrink-0 flex-col items-center gap-1.5 animate-scale-in cursor-pointer rounded-xl py-1 transition active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/40 md:w-14"
            >
              <div className="relative">
                <div
                  className={`relative flex h-12 w-12 items-center justify-center overflow-hidden rounded-full text-[17px] font-bold shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] ring-2 transition-all duration-300 md:h-11 md:w-11 md:text-base ${meta.ring} ${
                    state === "offline" ? "opacity-60 saturate-50" : ""
                  }`}
                  style={{ background: me.solid }}
                >
                  <Avatar value={p.avatar || p.displayName.charAt(0).toUpperCase()} />
                </div>
                {isSpeaking && (
                  <span className="absolute -inset-1 rounded-full ring-2 ring-emerald-400/60 animate-pulse" />
                )}
                {p.admin && (
                  <AdminBadge
                    size={15}
                    ring
                    className="absolute left-1/2 top-full -translate-x-1/2 -translate-y-[60%]"
                  />
                )}
                {isSelfCard && (
                  <span className="absolute -left-1 -top-1 flex h-4 items-center rounded-full bg-blue-500 px-1.5 text-[9px] font-bold uppercase tracking-wide text-white ring-2 ring-[#070709]">
                    You
                  </span>
                )}
                {/* Mic / connection chip — bottom-right corner so the
                    circular ring never hides it. */}
                <span
                  title={`${p.displayName}: ${meta.label}`}
                  aria-label={`${p.displayName}: ${meta.label}`}
                  className={`absolute -bottom-1 -right-1 z-10 flex h-[18px] w-[18px] items-center justify-center rounded-full ring-[2.5px] ring-[#070709] ${meta.chip}`}
                >
                  <StateIcon size={10} strokeWidth={2.8} />
                </span>
              </div>
              <span className="w-full truncate text-center text-[11px] font-medium text-zinc-300">
                {p.displayName}
              </span>
              {state !== "live" && (
                <span
                  className={`-mt-1 text-[9px] font-bold uppercase tracking-wide ${
                    state === "muted" ? "text-zinc-400" : "text-amber-300"
                  }`}
                >
                  {state === "muted" ? "Muted" : "Offline"}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
