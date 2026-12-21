import crypto from "node:crypto";
import { hmac, signatureMatches } from "./crypto.ts";

export const JOIN_TICKET_TTL_MS = 5 * 60 * 1000;

export interface JoinTickets {
  /** Signs a ticket for `groupId`, optionally bound to one Agora uid. */
  sign(groupId: string, uid?: number | null): string;
  verify(ticket: unknown, groupId: string, uid: number): boolean;
}

interface TicketClaims {
  gid: string;
  uid: number | null;
  exp: number;
}

/**
 * Join tickets prove that the holder passed the passcode check for one group.
 * They are short-lived and HMAC-signed with a key derived from the admin
 * secret, so they cannot be confused with admin session tokens.
 */
export function createJoinTickets(
  secret: string,
  { ttlMs = JOIN_TICKET_TTL_MS, now = Date.now }: { ttlMs?: number; now?: () => number } = {}
): JoinTickets {
  const key = crypto.createHmac("sha256", secret).update("myspeak:join-ticket").digest();

  return {
    sign(groupId, uid) {
      const claims: TicketClaims = {
        gid: String(groupId),
        uid: Number.isInteger(uid) ? (uid as number) : null,
        exp: now() + ttlMs
      };
      const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
      return `${payload}.${hmac(key, payload)}`;
    },

    verify(ticket, groupId, uid) {
      if (typeof ticket !== "string" || !ticket.includes(".")) return false;

      const [payload, signature] = ticket.split(".");
      if (!signatureMatches(signature, hmac(key, payload))) return false;

      try {
        const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as TicketClaims;
        if (claims.gid !== String(groupId)) return false;
        if (typeof claims.exp !== "number" || now() > claims.exp) return false;
        if (claims.uid !== null && claims.uid !== uid) return false;
        return true;
      } catch {
        return false;
      }
    }
  };
}
