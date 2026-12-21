import type React from "react";
import { MessageSquare, Mic, MicOff, PhoneOff, Volume2 } from "lucide-react";

interface ControlDockProps {
  micEnabled: boolean;
  micActive: boolean;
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

/** Floating control dock — transparent, circles float on their own. */
export default function ControlDock({
  micEnabled,
  micActive,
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
  return (
    <div className="pointer-events-none relative z-20 shrink-0 px-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-2 md:pb-8 md:pt-5">
      <div className="pointer-events-auto mx-auto flex w-full max-w-[19rem] items-center justify-center gap-3.5 md:max-w-sm md:gap-4">
        <button
          type="button"
          onClick={onToggleMic}
          disabled={micToggleDisabled}
          aria-label={micEnabled ? "Mute" : "Unmute"}
          className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-full backdrop-blur-md transition duration-200 active:scale-95 md:h-14 md:w-14 ${
            micActive
              ? "bg-white/[0.09] text-emerald-400 shadow-[0_2px_10px_rgba(0,0,0,0.45)] ring-1 ring-inset ring-white/[0.07]"
              : "bg-white/[0.09] text-zinc-200 shadow-[0_2px_10px_rgba(0,0,0,0.45)] ring-1 ring-inset ring-white/[0.07]"
          } disabled:opacity-30`}
        >
          {micEnabled ? <Mic size={21} /> : <MicOff size={21} />}
        </button>

        <button
          type="button"
          onClick={onToggleVolume}
          aria-label="Volume"
          className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-full backdrop-blur-md transition duration-200 active:scale-95 md:h-14 md:w-14 ${
            showVolume
              ? "bg-white/[0.16] text-zinc-100 shadow-[0_2px_10px_rgba(0,0,0,0.45)] ring-1 ring-inset ring-white/[0.1]"
              : "bg-white/[0.09] text-zinc-200 shadow-[0_2px_10px_rgba(0,0,0,0.45)] ring-1 ring-inset ring-white/[0.07]"
          }`}
        >
          <Volume2 size={21} />
        </button>

        {showVolume && (
          <div className="absolute bottom-full left-1/2 mb-4 flex w-[min(16rem,calc(100vw-2rem))] -translate-x-1/2 items-center gap-3 rounded-2xl bg-[#1C1C1E]/90 px-4 py-3.5 shadow-xl ring-1 ring-inset ring-white/[0.08] backdrop-blur-xl">
            <Volume2 size={16} className="shrink-0 text-zinc-400" />
            <input
              type="range"
              min="0"
              max="200"
              value={micVolume}
              onChange={onVolumeChange}
              className="h-1 w-full cursor-pointer appearance-none rounded-full bg-zinc-700 accent-[#0A84FF]"
            />
            <span className="w-9 shrink-0 text-right text-[13px] font-medium tabular-nums text-zinc-400">{micVolume}%</span>
          </div>
        )}

        <button
          type="button"
          onClick={onToggleChat}
          aria-label={unreadCount > 0 ? `Chat, ${unreadCount} unread` : "Chat"}
          className={`relative flex h-14 w-14 shrink-0 items-center justify-center rounded-full backdrop-blur-md transition duration-200 active:scale-95 md:h-14 md:w-14 ${
            showChat
              ? "bg-white/[0.16] text-zinc-100 shadow-[0_2px_10px_rgba(0,0,0,0.45)] ring-1 ring-inset ring-white/[0.1]"
              : "bg-white/[0.09] text-zinc-200 shadow-[0_2px_10px_rgba(0,0,0,0.45)] ring-1 ring-inset ring-white/[0.07]"
          }`}
        >
          <MessageSquare size={21} />
          {unreadCount > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-[1.25rem] animate-scale-in items-center justify-center rounded-full bg-[#0A84FF] px-1 text-[11px] font-bold leading-none text-white ring-2 ring-[#070709]">
              {unreadCount > 99 ? "99+" : unreadCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={onLeave}
          aria-label="Leave room"
          className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-red-500 text-white shadow-[0_4px_16px_rgba(239,68,68,0.35)] transition duration-200 hover:bg-red-500/90 active:scale-95 md:h-14 md:w-14"
        >
          <PhoneOff size={21} />
        </button>
      </div>
    </div>
  );
}
