import { Mic, MicOff, WifiOff } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { Participant } from "../../types";

export type VoiceState = "live" | "muted" | "offline";

export interface VoiceMeta {
  label: string;
  Icon: LucideIcon;
  chip: string;
  pill: string;
  dot: string;
  ring: string;
}

export interface VoiceContext {
  uid: number;
  joined: boolean;
  joining: boolean;
  micEnabled: boolean;
  remoteVoice: Record<string, { joined: boolean; audio: boolean }>;
  voiceEnabled: boolean;
}

/** Status for one person, from the viewer's point of view. */
export function voiceStateFor(p: Participant, ctx: VoiceContext): VoiceState {
  const isSelf = Number(p.uid) === ctx.uid;
  // While we're still connecting, don't claim "no connection" for ourselves.
  const connected = isSelf ? ctx.joined || ctx.joining : !!ctx.remoteVoice[String(p.uid)]?.joined;
  const muted = isSelf ? !ctx.micEnabled : !!p.micMuted;
  // Only claim "no connection" when voice is actually configured; otherwise
  // Agora is off for everybody and the badge would be meaningless noise.
  if (ctx.voiceEnabled && !connected) return "offline";
  return muted ? "muted" : "live";
}

// One colour per state, shared by the pill, the dot and the avatar ring so
// the same signal never shows up in two different colours across the screen.
//   live    → emerald   (healthy)
//   muted   → neutral gray — muting is a user choice, not a warning
//   offline → amber     — yellow is reserved for genuine warning states
export function voiceMetaFor(voiceEnabled: boolean): Record<VoiceState, VoiceMeta> {
  return {
    live: {
      label: voiceEnabled ? "LIVE" : "Mic on",
      Icon: Mic,
      chip: "bg-emerald-500 text-emerald-950",
      pill: "text-emerald-200 ring-emerald-400/30 bg-emerald-500/15",
      dot: "bg-emerald-400",
      ring: "ring-emerald-400/30",
    },
    muted: {
      label: "Muted",
      Icon: MicOff,
      chip: "bg-zinc-600 text-zinc-100",
      pill: "text-zinc-200 ring-white/15 bg-white/[0.08]",
      dot: "bg-zinc-400",
      ring: "ring-zinc-500/50",
    },
    offline: {
      label: "No connection",
      Icon: WifiOff,
      chip: "bg-amber-400 text-amber-950",
      pill: "text-amber-200 ring-amber-400/30 bg-amber-500/15",
      dot: "bg-amber-400",
      ring: "ring-amber-500/45",
    },
  };
}
