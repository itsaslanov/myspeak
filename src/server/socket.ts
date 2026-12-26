import type { Socket } from "socket.io";
import { parseAgoraUid } from "./agora.ts";
import { appendChatMessage, broadcastGroups, loadChatForGroup } from "./context.ts";
import type { AppContext } from "./context.ts";
import { normalizeClientId, serializeGroup, serializeGroups, systemMessage } from "./groups.ts";
import { checkGroupPasscode } from "./passcode.ts";
import { socketClientIp } from "./rateLimit.ts";
import crypto from "node:crypto";
import {
  ADMISSION_TTL_MS,
  KNOCK_DENY_COOLDOWN_MS,
  MAX_PENDING_KNOCKS,
  acceptsRoomCode,
  addPendingCode,
  createAdmissionPass,
  formatRoomCode,
  generateRoomCode,
  hashRoomCode,
} from "./roomAccess.ts";
import type { Group, Reply } from "./types.ts";

type Payload = Record<string, any> | undefined;

function asReply(respond: unknown): Reply {
  return typeof respond === "function" ? (respond as Reply) : () => {};
}

export function registerSocketHandlers(ctx: AppContext): void {
  const { io, state, store, auth, tickets, invites, limiters, config, sessionTimers, sessionGraceMs, knockTtlMs } = ctx;
  const { groups, sockets, chatMessages } = state;

  /**
   * A private room's code and invites live only while people use the room.
   * Once it has been empty for the grace period, the session ends: the code is
   * wiped and old invite links stop working (their epoch no longer matches).
   */
  function endSession(group: Group): void {
    cancelSessionEnd(group);
    group.session = null;
    group.admissions?.clear();
    const now = Date.now();
    group.knockCooldowns?.forEach((until, ip) => {
      if (until <= now) group.knockCooldowns!.delete(ip);
    });
  }

  function scheduleSessionEnd(group: Group): void {
    if (!group.session || group.participants.size > 0) return;
    cancelSessionEnd(group);
    const timer = setTimeout(() => {
      sessionTimers.delete(group.id);
      if (groups.get(group.id) !== group || group.participants.size > 0) return;
      endSession(group);
      broadcastGroups(ctx);
    }, sessionGraceMs);
    timer.unref?.();
    sessionTimers.set(group.id, timer);
  }

  function cancelSessionEnd(group: Group): void {
    const timer = sessionTimers.get(group.id);
    if (timer) clearTimeout(timer);
    sessionTimers.delete(group.id);
  }

  /** Starts a new session (new epoch). `codeHash` is "" for invite-only sessions. */
  function startSession(group: Group, codeHash: string) {
    group.sessionEpoch = (group.sessionEpoch ?? 0) + 1;
    group.session = { codeHash, epoch: group.sessionEpoch };
    return group.session;
  }

  type KnockOutcome = "admitted" | "denied" | "timeout" | "cancelled";

  /** Public view of a knock for the people inside: no socket id, no IP. */
  function knockView(knock: { id: string; displayName: string; avatar: string }) {
    return { knockId: knock.id, displayName: knock.displayName, avatar: knock.avatar };
  }

  /**
   * Ends a knock: removes it, tells everyone inside to drop the notice, and
   * tells the knocker the outcome (with an admission pass when admitted).
   */
  function endKnock(group: Group, knockId: string, outcome: KnockOutcome, extra: Record<string, unknown> = {}): boolean {
    const knock = group.knocks?.get(knockId);
    if (!knock) return false;
    clearTimeout(knock.timer);
    group.knocks!.delete(knockId);
    io.to(group.id).emit("knock:removed", { knockId });
    if (outcome !== "cancelled") {
      io.to(knock.socketId).emit("knock:resolved", { knockId, groupId: group.id, status: outcome, ...extra });
    }
    return true;
  }

  /** Nobody left inside to answer: every waiting knock ends as unanswered. */
  function endAllKnocks(group: Group): void {
    for (const knockId of Array.from(group.knocks?.keys() ?? [])) endKnock(group, knockId, "timeout");
  }

  /**
   * `deliberate` means the person chose to go (Leave, back button) rather than
   * losing their connection. The last one out then frees the room right away.
   */
  function leaveGroup(socket: Socket, deliberate = false): void {
    const active = sockets.get(socket.id);
    if (!active) return;

    const group = groups.get(active.groupId);
    if (group) {
      const displayName = group.participants.get(socket.id)?.displayName;
      group.participants.delete(socket.id);
      socket.leave(group.id);
      io.to(group.id).emit("presence:update", serializeGroup(group));

      if (displayName) {
        appendChatMessage(ctx, group.id, systemMessage(`${displayName} left the group`, "leave"));
      }
      if (group.participants.size === 0) {
        endAllKnocks(group);
        if (deliberate) endSession(group);
        else scheduleSessionEnd(group);
      }
    }

    sockets.delete(socket.id);
    broadcastGroups(ctx);
  }

  /**
   * Drops a single participant from a room without the "left the group"
   * chatter. When the same person rejoins (a second tab, a reload racing the
   * old socket's disconnect, or a reconnect), the stale session is evicted
   * silently and the newest connection takes over, so one person can never
   * occupy two seats.
   */
  function evictParticipant(group: Group, targetSocketId: string): boolean {
    if (!group.participants.has(targetSocketId)) return false;

    group.participants.delete(targetSocketId);
    sockets.delete(targetSocketId);

    const targetSocket = io.sockets.sockets.get(targetSocketId);
    if (targetSocket) {
      targetSocket.leave(group.id);
      targetSocket.emit("presence:replaced", { groupId: group.id });
    }
    return true;
  }

  /** Evicts every other presence in `group` from the same browser. */
  function evictClientSessions(group: Group, clientId: string, keepSocketId: string): number {
    if (!clientId) return 0;

    let evicted = 0;
    for (const [socketId, participant] of Array.from(group.participants.entries())) {
      if (socketId === keepSocketId) continue;
      if (participant.clientId && participant.clientId === clientId) {
        if (evictParticipant(group, socketId)) evicted += 1;
      }
    }
    return evicted;
  }

  /** The room and participant record for a socket that has joined one. */
  function activeMembership(socket: Socket) {
    const active = sockets.get(socket.id);
    if (!active) return { error: "Join a room first." } as const;
    const group = groups.get(active.groupId);
    if (!group) return { error: "Room not found." } as const;
    return { group, participant: group.participants.get(socket.id) };
  }

  function verifyPasscodeFor(socket: Socket, group: Group, passcode: string) {
    return checkGroupPasscode({
      group,
      passcode,
      ip: socketClientIp(socket, config.trustProxyHops),
      limiter: limiters.passcode,
      persist: async (groupId, hashed) => {
        await store?.updateGroup(groupId, { passcode: hashed });
      }
    });
  }

  io.on("connection", (socket) => {
    socket.emit("groups:update", serializeGroups(state));

    // Hands out a code for an empty private room. It reserves nothing: the room
    // stays free for everyone until somebody joins, so pressing Generate on
    // every card cannot keep others out.
    socket.on("room:generate-code", (payload: Payload, respond: unknown) => {
      const reply = asReply(respond);
      const group = groups.get(String(payload?.groupId || ""));
      if (!group) return reply({ ok: false, error: "Group not found." });
      if (!group.passcode) return reply({ ok: false, error: "Only private rooms use codes." });
      if (group.participants.size > 0 || group.session) {
        return reply({ ok: false, error: "This room is in use. Ask someone inside for an invite link." });
      }

      const limit = limiters.roomCode.hit(socketClientIp(socket, config.trustProxyHops));
      if (!limit.allowed) {
        return reply({ ok: false, status: 429, error: `Too many codes. Try again in ${limit.retryAfterSec}s.`, retryAfter: limit.retryAfterSec });
      }

      // One pending code per person: a new one replaces the last, in any room.
      for (const other of groups.values()) {
        other.pendingCodes?.forEach((entry, hash) => {
          if (entry.ownerId === socket.id) other.pendingCodes!.delete(hash);
        });
      }
      const code = generateRoomCode();
      addPendingCode(group, code, socket.id);
      return reply({ ok: true, code: formatRoomCode(code) });
    });

    // People inside a private room can mint an invite link for this session.
    socket.on("room:create-invite", (_payload: Payload, respond: unknown) => {
      const reply = asReply(respond);
      const membership = activeMembership(socket);
      if ("error" in membership) return reply({ ok: false, error: membership.error });
      const { group, participant } = membership;
      if (!participant) return reply({ ok: false, error: "Not in this room." });
      if (!group.passcode) return reply({ ok: false, error: "Open rooms do not need invites." });

      const limit = limiters.invite.hit(socket.id);
      if (!limit.allowed) return reply({ ok: false, status: 429, error: "Too many invites. Try again shortly." });

      // Joined with the admin passcode: open an invite-only session now.
      const session = group.session ?? startSession(group, "");
      const { token, expiresAt } = invites.sign(group.id, session.epoch);
      return reply({ ok: true, token, expiresAt });
    });

    // Knock to join: ask the people inside a private room to let you in.
    socket.on("knock:request", (payload: Payload, respond: unknown) => {
      const reply = asReply(respond);
      const group = groups.get(String(payload?.groupId || ""));
      if (!group) return reply({ ok: false, error: "Group not found." });
      if (!group.passcode) return reply({ ok: false, error: "This room is open. Just join." });
      if (group.participants.size === 0) return reply({ ok: false, error: "Nobody is inside to let you in." });
      if (group.participants.size >= group.maxUsers) return reply({ ok: false, error: "This room is full." });

      const displayName = String(payload?.displayName || "").trim().replace(/\s+/g, " ").slice(0, 32);
      if (!displayName) return reply({ ok: false, error: "Please enter your name first." });
      const avatar = String(payload?.avatar || "").slice(0, 32);
      const ip = socketClientIp(socket, config.trustProxyHops);

      group.knockCooldowns ??= new Map();
      const cooldownUntil = group.knockCooldowns.get(ip) ?? 0;
      if (cooldownUntil > Date.now()) {
        const wait = Math.ceil((cooldownUntil - Date.now()) / 1000);
        return reply({ ok: false, status: 429, error: `You can ask again in ${wait}s.`, retryAfter: wait });
      }

      group.knocks ??= new Map();
      for (const knock of group.knocks.values()) {
        if (knock.socketId === socket.id) return reply({ ok: false, error: "You are already waiting." });
      }
      if (group.knocks.size >= MAX_PENDING_KNOCKS) {
        return reply({ ok: false, error: "Too many people are waiting. Try again soon." });
      }

      const limit = limiters.knock.hit(`${ip}|${group.id}`);
      if (!limit.allowed) {
        return reply({ ok: false, status: 429, error: `Too many requests. Try again in ${limit.retryAfterSec}s.`, retryAfter: limit.retryAfterSec });
      }

      const id = crypto.randomUUID();
      const timer = setTimeout(() => endKnock(group, id, "timeout"), knockTtlMs);
      timer.unref?.();
      const knock = { id, socketId: socket.id, ip, displayName, avatar, timer };
      group.knocks.set(id, knock);

      io.to(group.id).emit("knock:incoming", knockView(knock));
      return reply({ ok: true, knockId: id, expiresInMs: knockTtlMs });
    });

    socket.on("knock:cancel", (payload: Payload, respond: unknown) => {
      const reply = asReply(respond);
      const knockId = String(payload?.knockId || "");
      for (const group of groups.values()) {
        const knock = group.knocks?.get(knockId);
        if (knock && knock.socketId === socket.id) {
          endKnock(group, knockId, "cancelled");
          return reply({ ok: true });
        }
      }
      return reply({ ok: false, error: "Nothing to cancel." });
    });

    // Anyone inside the room may answer; the first answer wins.
    socket.on("knock:respond", (payload: Payload, respond: unknown) => {
      const reply = asReply(respond);
      const membership = activeMembership(socket);
      if ("error" in membership) return reply({ ok: false, error: membership.error });
      const { group, participant } = membership;
      if (!participant) return reply({ ok: false, error: "Not in this room." });

      const knockId = String(payload?.knockId || "");
      const knock = group.knocks?.get(knockId);
      if (!knock) return reply({ ok: false, error: "That request is no longer waiting." });

      if (payload?.admit === true) {
        if (group.participants.size >= group.maxUsers) {
          endKnock(group, knockId, "denied", { reason: "full" });
          return reply({ ok: false, error: "The room is full now." });
        }
        // Joined with the admin passcode: open a session so the pass has an epoch.
        const session = group.session ?? startSession(group, "");
        const pass = createAdmissionPass();
        group.admissions ??= new Map();
        group.admissions.set(pass, { epoch: session.epoch, expiresAt: Date.now() + ADMISSION_TTL_MS });
        endKnock(group, knockId, "admitted", { admission: pass, admittedBy: participant.displayName });
      } else {
        group.knockCooldowns ??= new Map();
        group.knockCooldowns.set(knock.ip, Date.now() + KNOCK_DENY_COOLDOWN_MS);
        endKnock(group, knockId, "denied");
      }
      return reply({ ok: true });
    });

    socket.on("group:verify-passcode", async (payload: Payload, respond: unknown) => {
      const reply = asReply(respond);
      const group = groups.get(String(payload?.groupId || ""));
      const passcode = String(payload?.passcode || "");

      if (!group) return reply({ ok: false, error: "Group not found." });

      const failure = await verifyPasscodeFor(socket, group, passcode);
      if (failure) return reply({ ...failure });

      return reply({ ok: true });
    });

    socket.on("presence:join", async (payload: Payload, respond: unknown) => {
      const reply = asReply(respond);
      const group = groups.get(String(payload?.groupId || ""));
      const displayName = String(payload?.displayName || "").trim().slice(0, 32);
      const uid = Number(payload?.uid);
      const passcode = String(payload?.passcode || "");
      const adminToken = String(payload?.adminToken || "");
      const avatar = String(payload?.avatar || "").slice(0, 32);
      const clientId = normalizeClientId(payload?.clientId);
      const micMuted = !!payload?.micMuted;
      const isAdmin = !!auth.verifySession(adminToken);

      if (!group) return reply({ ok: false, error: "Group not found." });
      if (!displayName) return reply({ ok: false, error: "Please enter your name first." });

      // A valid invite for the current session stands in for the passcode,
      // and so does an unused admission pass from an approved knock.
      const admission = typeof payload?.admission === "string" ? group.admissions?.get(payload.admission) : undefined;
      const admitted = Boolean(
        admission && group.session && admission.epoch === group.session.epoch && admission.expiresAt >= Date.now()
      );
      if (admission) group.admissions!.delete(payload!.admission); // single use, valid or not
      const invited =
        admitted || Boolean(group.session && invites.verify(payload?.invite, group.id, group.session.epoch));
      if (!invited && (payload?.invite || payload?.admission) && !passcode) {
        // Expired, from a session that ended, or not for this room.
        return reply({
          ok: false,
          accessDenied: true,
          error: payload?.admission ? "Your approval expired. Ask to join again." : "This invite link has expired. Ask for a new one.",
        });
      }
      const byCode = !invited && acceptsRoomCode(group, passcode);
      if (!invited) {
        const failure = await verifyPasscodeFor(socket, group, passcode);
        if (failure) return reply({ ...failure, accessDenied: true });
        // Someone else may have opened the room in the meantime; first one wins.
        if (byCode && !acceptsRoomCode(group, passcode)) {
          return reply({ ok: false, accessDenied: true, error: "Someone else just opened this room. Ask to join." });
        }
      }
      // The room may have been deleted, or this socket disconnected, while the
      // passcode was being hashed.
      if (groups.get(group.id) !== group) return reply({ ok: false, error: "Group not found." });
      if (socket.disconnected) return;

      // One person, one seat. A user who opens the room link in a second tab
      // (or whose old socket is still lingering after a reload/reconnect)
      // must not appear as a second participant — otherwise they can talk to
      // themselves. The newest connection takes over: the previous session is
      // evicted and told it was replaced, and their own old seat does not
      // count against the room capacity.
      let ownSessions = 0;
      if (clientId) {
        for (const [socketId, participant] of group.participants) {
          if (socketId !== socket.id && participant.clientId === clientId) ownSessions += 1;
        }
      }
      const selfInGroup = group.participants.has(socket.id) ? 1 : 0;

      // Check capacity before leaving any current room, so a rejected join
      // never kicks a user out of the room they were already in.
      if (group.participants.size - ownSessions - selfInGroup >= group.maxUsers) {
        return reply({ ok: false, error: "This group is full." });
      }

      leaveGroup(socket);
      const replaced = evictClientSessions(group, clientId, socket.id) > 0;

      // First one in with a generated code opens the room under that code, and
      // whoever opens it, all other pending codes are void.
      if (!group.session && acceptsRoomCode(group, passcode)) startSession(group, hashRoomCode(passcode));
      group.pendingCodes?.clear();

      socket.join(group.id);
      group.participants.set(socket.id, {
        socketId: socket.id,
        uid,
        displayName,
        avatar,
        clientId,
        micMuted,
        admin: isAdmin,
        joinedAt: new Date().toISOString()
      });
      sockets.set(socket.id, { groupId: group.id });
      cancelSessionEnd(group);

      const serialized = serializeGroup(group);
      io.to(group.id).emit("presence:update", serialized);
      broadcastGroups(ctx);

      // A takeover by the same person isn't a real join, so don't announce it.
      if (!replaced) {
        appendChatMessage(ctx, group.id, systemMessage(`${displayName} joined the group`, "join"));
      }

      // Show the newcomer anyone who is already waiting at the door.
      if (group.knocks?.size) socket.emit("knock:list", Array.from(group.knocks.values()).map(knockView));

      // Proof for /api/agora/token that this caller passed the passcode check.
      const joinTicket = tickets.sign(group.id, parseAgoraUid(uid));
      return reply({ ok: true, group: serialized, joinTicket });
    });

    socket.on("presence:leave", (_payload: Payload, respond: unknown) => {
      leaveGroup(socket, true);
      if (typeof respond === "function") respond({ ok: true });
    });

    // Live mute state. Broadcast over the socket rather than relying on Agora
    // so it works even for people whose voice never connected (bad mic,
    // denied permission), and so others can see at a glance who is muted.
    socket.on("presence:mic", (payload: Payload) => {
      const membership = activeMembership(socket);
      if ("error" in membership || !membership.participant) return;
      const { group, participant } = membership;

      const muted = !!payload?.muted;
      if (participant.micMuted === muted) return;

      participant.micMuted = muted;
      io.to(group.id).emit("presence:update", serializeGroup(group));
      broadcastGroups(ctx);
    });

    socket.on("chat:history", async (payload: Payload, respond: unknown) => {
      const reply = asReply(respond);
      const groupId = String(payload?.groupId || "");
      if (sockets.get(socket.id)?.groupId !== groupId) return reply({ ok: false, error: "Join this room first." });

      if (store) {
        // Full history, no cap. Returns the previous buffer on error so a
        // database blip degrades gracefully instead of wiping the room.
        const messages = await loadChatForGroup(ctx, groupId);
        console.log(`chat:history loaded ${messages.length} messages for group ${groupId}`);
        return reply({ ok: true, messages });
      }

      const messages = chatMessages.get(groupId) || [];
      console.log(`chat:history fallback to memory for group ${groupId}, ${messages.length} messages`);
      return reply({ ok: true, messages });
    });

    socket.on("chat:send", (payload: Payload, respond: unknown) => {
      const reply = asReply(respond);
      if (!sockets.get(socket.id)) return reply({ ok: false, error: "Join a room first." });

      const text = String(payload?.text || "").trim().slice(0, 500);
      if (!text) return reply({ ok: false, error: "Empty message." });

      const membership = activeMembership(socket);
      if ("error" in membership) return reply({ ok: false, error: membership.error });
      const { group, participant } = membership;
      if (!participant) return reply({ ok: false, error: "Not in this room." });

      appendChatMessage(ctx, group.id, {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        displayName: participant.displayName,
        admin: !!participant.admin,
        text,
        timestamp: new Date().toISOString()
      });
      return reply({ ok: true });
    });

    socket.on("chat:typing", (payload: Payload) => {
      const membership = activeMembership(socket);
      if ("error" in membership || !membership.participant) return;
      socket.to(membership.group.id).emit("chat:typing", {
        displayName: membership.participant.displayName,
        typing: !!payload?.typing
      });
    });

    socket.on("chat:clear", async (payload: Payload, respond: unknown) => {
      const reply = asReply(respond);
      if (!auth.verifySession(String(payload?.token || ""))) {
        return reply({ ok: false, error: "Admin access required." });
      }

      const membership = activeMembership(socket);
      if ("error" in membership) return reply({ ok: false, error: membership.error });
      const { group } = membership;

      chatMessages.delete(group.id);
      await store?.deleteChat(group.id, "Chat clear from Supabase failed:");

      io.to(group.id).emit("chat:cleared");
      return reply({ ok: true });
    });

    socket.on("presence:rename", (payload: Payload, respond: unknown) => {
      const reply = asReply(respond);
      const membership = activeMembership(socket);
      if ("error" in membership) return reply({ ok: false, error: membership.error });
      const { group, participant } = membership;
      if (!participant) return reply({ ok: false, error: "Not in this room." });

      const newName = String(payload?.displayName || "").trim().slice(0, 32);
      if (!newName) return reply({ ok: false, error: "Name cannot be empty." });

      participant.displayName = newName;
      if (typeof payload?.avatar === "string") participant.avatar = payload.avatar.slice(0, 32);

      io.to(group.id).emit("presence:update", serializeGroup(group));
      broadcastGroups(ctx);
      return reply({ ok: true });
    });

    socket.on("disconnect", (reason) => {
      for (const group of groups.values()) {
        for (const knock of Array.from(group.knocks?.values() ?? [])) {
          if (knock.socketId === socket.id) endKnock(group, knock.id, "cancelled");
        }
      }
      // The page closes its socket itself when you navigate away inside the
      // app; a reload, closed tab or lost network shows up as a dropped transport.
      leaveGroup(socket, reason === "client namespace disconnect");
    });

    socket.on("kick:user", (payload: Payload, respond: unknown) => {
      const reply = asReply(respond);
      const session = auth.verifySession(String(payload?.adminToken || ""));
      if (!session) return reply({ ok: false, error: "Admin access required." });

      const membership = activeMembership(socket);
      if ("error" in membership) return reply({ ok: false, error: membership.error });
      const { group } = membership;

      const targetSocketId = String(payload?.socketId || "");
      if (!targetSocketId) return reply({ ok: false, error: "Target socket ID required." });

      const target = group.participants.get(targetSocketId);
      if (!target) return reply({ ok: false, error: "User not found in this room." });
      if (target.admin) return reply({ ok: false, error: "Cannot kick another admin." });

      const targetSocket = io.sockets.sockets.get(targetSocketId);
      targetSocket?.emit("kicked", { groupId: group.id, by: session.sub });

      group.participants.delete(targetSocketId);
      targetSocket?.leave(group.id);
      sockets.delete(targetSocketId);

      io.to(group.id).emit("presence:update", serializeGroup(group));
      broadcastGroups(ctx);

      appendChatMessage(ctx, group.id, systemMessage(`${target.displayName} was kicked by admin`, "leave"));
      if (group.participants.size === 0) endAllKnocks(group);
      scheduleSessionEnd(group);
      return reply({ ok: true });
    });
  });
}
