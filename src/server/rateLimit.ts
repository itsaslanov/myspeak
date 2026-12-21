import type { NextFunction, Request, Response } from "express";
import type { Socket } from "socket.io";

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSec: number;
}

export interface RateLimiter {
  /** Records one hit and reports whether it is within the limit. */
  hit(key: string): RateLimitResult;
  /** Reports whether the next hit would be allowed, without recording it. */
  check(key: string): RateLimitResult;
  reset(key: string): void;
  /** Stops the background sweeper (tests, shutdown). */
  dispose(): void;
}

interface Window {
  count: number;
  resetAt: number;
}

/**
 * Fixed-window in-memory rate limiter. Each key gets `max` hits per
 * `windowMs`; expired windows are swept periodically.
 */
export function createRateLimiter({
  windowMs,
  max,
  now = Date.now
}: {
  windowMs: number;
  max: number;
  now?: () => number;
}): RateLimiter {
  const windows = new Map<string, Window>();

  const sweeper = setInterval(() => {
    const time = now();
    for (const [key, entry] of windows) {
      if (entry.resetAt <= time) windows.delete(key);
    }
  }, Math.max(windowMs, 60_000));
  sweeper.unref?.();

  function current(key: string, time: number): Window {
    let entry = windows.get(key);
    if (!entry || entry.resetAt <= time) {
      entry = { count: 0, resetAt: time + windowMs };
      windows.set(key, entry);
    }
    return entry;
  }

  function retryAfter(entry: Window, time: number): number {
    return Math.max(1, Math.ceil((entry.resetAt - time) / 1000));
  }

  return {
    hit(key) {
      const time = now();
      const entry = current(key, time);
      entry.count += 1;
      return { allowed: entry.count <= max, retryAfterSec: retryAfter(entry, time) };
    },
    check(key) {
      const time = now();
      const entry = current(key, time);
      return { allowed: entry.count < max, retryAfterSec: retryAfter(entry, time) };
    },
    reset(key) {
      windows.delete(key);
    },
    dispose() {
      clearInterval(sweeper);
    }
  };
}

/** Express middleware: 429 with Retry-After once the per-IP limit is hit. */
export function rateLimit(limiter: RateLimiter, message: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const result = limiter.hit(req.ip || "unknown");
    if (!result.allowed) {
      res.set("Retry-After", String(result.retryAfterSec));
      res.status(429).json({ error: message, retryAfter: result.retryAfterSec });
      return;
    }
    next();
  };
}

/**
 * Resolves the client IP the way Express does for a numeric "trust proxy"
 * setting: walk `hops` entries back from the socket address through
 * X-Forwarded-For.
 */
export function resolveClientIp(remoteAddress: string, forwardedFor: string, hops: number): string {
  if (!hops) return remoteAddress;
  const forwarded = forwardedFor
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .reverse();
  const addresses = [remoteAddress, ...forwarded];
  return addresses[Math.min(hops, addresses.length - 1)];
}

export function socketClientIp(socket: Socket, hops: number): string {
  const request = socket.request;
  const remote = request?.socket?.remoteAddress || socket.handshake?.address || "unknown";
  return resolveClientIp(remote, String(request?.headers?.["x-forwarded-for"] || ""), hops);
}
