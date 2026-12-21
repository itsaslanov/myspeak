import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { hmac, safeEqual, signatureMatches } from "./crypto.ts";

/** Admin password hash format: "<salt hex>:<scrypt key hex>". */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64);
  return `${salt}:${derived.toString("hex")}`;
}

export function verifyPassword(password: string, storedHash: unknown): boolean {
  if (!storedHash || typeof storedHash !== "string") return false;

  const [salt, key] = storedHash.split(":");
  if (!salt || !key) return false;

  const derivedBuffer = crypto.scryptSync(password, salt, 64);
  const keyBuffer = Buffer.from(key, "hex");
  if (derivedBuffer.length !== keyBuffer.length) return false;

  return crypto.timingSafeEqual(derivedBuffer, keyBuffer);
}

export interface AdminSession {
  sub: string;
  role: "admin";
  sid: string;
  exp: number;
}

/** Persistence needed for admin accounts stored outside the environment. */
export interface AdminStore {
  /** Returns the stored scrypt hash for `username`, or null. */
  getAdminPasswordHash(username: string): Promise<string | null>;
  countAdmins(): Promise<number>;
  saveAdminCredentials(username: string, password: string): Promise<boolean>;
}

export interface AdminAuth {
  validateLogin(username: string, password: string): Promise<boolean>;
  signSession(username: string): string;
  verifySession(token: unknown): AdminSession | null;
  /** Express middleware; the session is placed in res.locals.admin. */
  requireAdmin(req: Request, res: Response, next: NextFunction): void;
}

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Admin sign-in and sessions. Only one admin session is valid at a time:
 * signing a new one invalidates the previous token.
 */
export function createAdminAuth({
  secret,
  envUser,
  envPassword,
  store,
  now = Date.now
}: {
  secret: string;
  envUser: string;
  envPassword: string;
  store: AdminStore | null;
  now?: () => number;
}): AdminAuth {
  if (!secret) throw new Error("An admin token secret is required.");

  const envCredentialsLoaded = Boolean(envUser && envPassword);
  let activeSessionId: string | null = null;

  async function validateLogin(username: string, password: string): Promise<boolean> {
    if (!username || !password) return false;

    if (store) {
      const passwordHash = await store.getAdminPasswordHash(username);
      if (passwordHash && verifyPassword(password, passwordHash)) return true;

      // First sign-in on an empty admin table bootstraps the first account.
      if (!passwordHash && (await store.countAdmins()) === 0) {
        await store.saveAdminCredentials(username, password);
        return true;
      }
    }

    return envCredentialsLoaded && safeEqual(username, envUser) && safeEqual(password, envPassword);
  }

  function signSession(username: string): string {
    activeSessionId = crypto.randomUUID();
    const session: AdminSession = { sub: username, role: "admin", sid: activeSessionId, exp: now() + SESSION_TTL_MS };
    const payload = Buffer.from(JSON.stringify(session)).toString("base64url");
    return `${payload}.${hmac(secret, payload)}`;
  }

  function verifySession(token: unknown): AdminSession | null {
    if (typeof token !== "string" || !token.includes(".")) return null;

    const [payload, signature] = token.split(".");
    if (!signatureMatches(signature, hmac(secret, payload))) return null;

    try {
      const session = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as AdminSession;
      if (session.role !== "admin" || session.sid !== activeSessionId || now() > session.exp) return null;
      return session;
    } catch {
      return null;
    }
  }

  function requireAdmin(req: Request, res: Response, next: NextFunction): void {
    const token = req.headers.authorization?.replace(/^Bearer\s+/i, "");
    const session = verifySession(token);
    if (!session) {
      res.status(401).json({ error: "Admin sign in is required." });
      return;
    }
    res.locals.admin = session;
    next();
  }

  return { validateLogin, signSession, verifySession, requireAdmin };
}
