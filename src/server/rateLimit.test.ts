import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMySpeakServer } from "./app.ts";
import { loadConfig } from "./config.ts";
import { createRateLimiter, resolveClientIp } from "./rateLimit.ts";

describe("createRateLimiter", () => {
  it("allows `max` hits per window, then reports a retry delay", () => {
    let now = 0;
    const limiter = createRateLimiter({ windowMs: 10_000, max: 2, now: () => now });

    expect(limiter.hit("a").allowed).toBe(true);
    expect(limiter.hit("a").allowed).toBe(true);
    const third = limiter.hit("a");
    expect(third).toEqual({ allowed: false, retryAfterSec: 10 });

    // Separate keys have separate budgets.
    expect(limiter.hit("b").allowed).toBe(true);

    now = 10_000;
    expect(limiter.hit("a").allowed).toBe(true);
    limiter.dispose();
  });

  it("check() does not consume budget and reset() clears it", () => {
    const limiter = createRateLimiter({ windowMs: 10_000, max: 1 });
    expect(limiter.check("a").allowed).toBe(true);
    expect(limiter.check("a").allowed).toBe(true);
    limiter.hit("a");
    expect(limiter.check("a").allowed).toBe(false);
    limiter.reset("a");
    expect(limiter.check("a").allowed).toBe(true);
    limiter.dispose();
  });
});

describe("resolveClientIp", () => {
  it("ignores X-Forwarded-For when no proxy is trusted", () => {
    expect(resolveClientIp("10.0.0.1", "6.6.6.6", 0)).toBe("10.0.0.1");
  });

  it("takes the address added by the trusted proxy, not a spoofed one", () => {
    expect(resolveClientIp("10.0.0.1", "6.6.6.6, 203.0.113.9", 1)).toBe("203.0.113.9");
    expect(resolveClientIp("10.0.0.1", "", 1)).toBe("10.0.0.1");
  });
});

describe("HTTP rate limits", () => {
  const { config } = loadConfig({
    ADMIN_USER: "owner",
    ADMIN_PASSWORD: "pw",
    ADMIN_TOKEN_SECRET: "x".repeat(48),
    AGORA_APP_ID: "0123456789abcdef0123456789abcdef"
  });
  const instance = createMySpeakServer(config, null);
  let base = "";

  beforeAll(async () => {
    await new Promise<void>((resolve) => instance.server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(instance.server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await instance.close();
  });

  const post = (path: string, body: unknown) =>
    fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  it("returns 429 with a retry hint after too many admin sign-ins", async () => {
    const statuses: number[] = [];
    let last: Response | undefined;
    for (let i = 0; i < 11; i++) {
      last = await post("/api/admin/login", { username: "owner", password: "wrong" });
      statuses.push(last.status);
    }
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(last!.status).toBe(429);
    expect(Number(last!.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await last!.json()).retryAfter).toBeGreaterThan(0);
  });

  it("returns 429 after too many token requests", async () => {
    let last: Response | undefined;
    for (let i = 0; i < 31; i++) last = await post("/api/agora/token", { groupId: "none", uid: 1 });
    expect(last!.status).toBe(429);
    expect(last!.headers.get("retry-after")).toBeTruthy();
  });

  it("sends security headers", async () => {
    const res = await fetch(`${base}/api/health`);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("x-powered-by")).toBeNull();
  });
});
