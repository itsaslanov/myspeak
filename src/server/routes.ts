import type { Express, Request, Response } from "express";
import { issueAgoraToken } from "./agora.ts";
import { broadcastGroups } from "./context.ts";
import type { AppContext } from "./context.ts";
import { clampMaxUsers, createGroup, normalizeGroupName, serializeGroup, serializeGroups } from "./groups.ts";
import { preparePasscode } from "./passcode.ts";
import { rateLimit } from "./rateLimit.ts";

export function registerRoutes(app: Express, ctx: AppContext): void {
  const { config, store, state, io, auth, tickets, limiters } = ctx;
  const { groups, sockets, chatMessages } = state;
  const { requireAdmin } = auth;

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.get("/api/config", (_req, res) => {
    res.json({
      agoraAppId: config.agora.appId,
      tokenEnabled: Boolean(config.agora.appCertificate)
    });
  });

  app.get("/api/groups", (_req, res) => {
    res.json({ groups: serializeGroups(state) });
  });

  app.post(
    "/api/admin/login",
    rateLimit(limiters.adminLogin, "Too many sign-in attempts. Try again later."),
    async (req: Request, res: Response) => {
      const username = String(req.body?.username || "").trim();
      const password = String(req.body?.password || "");

      if (!(await auth.validateLogin(username, password))) {
        res.status(401).json({ error: "Wrong admin username or password." });
        return;
      }

      limiters.adminLogin.reset(req.ip || "unknown");
      res.json({ token: auth.signSession(username), admin: { username } });
    }
  );

  app.get("/api/admin/me", requireAdmin, (_req, res) => {
    res.json({ admin: { username: res.locals.admin.sub } });
  });

  app.post("/api/admin/credentials", requireAdmin, async (req, res) => {
    if (!store) {
      res.status(500).json({ error: "Supabase is not configured for admin credentials." });
      return;
    }

    const username = String(req.body?.username || "").trim();
    const password = String(req.body?.password || "");
    if (!username || !password) {
      res.status(400).json({ error: "Admin username and password are required." });
      return;
    }

    if (!(await store.saveAdminCredentials(username, password))) {
      res.status(500).json({ error: "Unable to save admin credentials." });
      return;
    }

    res.json({ ok: true, admin: { username } });
  });

  app.post("/api/groups", requireAdmin, async (req, res) => {
    const name = normalizeGroupName(req.body?.name);
    if (name.length < 2) {
      res.status(400).json({ error: "Group name must be at least 2 characters." });
      return;
    }

    const group = createGroup(state, {
      name,
      maxUsers: req.body?.maxUsers,
      passcodeHash: await preparePasscode(req.body?.passcode),
      numericIds: Boolean(store)
    });

    await store?.persistGroup(group);
    broadcastGroups(ctx);
    res.status(201).json({ group: serializeGroup(group) });
  });

  app.delete("/api/groups/:id", requireAdmin, async (req, res) => {
    const group = groups.get(String(req.params.id));
    if (!group) {
      res.status(404).json({ error: "Group not found." });
      return;
    }

    io.to(group.id).emit("group:deleted", { id: group.id });
    // Anyone still waiting at the door gets an answer right away.
    group.knocks?.forEach((knock) => {
      clearTimeout(knock.timer);
      io.to(knock.socketId).emit("knock:resolved", { knockId: knock.id, groupId: group.id, status: "timeout" });
    });
    group.knocks?.clear();
    for (const socketId of group.participants.keys()) {
      sockets.delete(socketId);
    }
    io.in(group.id).socketsLeave(group.id);

    await store?.deleteGroup(group.id);
    await store?.deleteChat(group.id);
    groups.delete(group.id);
    chatMessages.delete(group.id);
    broadcastGroups(ctx);
    res.json({ ok: true });
  });

  app.patch("/api/groups/:id", requireAdmin, async (req, res) => {
    const group = groups.get(String(req.params.id));
    if (!group) {
      res.status(404).json({ error: "Group not found." });
      return;
    }

    const updates: Record<string, unknown> = {};

    if (req.body?.name !== undefined) {
      const name = normalizeGroupName(req.body.name);
      if (name.length < 2) {
        res.status(400).json({ error: "Group name must be at least 2 characters." });
        return;
      }
      group.name = name;
      updates.name = name;
    }

    if (req.body?.maxUsers !== undefined) {
      const maxUsers = clampMaxUsers(req.body.maxUsers, 2);
      group.maxUsers = maxUsers;
      updates.maxusers = maxUsers;
    }

    if (req.body?.passcode !== undefined) {
      const passcode = await preparePasscode(req.body.passcode);
      group.passcode = passcode;
      updates.passcode = passcode;
    }

    if (Object.keys(updates).length > 0) {
      await store?.updateGroup(group.id, updates);
    }

    broadcastGroups(ctx);
    res.json({ ok: true, group: serializeGroup(group) });
  });

  app.put("/api/groups/reorder", requireAdmin, async (req, res) => {
    const { order } = req.body ?? {};
    if (!Array.isArray(order)) {
      res.status(400).json({ error: "order must be an array of group IDs." });
      return;
    }

    const changed: Array<{ id: string; order: number }> = [];
    order.forEach((rawId: unknown, index: number) => {
      const group = groups.get(String(rawId));
      if (group) {
        group.order = index;
        changed.push({ id: group.id, order: index });
      }
    });

    if (store) {
      for (const row of changed) {
        await store.updateGroup(row.id, { order: row.order });
      }
    }

    broadcastGroups(ctx);
    res.json({ ok: true });
  });

  app.post(
    "/api/agora/token",
    rateLimit(limiters.agoraToken, "Too many voice token requests. Try again shortly."),
    (req: Request, res: Response) => {
      const result = issueAgoraToken(req.body, {
        appId: config.agora.appId,
        appCertificate: config.agora.appCertificate,
        expireSeconds: config.agora.tokenExpireSeconds,
        getGroup: (groupId) => groups.get(groupId),
        tickets
      });
      res.status(result.status).json(result.body);
    }
  );
}
