import agoraToken from "agora-token";
import type { JoinTickets } from "./joinTicket.ts";
import type { Group } from "./types.ts";

const { RtcRole, RtcTokenBuilder } = agoraToken;

/** Agora uids are unsigned 32-bit integers; 0 means "assign one for me". */
export function parseAgoraUid(value: unknown): number | null {
  const uid = Number(value);
  return Number.isInteger(uid) && uid >= 1 && uid <= 0xffffffff ? uid : null;
}

export interface AgoraTokenDeps {
  appId: string;
  appCertificate: string;
  expireSeconds: number;
  getGroup(groupId: string): Group | undefined;
  tickets: JoinTickets;
}

export interface AgoraTokenResult {
  status: number;
  body: Record<string, unknown>;
}

/**
 * Issues an Agora RTC token. Tokens are only ever issued for the channel of an
 * existing group, for a valid uid, and for passcode rooms only with a join
 * ticket proving the caller passed the passcode check.
 */
export function issueAgoraToken(body: Record<string, unknown> | undefined, deps: AgoraTokenDeps): AgoraTokenResult {
  if (!deps.appId) {
    return { status: 400, body: { error: "AGORA_APP_ID is not configured on the server." } };
  }

  const group = body?.groupId ? deps.getGroup(String(body.groupId)) : undefined;
  if (!group) {
    return { status: 404, body: { error: "Group not found." } };
  }

  if (body?.channelName !== undefined && String(body.channelName) !== group.channelName) {
    return { status: 400, body: { error: "Channel does not belong to this group." } };
  }

  const uid = parseAgoraUid(body?.uid);
  if (uid === null) {
    return { status: 400, body: { error: "A valid uid (1 to 4294967295) is required." } };
  }

  if (group.passcode && !deps.tickets.verify(body?.ticket, group.id, uid)) {
    return { status: 403, body: { error: "Join this room with its passcode first." } };
  }

  const token = deps.appCertificate
    ? RtcTokenBuilder.buildTokenWithUid(
        deps.appId,
        deps.appCertificate,
        group.channelName,
        uid,
        RtcRole.PUBLISHER,
        deps.expireSeconds,
        deps.expireSeconds
      )
    : null;

  return {
    status: 200,
    body: {
      appId: deps.appId,
      channelName: group.channelName,
      uid,
      token,
      expiresIn: token ? deps.expireSeconds : null,
      tokenRequired: Boolean(deps.appCertificate)
    }
  };
}
