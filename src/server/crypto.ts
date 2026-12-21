import crypto from "node:crypto";

/** Constant-time string comparison that does not leak length via early exit. */
export function safeEqual(a: unknown, b: unknown): boolean {
  const left = crypto.createHash("sha256").update(String(a)).digest();
  const right = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(left, right);
}

export function hmac(key: crypto.BinaryLike, data: string): string {
  return crypto.createHmac("sha256", key).update(data).digest("base64url");
}

/** Constant-time comparison of two base64url signatures. */
export function signatureMatches(actual: string | undefined, expected: string): boolean {
  const actualBuffer = Buffer.from(actual || "");
  const expectedBuffer = Buffer.from(expected);
  return actualBuffer.length === expectedBuffer.length && crypto.timingSafeEqual(actualBuffer, expectedBuffer);
}
