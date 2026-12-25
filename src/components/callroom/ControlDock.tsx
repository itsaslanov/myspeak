import type React from "react";
import { useEffect, useRef } from "react";
import { MessageSquare, Mic, MicOff, PhoneOff, Volume2 } from "lucide-react";

interface ControlDockProps {
  micEnabled: boolean;
  micActive: boolean;
  /** You are speaking right now (drives the level bars on the mic button). */
  speaking: boolean;
  micToggleDisabled: boolean;
  onToggleMic: () => void;
  showVolume: boolean;
  onToggleVolume: () => void;
  micVolume: number;
  onVolumeChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  showChat: boolean;
  onToggleChat: () => void;
  unreadCount: number;
  onLeave: () => void;
}

const SHORTCUTS = [
  { key: "M", label: "Mute" },
  { key: "V", label: "Volume" },
  { key: "C", label: "Chat" },
];

/** True when a key press belongs to a text field rather than to the room. */
function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

const roundButton =
  "flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition duration-200 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60";

/**
 * Call controls in one floating bar: mic, volume, chat, then Leave set apart
 * by a divider. M, V and C toggle mic, volume and chat when you are not
 * typing; the hints below the bar are shown on screens wide enough to have a
 * keyboard.
 */
export default function ControlDock({
  micEnabled,
  micActive,
  speaking,
  micToggleDisabled,
  onToggleMic,
  showVolume,
  onToggleVolume,
  micVolume,
  onVolumeChange,
  showChat,
  onToggleChat,
  unreadCount,
  onLeave,
}: ControlDockProps) {
  // The latest handlers, so the single key listener never acts on stale state.
  const actionsRef = useRef({ onToggleMic, onToggleVolume, onToggleChat, micToggleDisabled });
  useEffect(() => {
    actionsRef.current = { onToggleMic, onToggleVolume, onToggleChat, micToggleDisabled };
  });

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target)) return;
      const actions = actionsRef.current;
      switch (e.key.toLowerCase()) {
        case "m":
          if (!actions.micToggleDisabled) actions.onToggleMic();
          break;
        case "v":
          actions.onToggleVolume();
          break;
        case "c":
          actions.onToggleChat();
          break;
        default:
          return;
      }
      e.preventDefault();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const hasUnread = unreadCount > 0;

  return (
    <div className="pointer-events-none relative z-20 shrink-0 px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-2 md:pb-6 md:pt-4">
      <div className="pointer-events-auto relative mx-auto flex w-fit flex-col items-center gap-2.5">
        {showVolume && (
          <div className="absolute bottom-full left-1/2 mb-3 flex w-[min(16rem,calc(100vw-2rem))] -translate-x-1/2 items-center gap-3 rounded-2xl bg-[#1C1C1E]/90 px-4 py-3.5 shadow-xl ring-1 ring-inset ring-white/[0.08] backdrop-blur-xl">
            <Volume2 size={16} className="shrink-0 text-zinc-400" />
            <input
              type="range"
              min="0"
              max="200"
              value={micVolume}
              onChange={onVolumeChange}
              aria-label="Microphone volume"
              className="h-1 w-full cursor-pointer appearance-none rounded-full bg-zinc-700 accent-[#0A84FF]"
            />
            <span className="w-9 shrink-0 text-right text-[13px] font-medium tabular-nums text-zinc-400">{micVolume}%</span>
          </div>
        )}

        <div
          role="toolbar"
          aria-label="Call controls"
          className="flex items-center gap-2 rounded-full bg-[#141418]/90 p-1.5 shadow-[0_10px_30px_-12px_rgba(0,0,0,0.9)] ring-1 ring-inset ring-white/[0.07] backdrop-blur-xl"
        >
          {/* Mic: wider pill with a live level meter while you talk. */}
          <button
            type="button"
            onClick={onToggleMic}
            disabled={micToggleDisabled}
            aria-label={micEnabled ? "Mute microphone (M)" : "Unmute microphone (M)"}
            aria-pressed={!micEnabled}
            className={`flex h-11 shrink-0 items-center gap-2 rounded-full px-4 transition duration-200 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-40 ${
              micActive
                ? "bg-accent/15 text-blue-300 ring-1 ring-inset ring-accent/25"
                : "bg-white/[0.06] text-zinc-300 hover:bg-white/[0.1]"
            }`}
          >
            {micEnabled ? <Mic size={18} /> : <MicOff size={18} />}
            <span className="flex h-4 items-center gap-[3px]" aria-hidden="true">
              {[0, 1, 2, 3].map((i) => (
                <span
                  key={i}
                  className={`w-[3px] rounded-full transition-all duration-200 ${
                    micActive ? "bg-blue-400" : "bg-zinc-600"
                  } ${
                    micActive && speaking
                      ? `h-full ${i % 3 === 0 ? "wave-bar" : i % 3 === 1 ? "wave-bar-2" : "wave-bar-3"}`
                      : "h-1"
                  }`}
                  style={micActive && speaking ? { animationDelay: `${i * 0.12}s` } : undefined}
                />
              ))}
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleVolume}
            aria-label="Microphone volume (V)"
            aria-expanded={showVolume}
            className={`${roundButton} ${
              showVolume ? "bg-white/[0.14] text-zinc-100" : "bg-white/[0.06] text-zinc-300 hover:bg-white/[0.1]"
            }`}
          >
            <Volume2 size={18} />
          </button>

          <button
            type="button"
            onClick={onToggleChat}
            aria-label={hasUnread ? `Chat, ${unreadCount} unread (C)` : "Chat (C)"}
            aria-expanded={showChat}
            className={`relative ${roundButton} ${
              showChat ? "bg-white/[0.14] text-zinc-100" : "bg-white/[0.06] text-zinc-300 hover:bg-white/[0.1]"
            }`}
          >
            <MessageSquare size={18} />
            {hasUnread && (
              <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-[#0A84FF] ring-2 ring-[#141418]" />
            )}
          </button>

          <span className="mx-1 h-6 w-px bg-white/[0.08]" aria-hidden="true" />

          <button
            type="button"
            onClick={onLeave}
            aria-label="Leave room"
            className="flex h-11 shrink-0 items-center gap-2 rounded-full bg-red-500 px-5 text-sm font-semibold text-white shadow-[0_4px_16px_rgba(239,68,68,0.3)] transition duration-200 hover:bg-red-500/90 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-300/60"
          >
            <PhoneOff size={17} />
            Leave
          </button>
        </div>

        <div className="hidden items-center gap-4 md:flex" aria-hidden="true">
          {SHORTCUTS.map(({ key, label }) => (
            <span key={key} className="flex items-center gap-1.5 text-[11px] text-zinc-500">
              <kbd className="flex h-5 min-w-[1.25rem] items-center justify-center rounded-md bg-white/[0.04] px-1 font-sans text-[10px] font-semibold text-zinc-400 ring-1 ring-inset ring-white/[0.1]">
                {key}
              </kbd>
              {label}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
