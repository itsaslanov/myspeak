import { useEffect, useState } from "react";
import { Check, ExternalLink, Settings } from "lucide-react";
import BackButton from "../BackButton";
import type { Group } from "../../types";

interface RoomHeaderProps {
  group: Group;
  /** People in the room right now (live presence, not the stale group snapshot). */
  occupied: number;
  status: string;
  /** Agora network quality, 0 (unknown) to 6 (disconnected). */
  networkQuality: number;
  callSeconds: number;
  onBack: () => void;
  onOpenSettings: () => void;
  /** Link to share; null while a private room's invite is being prepared. */
  inviteLink: string | null;
}

/** Native iOS-style navigation bar: room identity, connection state and call island. */
const SIGNAL_BAR_HEIGHTS = ["35%", "55%", "78%", "100%"];

/** Maps Agora's 0–6 quality score to bars, a colour and a plain word. */
function signalFor(quality: number): { bars: number; color: string; label: string } {
  switch (quality) {
    case 1: return { bars: 4, color: "bg-emerald-400", label: "Excellent" };
    case 2: return { bars: 3, color: "bg-emerald-400", label: "Good" };
    case 3: return { bars: 2, color: "bg-amber-400", label: "Fair" };
    case 4: return { bars: 2, color: "bg-amber-400", label: "Weak" };
    case 5: return { bars: 1, color: "bg-red-400", label: "Poor" };
    case 6: return { bars: 0, color: "bg-red-400", label: "Disconnected" };
    default: return { bars: 0, color: "bg-zinc-500", label: "Checking" };
  }
}

/** 83 → "01:23"; 3765 → "1:02:45". */
function formatDuration(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const sec = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

/** Shared shell for the header's pill-shaped status chips and round buttons. */
const PILL = "flex h-10 shrink-0 items-center rounded-full bg-white/[0.04] ring-1 ring-inset ring-white/[0.08]";

export default function RoomHeader({ group, occupied, status, networkQuality, callSeconds, onBack, onOpenSettings, inviteLink }: RoomHeaderProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const statusTone = /disconnect|error/i.test(status)
    ? "red"
    : /connected/i.test(status)
      ? "emerald"
      : "amber";

  const signal = signalFor(networkQuality);
  // Until voice is connected, the signal pill says what is happening instead.
  const signalLabel = statusTone === "emerald" ? signal.label : status;
  const liveDot =
    statusTone === "emerald" ? "bg-red-500" : statusTone === "red" ? "bg-zinc-500" : "bg-amber-400";

  const signalBars = (
    <span className="flex h-3.5 items-end gap-[2px]" aria-hidden="true">
      {SIGNAL_BAR_HEIGHTS.map((height, i) => (
        <span
          key={height}
          className={`w-[3px] rounded-full transition-colors duration-500 ${i < signal.bars ? signal.color : "bg-white/[0.12]"}`}
          style={{ height }}
        />
      ))}
    </span>
  );

  async function copyInviteLink() {
    if (!inviteLink) return;
    try {
      await navigator.clipboard.writeText(inviteLink);
      setCopied(true);
    } catch {
      // Clipboard blocked (permissions or insecure context): nothing to undo.
    }
  }

  /** Back button, then the room name over its capacity and access. */
  function renderRoomIdentity() {
    return (
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <BackButton onClick={onBack} ariaLabel="Leave room and go back" iconOnly />

        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[17px] font-semibold leading-tight tracking-[-0.01em] text-zinc-50 md:text-[16px]">
            {group.name}
          </h1>
          <p className="mt-0.5 flex items-center gap-1.5 overflow-hidden whitespace-nowrap text-[12px] leading-tight text-zinc-500">
            <span className="tabular-nums">
              {occupied} of {group.maxUsers} seats
            </span>
            <span aria-hidden="true" className="hidden sm:inline">·</span>
            <span className="hidden sm:inline">{group.hasPasscode ? "Private" : "Public"}</span>
          </p>
        </div>
      </div>
    );
  }

  return (
    <header className="shrink-0 border-b border-white/[0.06] px-3 pb-2.5 pt-[max(0.75rem,env(safe-area-inset-top))] md:px-5 md:py-3">
      <div className="flex items-center gap-2.5 md:gap-3">
        {renderRoomIdentity()}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {/* Connection quality, from Agora's network reports. */}
          <div
            role="status"
            title={`Connection: ${signalLabel}`}
            aria-label={`Connection: ${signalLabel}`}
            className={`${PILL} hidden gap-2.5 px-3.5 sm:flex`}
          >
            {signalBars}
            <span className="text-[13px] font-medium text-zinc-300">{signalLabel}</span>
          </div>

          {/* Time in the call. On phones the signal bars ride along here. */}
          <div
            className={`${PILL} gap-2 px-3 sm:gap-2.5 sm:px-3.5`}
            aria-label={`In call for ${formatDuration(callSeconds)}. Connection: ${signalLabel}.`}
          >
            <span className="relative flex h-2 w-2" aria-hidden="true">
              {statusTone === "emerald" && (
                <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-50 ${liveDot}`} />
              )}
              <span className={`relative inline-flex h-2 w-2 rounded-full ${liveDot}`} />
            </span>
            <span className="text-[13px] font-semibold tabular-nums text-zinc-100" aria-hidden="true">
              {formatDuration(callSeconds)}
            </span>
            <span className="sm:hidden">{signalBars}</span>
          </div>

          <button
            type="button"
            onClick={copyInviteLink}
            disabled={!inviteLink}
            aria-label={copied ? "Invite link copied" : inviteLink ? "Copy invite link" : "Preparing invite link"}
            className="flex h-10 shrink-0 items-center gap-2 rounded-full bg-white px-3 text-[13px] font-semibold text-zinc-900 shadow-[0_6px_20px_-10px_rgba(255,255,255,0.5)] transition hover:bg-zinc-200 active:scale-95 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:px-4"
          >
            {copied ? <Check size={16} /> : <ExternalLink size={16} />}
            <span className="hidden sm:inline" aria-live="polite">{copied ? "Copied" : "Invite"}</span>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Sound settings"
            className={`${PILL} w-10 justify-center text-zinc-400 transition hover:text-zinc-200 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60`}
          >
            <Settings size={17} />
          </button>
        </div>
      </div>
    </header>
  );
}
