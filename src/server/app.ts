import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import cors from "cors";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import helmet from "helmet";
import { Server } from "socket.io";
import { createAdminAuth } from "./auth.ts";
import type { ServerConfig } from "./config.ts";
import type { AppContext } from "./context.ts";
import { createRoomState, replaceGroups } from "./groups.ts";
import { createJoinTickets } from "./joinTicket.ts";
import { createRateLimiter } from "./rateLimit.ts";
import { registerRoutes } from "./routes.ts";
import { KNOCK_TTL_MS, SESSION_GRACE_MS, createRoomInvites } from "./roomAccess.ts";
import { registerSocketHandlers } from "./socket.ts";
import type { Store } from "./store.ts";

/** Builds the Express app, HTTP server and Socket.IO server. Does not listen. */
export function createMySpeakServer(
  config: ServerConfig,
  store: Store | null,
  {
    sessionGraceMs = SESSION_GRACE_MS,
    knockTtlMs = KNOCK_TTL_MS,
  }: { sessionGraceMs?: number; knockTtlMs?: number } = {}
) {
  const app = express();
  const server = http.createServer(app);

  app.set("trust proxy", config.trustProxyHops);
  app.use(
    helmet({
      // The SPA loads Agora (many regional hosts), Google Fonts and the Buy Me
      // a Coffee widget; a CSP would need an allow-list maintained with them.
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
      referrerPolicy: { policy: "strict-origin-when-cross-origin" }
    })
  );
  app.use(cors({ origin: config.corsOrigin, credentials: true }));
  app.use(express.json({ limit: "64kb" }));

  const io = new Server(server, {
    cors: { origin: config.corsOrigin, credentials: true }
  });

  const ctx: AppContext = {
    config,
    store,
    state: createRoomState(),
    io,
    auth: createAdminAuth({
      secret: config.admin.tokenSecret,
      envUser: config.admin.user,
      envPassword: config.admin.password,
      store
    }),
    tickets: createJoinTickets(config.admin.tokenSecret),
    invites: createRoomInvites(config.admin.tokenSecret),
    sessionGraceMs,
    sessionTimers: new Map(),
    knockTtlMs,
    limiters: {
      agoraToken: createRateLimiter({ windowMs: 60_000, max: 30 }),
      adminLogin: createRateLimiter({ windowMs: 15 * 60_000, max: 10 }),
      passcode: createRateLimiter({ windowMs: 10 * 60_000, max: 10 }),
      roomCode: createRateLimiter({ windowMs: 10 * 60_000, max: 30 }),
      invite: createRateLimiter({ windowMs: 60_000, max: 30 }),
      knock: createRateLimiter({ windowMs: 10 * 60_000, max: 3 })
    }
  };

  registerRoutes(app, ctx);
  registerSocketHandlers(ctx);

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error("Express error:", err);
    res.status(500).json({ error: err?.message || "Internal server error" });
  });

  const distDir = path.join(process.cwd(), "dist");
  const indexPath = path.join(distDir, "index.html");
  if (fs.existsSync(indexPath)) {
    app.use(express.static(distDir));
    app.get(/^(?!\/api|\/socket\.io).*/, (_req, res) => {
      res.sendFile(indexPath);
    });
  }

  async function loadGroups(): Promise<void> {
    if (!store) return;
    const records = await store.loadGroups();
    if (!records) return;
    replaceGroups(ctx.state, records);
    console.log(`Loaded ${ctx.state.groups.size} groups from Supabase.`);
  }

  function close(): Promise<void> {
    Object.values(ctx.limiters).forEach((limiter) => limiter.dispose());
    ctx.sessionTimers.forEach((timer) => clearTimeout(timer));
    ctx.state.groups.forEach((group) => group.knocks?.forEach((knock) => clearTimeout(knock.timer)));
    io.close();
    return new Promise((resolve) => server.close(() => resolve()));
  }

  return { app, server, io, ctx, loadGroups, close };
}
