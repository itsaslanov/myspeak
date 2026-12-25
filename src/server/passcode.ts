import crypto from "node:crypto";
import { safeEqual } from "./crypto.ts";
import { normalizeRoomCode } from "./roomAccess.ts";
import type { RateLimiter } from "./rateLimit.ts";
import type { Group } from "./types.ts";

/*
 * Room passcodes are stored as "scrypt$<salt hex>$<key hex>". Values that do
 * not match that shape are legacy plain text (at most 20 characters, so they
 * can never be mistaken for a hash) and are re-hashed on the next successful
 * verify or the next time an admin sets the passcode.
 */
const PASSCODE_HASH_PATTERN = /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{64}$/;
const PASSCODE_KEY_LENGTH = 32;

function scryptAsync(secret: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(secret, salt, PASSCODE_KEY_LENGTH, (error, key) => (error ? reject(error) : resolve(key)));
  });
}

export function normalizePasscode(passcode: unknown): string {
  const raw = String(passcode || "").trim();
  if (!raw) return "";
  return raw.slice(0, 20);
}

export function isHashedPasscode(stored: unknown): boolean {
  return typeof stored === "string" && PASSCODE_HASH_PATTERN.test(stored);
}

export async function hashPasscode(passcode: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString("hex");
  const key = await scryptAsync(String(passcode), salt);
  return `scrypt$${salt}$${key.toString("hex")}`;
}

/** Constant-time in both formats; `needsRehash` flags a matching legacy value. */
export async function verifyPasscode(
  passcode: string,
  stored: string
): Promise<{ ok: boolean; needsRehash: boolean }> {
  if (!stored) return { ok: false, needsRehash: false };

  if (isHashedPasscode(stored)) {
    const [, salt, keyHex] = stored.split("$");
    const derived = await scryptAsync(String(passcode), salt);
    return { ok: crypto.timingSafeEqual(derived, Buffer.from(keyHex, "hex")), needsRehash: false };
  }

  const ok = safeEqual(passcode, stored);
  return { ok, needsRehash: ok };
}

/** Normalises and hashes an admin-supplied passcode; "" means no passcode. */
export async function preparePasscode(passcode: unknown): Promise<string> {
  const normalized = normalizePasscode(passcode);
  return normalized ? hashPasscode(normalized) : "";
}

export interface PasscodeFailure {
  ok: false;
  error: string;
  status?: number;
  retryAfter?: number;
}

/**
 * Verifies a passcode attempt for `group`, applying the wrong-passcode rate
 * limit for `ip` and migrating a legacy plain-text value through `persist`.
 * Returns null on success, otherwise the reply to send.
 */
export async function checkGroupPasscode({
  group,
  passcode,
  ip,
  limiter,
  persist
}: {
  group: Group;
  passcode: string;
  ip: string;
  limiter: RateLimiter;
  persist: (groupId: string, hashed: string) => Promise<void>;
}): Promise<PasscodeFailure | null> {
  if (!group.passcode) return null;

  const limit = limiter.check(ip);
  if (!limit.allowed) {
    return {
      ok: false,
      status: 429,
      error: `Too many wrong passcodes. Try again in ${limit.retryAfterSec}s.`,
      retryAfter: limit.retryAfterSec
    };
  }

  const stored = group.passcode;
  const result = await verifyPasscode(passcode, stored);
  if (!result.ok) {
    // Not the admin's master passcode: try the code generated for this session.
    const sessionHash = group.session?.codeHash;
    const code = normalizeRoomCode(passcode);
    if (sessionHash && code && (await verifyPasscode(code, sessionHash)).ok) return null;

    limiter.hit(ip);
    return { ok: false, error: "Wrong passcode." };
  }

  if (result.needsRehash) {
    const hashed = await hashPasscode(stored);
    // Skip if an admin changed the passcode while we were hashing.
    if (group.passcode === stored) {
      group.passcode = hashed;
      await persist(group.id, hashed);
    }
  }

  return null;
}
