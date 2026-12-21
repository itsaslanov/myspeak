import { Phone } from "lucide-react";
import type { Group } from "../../types";
import { identityFor } from "./identity";

interface RoomHeaderProps {
  group: Group;
  voiceStatusLine: string;
  status: string;
  micActive: boolean;
  callSeconds: number;
  onShowMembers: () => void;
}

/** Native iOS-style navigation bar: room identity, connection state and call island. */
export default function RoomHeader({ group, voiceStatusLine, status, micActive, callSeconds, onShowMembers }: RoomHeaderProps) {
  const statusTone = /disconnect|error/i.test(status)
    ? "red"
    : /connected/i.test(status)
      ? "emerald"
      : "amber";

  function renderStatusPill() {
    // "Connected" is the steady state. A permanent green "Connected" label just
    // adds noise, so it (and its dot) is hidden. Only transitional or problem
    // states — connecting / waiting / disconnected — are surfaced.
    if (statusTone === "emerald") return null;
    const tone = statusTone === "red" ? "text-red-400/80" : "text-amber-400/80";
    const dot = statusTone === "red" ? "bg-red-400/70" : "animate-pulse bg-amber-400/70";
    return (
      <span className={`flex shrink-0 items-center gap-1.5 text-[12px] font-medium md:text-[11px] ${tone}`}>
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dot}`} />
        <span className="max-w-[7rem] truncate">{status}</span>
      </span>
    );
  }

  /** Compact two-line room identity: name over voice state. */
  function renderRoomIdentity() {
    const roomMe = identityFor(group.name);
    return (
      <button
        type="button"
        onClick={onShowMembers}
        aria-label={`${group.name}. ${voiceStatusLine}. Show participants`}
        className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl py-1.5 pl-1 pr-2 text-left transition active:opacity-60"
      >
        <span className="relative shrink-0">
          <span
            className="flex h-9 w-9 items-center justify-center rounded-[12px] text-[15px] font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] ring-1 ring-inset ring-white/10 md:h-8 md:w-8 md:rounded-[11px] md:text-[14px]"
            style={{ background: roomMe.solid }}
          >
            {group.name.charAt(0).toUpperCase()}
          </span>
          {/* Live conversation indicator */}
          <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-[#070709]" />
        </span>

        <span className="min-w-0 flex-1">
          <span className="block truncate text-[16px] font-semibold leading-[19px] tracking-[-0.01em] text-zinc-50 md:text-[15px] md:leading-[18px]">
            {group.name}
          </span>
          <span className="mt-0.5 flex items-center gap-1.5 text-[12px] leading-[14px] text-zinc-500 md:text-[11px] md:leading-[13px]">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400/80" />
            <span className="truncate">{voiceStatusLine}</span>
          </span>
        </span>
      </button>
    );
  }

  /** Call duration + live mic level, as a compact trailing accessory. */
  function renderCallIsland() {
    return (
      <div
        className={`pointer-events-none flex shrink-0 items-center gap-2.5 rounded-full bg-black/85 px-3.5 py-1.5 ring-1 ring-white/[0.08] backdrop-blur-md transition-all duration-300 ${
          micActive ? "island-active" : ""
        }`}
      >
        <Phone size={12} className="text-emerald-400" />
        <span className="text-[12px] font-semibold tabular-nums text-emerald-400">
          {Math.floor(callSeconds / 60)}m : {callSeconds % 60}s
        </span>
        {micActive && (
          <div className="flex h-4 items-center gap-[3px]">
            <span className="wave-bar h-full w-[3px] rounded-full bg-emerald-400" />
            <span className="wave-bar-2 h-full w-[3px] rounded-full bg-emerald-400" />
            <span className="wave-bar-3 h-full w-[3px] rounded-full bg-emerald-400" />
            <span className="wave-bar h-full w-[3px] rounded-full bg-emerald-400" style={{ animationDelay: "0.2s" }} />
            <span className="wave-bar-2 h-full w-[3px] rounded-full bg-emerald-400" style={{ animationDelay: "0.4s" }} />
            <span className="wave-bar-3 h-full w-[3px] rounded-full bg-emerald-400" style={{ animationDelay: "0.1s" }} />
          </div>
        )}
      </div>
    );
  }

  return (
    <header className="shrink-0 border-b border-white/[0.06] px-3 pb-2.5 pt-[max(0.75rem,env(safe-area-inset-top))] md:px-5 md:py-3">
      <div className="flex items-center gap-2.5 md:gap-3">
        {renderRoomIdentity()}
        {/* Call status cluster: connection state + duration, grouped tightly */}
        <div className="flex shrink-0 items-center gap-2">
          <div className="hidden md:block">{renderStatusPill()}</div>
          {renderCallIsland()}
        </div>
      </div>
    </header>
  );
}
