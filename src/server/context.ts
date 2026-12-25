import type { Server } from "socket.io";
import type { AdminAuth } from "./auth.ts";
import type { ServerConfig } from "./config.ts";
import { serializeGroups } from "./groups.ts";
import type { RoomState } from "./groups.ts";
import type { JoinTickets } from "./joinTicket.ts";
import type { RateLimiter } from "./rateLimit.ts";
import type { RoomInvites } from "./roomAccess.ts";
import type { Store } from "./store.ts";
import type { ChatMessage } from "./types.ts";

export interface Limiters {
  agoraToken: RateLimiter;
  adminLogin: RateLimiter;
  /** Counts wrong passcodes only, per client IP across all rooms. */
  passcode: RateLimiter;
  /** Code generation for private rooms, per client IP. */
  roomCode: RateLimiter;
  /** Invite link creation, per socket. */
  invite: RateLimiter;
  /** Knock-to-join requests, per client IP and room. */
  knock: RateLimiter;
}

/** Everything the HTTP routes and socket handlers share. */
export interface AppContext {
  config: ServerConfig;
  store: Store | null;
  state: RoomState;
  io: Server;
  auth: AdminAuth;
  tickets: JoinTickets;
  invites: RoomInvites;
  /** How long an empty private room keeps its code and invites. */
  sessionGraceMs: number;
  /** Pending "room is empty, end its session" timers, by group id. */
  sessionTimers: Map<string, ReturnType<typeof setTimeout>>;
  /** How long a knock waits for an answer. */
  knockTtlMs: number;
  limiters: Limiters;
}

export function broadcastGroups(ctx: AppContext): void {
  ctx.io.emit("groups:update", serializeGroups(ctx.state));
}

/** Adds a message to a room's buffer, persists it, and sends it to the room. */
export function appendChatMessage(ctx: AppContext, groupId: string, message: ChatMessage): void {
  const { chatMessages } = ctx.state;
  if (!chatMessages.has(groupId)) chatMessages.set(groupId, []);
  chatMessages.get(groupId)!.push(message);
  void ctx.store?.persistChatMessage(groupId, message);
  ctx.io.to(groupId).emit("chat:message", message);
}

/**
 * Loads one room's chat into the in-memory buffer. Called lazily per room on
 * the first chat:history request for it, rather than preloading every room at
 * boot. With unlimited history, preloading everything would hold the entire
 * database in RAM forever; this keeps only the rooms people actually use.
 */
export async function loadChatForGroup(ctx: AppContext, groupId: string): Promise<ChatMessage[]> {
  const { chatMessages } = ctx.state;
  if (!ctx.store) return [];
  if (!chatMessages.has(groupId)) chatMessages.set(groupId, []);

  const loaded = await ctx.store.loadChat(groupId);
  // On error keep the previous buffer, so a database blip degrades gracefully.
  if (!loaded) return chatMessages.get(groupId) || [];

  chatMessages.set(groupId, loaded.messages);
  if (loaded.truncated) {
    console.warn(`chat:history for group ${groupId} returned partial data after a paging error.`);
  }
  return loaded.messages;
}
