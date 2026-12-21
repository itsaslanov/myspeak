import type { Socket } from "socket.io";
import { parseAgoraUid } from "./agora.ts";
import { appendChatMessage, broadcastGroups, loadChatForGroup } from "./context.ts";
import type { AppContext } from "./context.ts";
import { normalizeClientId, serializeGroup, serializeGroups, systemMessage } from "./groups.ts";
import { checkGroupPasscode } from "./passcode.ts";
import { socketClientIp } from "./rateLimit.ts";
import type { Group, Reply } from "./types.ts";

type Payload = Record<string, any> | undefined;

function asReply(respond: unknown): Reply {
  return typeof respond === "function" ? (respond as Reply) : () => {};
}

export function registerSocketHandlers(ctx: AppContext): void {
  const { io, state, store, auth, tickets, limiters, config } = ctx;
  const { groups, sockets, chatMessages } = state;

  function leaveGroup(socket: Socket): void {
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

    socket.on("group:verify-passcode", async (payload: Payload, respond: unknown) => {
      const reply = asReply(respond);
      const group = groups.get(String(payload?.groupId || ""));
      const passcode = String(payload?.passcode || "");

      if (!group) return reply({ ok: false, error: "Group not found." });

      const failure = await verifyPasscodeFor(socket, group, passcode);
      if (failure) return reply({ ...failure });

      return reply({ ok: true, ticket: tickets.sign(group.id) });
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

      const failure = await verifyPasscodeFor(socket, group, passcode);
      if (failure) return reply({ ...failure });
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

      const serialized = serializeGroup(group);
      io.to(group.id).emit("presence:update", serialized);
      broadcastGroups(ctx);

      // A takeover by the same person isn't a real join, so don't announce it.
      if (!replaced) {
        appendChatMessage(ctx, group.id, systemMessage(`${displayName} joined the group`, "join"));
      }

      // Proof for /api/agora/token that this caller passed the passcode check.
      const joinTicket = tickets.sign(group.id, parseAgoraUid(uid));
      return reply({ ok: true, group: serialized, joinTicket });
    });

    socket.on("presence:leave", (_payload: Payload, respond: unknown) => {
      leaveGroup(socket);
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

    socket.on("disconnect", () => {
      leaveGroup(socket);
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
      return reply({ ok: true });
    });
  });
}
