import { afterEach, describe, expect, it, vi } from "vitest";
import {
  checkGroupPasscode,
  hashPasscode,
  isHashedPasscode,
  preparePasscode,
  verifyPasscode
} from "./passcode.ts";
import { createRateLimiter } from "./rateLimit.ts";
import type { RateLimiter } from "./rateLimit.ts";
import type { Group } from "./types.ts";

function makeGroup(passcode: string): Group {
  return {
    id: "grp_1",
    name: "Room",
    channelName: "myspeak-room-1",
    maxUsers: 10,
    passcode,
    createdAt: new Date().toISOString(),
    order: 1,
    participants: new Map()
  };
}

const limiters: RateLimiter[] = [];
function limiter(max = 10) {
  const created = createRateLimiter({ windowMs: 60_000, max });
  limiters.push(created);
  return created;
}

afterEach(() => {
  limiters.splice(0).forEach((l) => l.dispose());
});

describe("passcode hashing", () => {
  it("hashes with scrypt and a random salt", async () => {
    const first = await hashPasscode("1234");
    const second = await hashPasscode("1234");
    expect(isHashedPasscode(first)).toBe(true);
    expect(first).not.toContain("1234");
    expect(first).not.toBe(second);
  });

  it("verifies the right passcode and rejects a wrong one", async () => {
    const stored = await hashPasscode("open sesame");
    expect(await verifyPasscode("open sesame", stored)).toEqual({ ok: true, needsRehash: false });
    expect(await verifyPasscode("open sesam", stored)).toEqual({ ok: false, needsRehash: false });
  });

  it("accepts a legacy plain-text value and flags it for rehash", async () => {
    expect(await verifyPasscode("1234", "1234")).toEqual({ ok: true, needsRehash: true });
    expect(await verifyPasscode("4321", "1234")).toEqual({ ok: false, needsRehash: false });
  });

  it("never treats a plain-text value as a hash", () => {
    expect(isHashedPasscode("scrypt$abc$def")).toBe(false);
    expect(isHashedPasscode("12345678901234567890")).toBe(false);
  });

  it("normalises admin input before hashing and keeps empty as no passcode", async () => {
    expect(await preparePasscode("   ")).toBe("");
    const stored = await preparePasscode("  abcdefghijklmnopqrstuvwxyz  ");
    expect((await verifyPasscode("abcdefghijklmnopqrst", stored)).ok).toBe(true);
  });
});

describe("checkGroupPasscode", () => {
  it("lets anyone into a room without a passcode", async () => {
    const result = await checkGroupPasscode({
      group: makeGroup(""),
      passcode: "",
      ip: "1.1.1.1",
      limiter: limiter(),
      persist: vi.fn()
    });
    expect(result).toBeNull();
  });

  it("succeeds with the right passcode", async () => {
    const group = makeGroup(await hashPasscode("1234"));
    const persist = vi.fn();
    const result = await checkGroupPasscode({ group, passcode: "1234", ip: "1.1.1.1", limiter: limiter(), persist });
    expect(result).toBeNull();
    expect(persist).not.toHaveBeenCalled();
  });

  it("rejects a wrong passcode", async () => {
    const group = makeGroup(await hashPasscode("1234"));
    const result = await checkGroupPasscode({ group, passcode: "0000", ip: "1.1.1.1", limiter: limiter(), persist: vi.fn() });
    expect(result).toEqual({ ok: false, error: "Wrong passcode." });
  });

  it("migrates a legacy plain-text passcode on the next successful verify", async () => {
    const group = makeGroup("1234");
    const persist = vi.fn().mockResolvedValue(undefined);
    const result = await checkGroupPasscode({ group, passcode: "1234", ip: "1.1.1.1", limiter: limiter(), persist });

    expect(result).toBeNull();
    expect(isHashedPasscode(group.passcode)).toBe(true);
    expect(persist).toHaveBeenCalledWith("grp_1", group.passcode);
    expect((await verifyPasscode("1234", group.passcode)).ok).toBe(true);
  });

  it("does not migrate on a wrong legacy passcode", async () => {
    const group = makeGroup("1234");
    const persist = vi.fn();
    await checkGroupPasscode({ group, passcode: "9999", ip: "1.1.1.1", limiter: limiter(), persist });
    expect(group.passcode).toBe("1234");
    expect(persist).not.toHaveBeenCalled();
  });

  it("blocks an IP after too many wrong passcodes, even with the right one", async () => {
    const group = makeGroup(await hashPasscode("1234"));
    const passcodeLimiter = limiter(3);
    const attempt = (passcode: string, ip = "2.2.2.2") =>
      checkGroupPasscode({ group, passcode, ip, limiter: passcodeLimiter, persist: vi.fn() });

    for (let i = 0; i < 3; i++) {
      expect(await attempt(`wrong-${i}`)).toEqual({ ok: false, error: "Wrong passcode." });
    }

    const blocked = await attempt("1234");
    expect(blocked).toMatchObject({ ok: false, status: 429 });
    expect(blocked?.retryAfter).toBeGreaterThan(0);

    // Other clients are unaffected.
    expect(await attempt("1234", "3.3.3.3")).toBeNull();
  });
});
