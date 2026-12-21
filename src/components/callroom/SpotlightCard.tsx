import type { Participant } from "../../types";
import AdminBadge from "../AdminBadge";
import Avatar from "../Avatar";
import VoiceWaveform from "../VoiceWaveform";
import { identityFor } from "./identity";
import type { VoiceMeta, VoiceState } from "./voiceState";

interface SpotlightCardProps {
  active: Participant;
  activeIsSelf: boolean;
  speaking: boolean;
  state: VoiceState;
  meta: VoiceMeta;
  micEnabled: boolean;
  micToggleDisabled: boolean;
  onToggleMic: () => void;
  /** Return the spotlight to yourself (only when someone else is shown). */
  onUnpin: () => void;
}

/** The big card: you by default, or the person you tapped in the strip. */
export default function SpotlightCard({
  active,
  activeIsSelf,
  speaking: activeSpeaking,
  state: activeState,
  meta: activeMeta,
  micEnabled,
  micToggleDisabled,
  onToggleMic,
  onUnpin,
}: SpotlightCardProps) {
  const activeName = active.displayName;
  const activeMe = identityFor(activeName);
  const activeEmoji = active.avatar || active.displayName.charAt(0).toUpperCase();
  const ActiveStateIcon = activeMeta.Icon;
  // Speaking wins visually (bright emerald, plus the pulse ring),
  // otherwise the ring carries the muted / idle / offline colour.
  const activeRing = activeSpeaking ? "ring-emerald-400/70" : activeMeta.ring;
  const pillInner = (
    <>
      <span
        className={`h-1.5 w-1.5 rounded-full transition-colors duration-300 ${activeMeta.dot} ${
          activeState === "live" ? "animate-pulse" : ""
        }`}
      />
      <ActiveStateIcon size={12} strokeWidth={2.6} />
      <span>{activeMeta.label}</span>
    </>
  );

  return (
    <div
      onClick={activeIsSelf ? undefined : onUnpin}
      role={activeIsSelf ? undefined : "button"}
      tabIndex={activeIsSelf ? undefined : 0}
      aria-label={activeIsSelf ? undefined : "Show yourself again"}
      onKeyDown={
        activeIsSelf
          ? undefined
          : (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onUnpin();
              }
            }
      }
      className={`relative w-full max-w-[23.5rem] animate-scale-in overflow-hidden rounded-[28px] transition-all duration-500 sm:max-w-[26rem] sm:rounded-[32px] md:aspect-[4/5] md:max-h-[62vh] focus:outline-none ${
        activeIsSelf ? "" : "cursor-pointer active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-emerald-400/40"
      } ${
        activeSpeaking
          ? "ring-1 ring-emerald-400/25 shadow-[0_20px_60px_-24px_rgba(0,0,0,0.95)]"
          : "ring-1 ring-white/[0.06] shadow-[0_16px_48px_-24px_rgba(0,0,0,0.9)]"
      }`}
    >
      {/* Poster background: subtle identity tint + vignette */}
      <div className="absolute inset-0" style={{ background: activeMe.tint }} />
      <div className="absolute inset-0 bg-gradient-to-b from-black/20 via-[#101014]/80 to-[#0a0a0e]/95" />
      <div className="absolute inset-0 bg-[radial-gradient(120%_80%_at_50%_0%,rgba(255,255,255,0.05),transparent_60%)]" />
      {/* Speaking halo */}
      <div
        className={`absolute inset-0 transition-opacity duration-700 ${
          activeSpeaking ? "opacity-100" : "opacity-0"
        }`}
        style={{
          background: "radial-gradient(70% 45% at 50% 42%, rgba(52,211,153,0.10), transparent 70%)",
        }}
      />

      {/* Top animation bar — a soft sweeping glow so the card's
          state is readable before you even look at the text. */}
      <span
        aria-hidden
        className={`pointer-events-none absolute inset-x-0 top-0 z-20 h-[3px] transition-opacity duration-500 ${
          activeState === "offline" ? "opacity-40" : "opacity-100"
        } ${activeState === "live" ? "animate-pulse" : ""}`}
        style={{
          background:
            activeState === "live"
              ? "linear-gradient(90deg, transparent, rgba(52,211,153,0.9), transparent)"
              : activeState === "muted"
                ? "linear-gradient(90deg, transparent, rgba(161,161,170,0.65), transparent)"
                : "linear-gradient(90deg, transparent, rgba(251,191,36,0.75), transparent)",
        }}
      />

      {/* Status pill — the single source of truth for mic and
          connection state. On your own card it is an interactive
          toggle back to unmuted; on anyone else's it is a label. */}
      <div
        className={`absolute inset-x-0 top-0 z-20 flex justify-center px-3 pt-3 ${
          activeIsSelf ? "" : "pointer-events-none"
        }`}
      >
        {activeIsSelf ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleMic();
            }}
            disabled={micToggleDisabled}
            aria-label={micEnabled ? "Mute microphone" : "Unmute microphone"}
            title={micEnabled ? "Tap to mute" : "Tap to unmute"}
            className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold tracking-wide ring-1 backdrop-blur-md transition-all duration-200 cursor-pointer hover:scale-[1.05] hover:brightness-110 active:scale-95 disabled:cursor-not-allowed disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/50 ${activeMeta.pill}`}
          >
            {pillInner}
          </button>
        ) : (
          <span
            className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold tracking-wide ring-1 backdrop-blur-md transition-all duration-300 ${activeMeta.pill}`}
          >
            {pillInner}
          </span>
        )}
      </div>

      <div className="relative flex h-full min-h-[15rem] w-full flex-col items-center justify-center md:aspect-[4/5] md:min-h-0">
        {/* Emoji medallion — avatar with the waveform passing through its centre */}
        <div className="relative z-10 mx-auto flex w-full items-center justify-center">
          {/* Centred on the avatar: the wrapper is avatar-sized, so top-1/2
              is exactly the avatar's midline. Clipped by the card. */}
          <div
            className={`pointer-events-none absolute inset-x-0 top-1/2 z-0 h-12 -translate-y-1/2 overflow-hidden transition-opacity duration-500 ease-out ${
              activeSpeaking ? "opacity-100" : "opacity-0"
            }`}
          >
            <div className="mx-auto h-full w-[78%] [mask-image:linear-gradient(to_right,transparent,black_10%,black_90%,transparent)]">
              <VoiceWaveform
                active={activeSpeaking}
                fill
                color="#34d399"
                opacity={0.4}
                squeeze={3}
                className="h-full w-full"
              />
            </div>
          </div>

          <div className="relative flex items-center justify-center">
            <div
              className={`flex h-[4.5rem] w-[4.5rem] items-center justify-center overflow-hidden rounded-full text-[2.75rem] shadow-[inset_0_1px_0_rgba(255,255,255,0.14)] ring-2 transition-all duration-300 sm:h-28 sm:w-28 sm:text-5xl ${activeRing} ${
                activeState === "offline" && !activeSpeaking
                  ? "opacity-70 saturate-50"
                  : ""
              }`}
              style={{ background: `linear-gradient(145deg, ${activeMe.from}, ${activeMe.to})` }}
            >
              <Avatar value={activeEmoji} />
            </div>
            {activeSpeaking && (
              <span className="absolute -inset-2 rounded-full ring-2 ring-emerald-400/40 animate-pulse" />
            )}
          </div>
        </div>

        {/* Name lockup */}
        <div className="absolute inset-x-0 bottom-0 px-4 pb-4 pt-10 bg-gradient-to-t from-black/70 to-transparent md:px-5 md:pb-5">
          {/* Two columns: the name truncates in the flexible one,
              while identity/role markers sit in the auto column so
              they are never clipped. */}
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3">
            <div className="col-start-1 row-start-1 flex min-w-0 items-baseline gap-1">
              <p className="min-w-0 truncate text-[19px] font-bold leading-tight tracking-tight text-white md:text-[17px]">
                {activeName}
              </p>
              {activeIsSelf && <span className="you-label">(you)</span>}
            </div>
            {active.admin && (
              /* flex, not a bare div: a block cell inherits the body
                 line-height, which builds a 24px line box and baseline-
                 aligns the badge ~1.5px low against the name. */
              <div className="col-start-2 row-start-1 flex items-center">
                <AdminBadge size={18} withLabel />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
