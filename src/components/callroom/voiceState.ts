import type { Participant } from "../../types";

export type VoiceState = "live" | "muted" | "offline";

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
