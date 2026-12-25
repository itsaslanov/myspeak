import crypto from "node:crypto";
import { hmac, signatureMatches } from "./crypto.ts";

/*
 * Private rooms can be opened with a code generated on the spot, and shared
 * with signed invite links. Both belong to one "session" of the room: from
 * the moment the code is generated until the room has been empty for a short
 * grace period. Ending the session wipes the code and bumps the epoch, which
 * invalidates every invite link issued during it.
 */

/** 32 symbols without the look-alikes 0/O and 1/I, so 8 characters carry 40 bits. */
export const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const ROOM_CODE_LENGTH = 8;

/**
 * How long a room keeps its session after the last person's connection drops,
 * so a reload does not lose it. Leaving on purpose ends the session at once.
 */
export const SESSION_GRACE_MS = 20_000;
/** How long a freshly generated code waits for its first person to join. */
export const CODE_CLAIM_MS = 60_000;
export const INVITE_TTL_MS = 60 * 60 * 1000;

/*
 * Knock to join: someone outside asks, anyone inside admits or denies. The
 * room code is never sent to the person knocking. An admit creates a random,
 * single-use admission pass that expires quickly and only works for the
 * current session.
 */
export const KNOCK_TTL_MS = 60_000;
export const ADMISSION_TTL_MS = 60_000;
export const KNOCK_DENY_COOLDOWN_MS = 2 * 60_000;
export const MAX_PENDING_KNOCKS = 5;

export interface Knock {
  id: string;
  /** The knocker's home-page socket; told the outcome, and withdrawn if it disconnects. */
  socketId: string;
  ip: string;
  displayName: string;
  avatar: string;
  timer: ReturnType<typeof setTimeout>;
}

export interface Admission {
  epoch: number;
  expiresAt: number;
}

/** 256 random bits, URL-safe. Unguessable, so possession is proof of admission. */
export function createAdmissionPass(): string {
  return crypto.randomBytes(32).toString("base64url");
}

export interface RoomSession {
  /** scrypt hash of the generated code, or "" when the session has invites but no code. */
  codeHash: string;
  /** Changes with every new session; invites carry it so old links stop working. */
  epoch: number;
}

/**
 * A random room code like "K7QM-9PXD" (shown with a dash, stored without).
 * Uses crypto randomness; 256 is a multiple of 32, so there is no modulo bias.
 */
export function generateRoomCode(randomBytes: (size: number) => Buffer = crypto.randomBytes): string {
  const bytes = randomBytes(ROOM_CODE_LENGTH);
  let code = "";
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
  }
  return code;
}

/** Accepts what people actually type: lower case, spaces and dashes are ignored. */
export function normalizeRoomCode(input: unknown): string {
  return String(input ?? "")
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .slice(0, 32);
}

/** "K7QM9PXD" → "K7QM-9PXD", easier to read aloud and type. */
export function formatRoomCode(code: string): string {
  return code.length === ROOM_CODE_LENGTH ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

export interface RoomInvites {
  sign(groupId: string, epoch: number): { token: string; expiresAt: number };
  verify(token: unknown, groupId: string, epoch: number): boolean;
}

interface InviteClaims {
  gid: string;
  ep: number;
  exp: number;
}

/**
 * Invite tokens: HMAC-signed with a key derived from the admin secret (kept
 * separate from join tickets and admin sessions), bound to one room and one
 * session epoch, and short-lived.
 */
export function createRoomInvites(
  secret: string,
  { ttlMs = INVITE_TTL_MS, now = Date.now }: { ttlMs?: number; now?: () => number } = {}
): RoomInvites {
  const key = crypto.createHmac("sha256", secret).update("myspeak:room-invite").digest();

  return {
    sign(groupId, epoch) {
      const claims: InviteClaims = { gid: String(groupId), ep: epoch, exp: now() + ttlMs };
      const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
      return { token: `${payload}.${hmac(key, payload)}`, expiresAt: claims.exp };
    },

    verify(token, groupId, epoch) {
      if (typeof token !== "string" || token.length > 512 || !token.includes(".")) return false;

      const [payload, signature] = token.split(".");
      if (!signatureMatches(signature, hmac(key, payload))) return false;

      try {
        const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as InviteClaims;
        return claims.gid === String(groupId) && claims.ep === epoch && typeof claims.exp === "number" && now() <= claims.exp;
      } catch {
        return false;
      }
    },
  };
}
