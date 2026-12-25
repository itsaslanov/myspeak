import type { RequestOptions, RoomAccessRecord } from "../types";

const API_BASE = import.meta.env.VITE_API_BASE || "";
export const SOCKET_URL: string | undefined = import.meta.env.VITE_SOCKET_URL || undefined;

export async function request<T = Record<string, unknown>>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {
    ...(options.body ? { "Content-Type": "application/json" } : {}),
    ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    ...options.headers
  };

  const response = await fetch(`${API_BASE}${path}`, {
    method: options.method || "GET",
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || `Request failed with status ${response.status}`);
  }

  return data as T;
}

export function getAdminToken(): string {
  return localStorage.getItem("myspeak:admin-token") || "";
}

export function setAdminToken(token: string): void {
  if (token) {
    localStorage.setItem("myspeak:admin-token", token);
  } else {
    localStorage.removeItem("myspeak:admin-token");
  }
}

/**
 * Stable per-browser identity, shared by every tab/window of the same
 * browser via localStorage. The server uses it to keep a single active
 * presence per person in a room, so opening the same room link in a second
 * tab takes over the session instead of registering a second user.
 */
const CLIENT_ID_KEY = "myspeak:client-id";

export function getClientId(): string {
  try {
    let id = localStorage.getItem(CLIENT_ID_KEY);
    if (!id) {
      id =
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(CLIENT_ID_KEY, id);
    }
    return id;
  } catch {
    return "";
  }
}

const ROOM_ACCESS_TTL = 5 * 60 * 1000;

export function grantRoomAccess(groupId: string, passcode = ""): void {
  const record: RoomAccessRecord = { groupId, passcode, grantedAt: Date.now() };
  localStorage.setItem(`myspeak:room-access:${groupId}`, JSON.stringify(record));
}

export function hasRoomAccess(groupId: string): boolean {
  try {
    const raw = localStorage.getItem(`myspeak:room-access:${groupId}`);
    if (!raw) return false;
    const record: RoomAccessRecord = JSON.parse(raw);
    if (record.groupId !== groupId) return false;
    if (Date.now() - record.grantedAt > ROOM_ACCESS_TTL) {
      revokeRoomAccess(groupId);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function getRoomPasscode(groupId: string): string {
  try {
    const raw = localStorage.getItem(`myspeak:room-access:${groupId}`);
    if (!raw) return "";
    const record: RoomAccessRecord = JSON.parse(raw);
    return record.passcode || "";
  } catch {
    return "";
  }
}

export function revokeRoomAccess(groupId: string): void {
  localStorage.removeItem(`myspeak:room-access:${groupId}`);
}

/*
 * Invite links look like /room/<id>#invite=<token>. The token lives in the
 * URL fragment, which browsers never send to servers, proxies or as a
 * Referer. Pages read it once, strip it from the address bar, and keep it in
 * sessionStorage (this tab only, gone when the tab closes) so a reload works.
 */
const PENDING_ROOM_KEY = "myspeak:pending-room";
const roomInviteKey = (roomId: string) => `myspeak:invite:${roomId}`;

/** Takes `#invite=<token>` off the current URL, if present. */
export function readInviteFromUrl(): string {
  const match = window.location.hash.match(/(?:^#|&)invite=([A-Za-z0-9_\-.]{1,512})/);
  if (!match) return "";
  window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
  return match[1];
}

export function saveRoomInvite(roomId: string, token: string): void {
  try { sessionStorage.setItem(roomInviteKey(roomId), token); } catch {}
}

export function getRoomInvite(roomId: string): string {
  try { return sessionStorage.getItem(roomInviteKey(roomId)) || ""; } catch { return ""; }
}

export function clearRoomInvite(roomId: string): void {
  try { sessionStorage.removeItem(roomInviteKey(roomId)); } catch {}
}

/** Remembers the room (and invite, if any) while a first-time visitor picks a name. */
export function savePendingRoom(roomId: string, token: string): void {
  try { sessionStorage.setItem(PENDING_ROOM_KEY, JSON.stringify({ roomId, token })); } catch {}
}

export function takePendingRoom(): { roomId: string; token: string } | null {
  try {
    const raw = sessionStorage.getItem(PENDING_ROOM_KEY);
    sessionStorage.removeItem(PENDING_ROOM_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { roomId?: unknown; token?: unknown };
    return typeof parsed.roomId === "string" && typeof parsed.token === "string"
      ? { roomId: parsed.roomId, token: parsed.token }
      : null;
  } catch {
    return null;
  }
}
