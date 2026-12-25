import crypto from "node:crypto";
import type { GroupRecord } from "./store.ts";
import type { ChatMessage, Group, Participant } from "./types.ts";

/** All live, in-memory room state. */
export interface RoomState {
  groups: Map<string, Group>;
  /** socket id -> the room that socket is in. */
  sockets: Map<string, { groupId: string }>;
  /** group id -> chat buffer (chronological). */
  chatMessages: Map<string, ChatMessage[]>;
}

export function createRoomState(): RoomState {
  return { groups: new Map(), sockets: new Map(), chatMessages: new Map() };
}

/** Numeric ids when persisted to Supabase, prefixed random ids otherwise. */
export function createId(prefix: string, numeric: boolean): string {
  if (numeric) {
    return `${Date.now().toString().slice(-12)}${Math.floor(Math.random() * 1000)
      .toString()
      .padStart(3, "0")}`;
  }
  return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
}

export function normalizeGroupName(name: unknown): string {
  return String(name || "").trim().replace(/\s+/g, " ").slice(0, 50);
}

export function createChannelName(name: unknown): string {
  const slug = normalizeGroupName(name)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36);

  return `myspeak-${slug || "room"}-${Date.now().toString(36)}`.slice(0, 63);
}

/**
 * Stable identity for one browser (shared across its tabs). Used to keep a
 * single active presence per person inside a room. Optional: older clients
 * that don't send one still work, they just fall back to per-socket presence.
 */
export function normalizeClientId(clientId: unknown): string {
  const raw = String(clientId || "").trim();
  if (!raw) return "";
  return raw.slice(0, 8);
}

export function clampMaxUsers(value: unknown, fallback: number): number {
  return Math.min(Math.max(Number(value) || fallback, 2), 200);
}

/** `passcodeHash` must already be hashed (see preparePasscode) or "". */
export function createGroup(
  state: RoomState,
  { name, maxUsers, passcodeHash, numericIds }: { name: string; maxUsers: unknown; passcodeHash: string; numericIds: boolean }
): Group {
  const id = createId("grp", numericIds);
  const maxOrder = Array.from(state.groups.values()).reduce((max, g) => Math.max(max, g.order || 0), 0);
  const group: Group = {
    id,
    name: normalizeGroupName(name),
    channelName: createChannelName(name),
    maxUsers: clampMaxUsers(maxUsers, 30),
    passcode: passcodeHash || "",
    createdAt: new Date().toISOString(),
    order: maxOrder + 1,
    participants: new Map(),
    session: null,
    sessionEpoch: 0
  };

  state.groups.set(id, group);
  return group;
}

export function replaceGroups(state: RoomState, records: GroupRecord[]): void {
  state.groups.clear();
  for (const record of records) {
    state.groups.set(record.id, { ...record, participants: new Map(), session: null, sessionEpoch: 0 });
  }
}

export function serializeParticipant(participant: Participant) {
  // Sent to every client, so it must never leak the private clientId that is
  // used to enforce one presence per person (leaking it would let someone
  // impersonate another participant and evict them).
  return {
    socketId: participant.socketId,
    uid: participant.uid,
    displayName: participant.displayName,
    avatar: participant.avatar,
    admin: !!participant.admin,
    micMuted: !!participant.micMuted,
    joinedAt: participant.joinedAt
  };
}

export function serializeGroup(group: Group) {
  const participants = Array.from(group.participants.values())
    .sort((a, b) => a.joinedAt.localeCompare(b.joinedAt))
    .map(serializeParticipant);

  return {
    id: group.id,
    name: group.name,
    channelName: group.channelName,
    maxUsers: group.maxUsers,
    hasPasscode: Boolean(group.passcode),
    // Only whether a session is live, never the code or anything derived from it.
    hasActiveCode: Boolean(group.session),
    createdAt: group.createdAt,
    order: group.order ?? 0,
    count: participants.length,
    isFull: participants.length >= group.maxUsers,
    participants
  };
}

export function serializeGroups(state: RoomState) {
  return Array.from(state.groups.values())
    .map(serializeGroup)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.createdAt.localeCompare(b.createdAt));
}

export function systemMessage(text: string, type: "join" | "leave"): ChatMessage {
  return {
    id: `${Date.now()}-sys`,
    displayName: "",
    text,
    timestamp: new Date().toISOString(),
    system: true,
    type
  };
}
