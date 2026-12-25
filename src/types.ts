export interface Participant {
  socketId: string;
  uid: number;
  displayName: string;
  avatar: string;
  admin: boolean;
  micMuted?: boolean;
  joinedAt: string;
}

export interface Group {
  id: string;
  name: string;
  channelName: string;
  maxUsers: number;
  hasPasscode: boolean;
  /** A private room's code or invites are live (someone generated one or is inside). */
  hasActiveCode?: boolean;
  createdAt: string;
  order: number;
  count: number;
  isFull: boolean;
  participants: Participant[];
}

export interface Config {
  agoraAppId: string;
  tokenEnabled: boolean;
}

export interface ChatMessage {
  id: string;
  displayName: string;
  text: string;
  timestamp: string;
  system?: boolean;
  type?: "join" | "leave";
  admin?: boolean;
}

export interface AgoraTokenResponse {
  appId: string;
  channelName: string;
  uid: number;
  token: string | null;
  expiresIn: number | null;
  tokenRequired: boolean;
}

export interface PresenceJoinReply {
  ok: boolean;
  error?: string;
  /** Refused for lack of a valid passcode, invite or pass (not full, not missing). */
  accessDenied?: boolean;
  group?: Group;
  /** Short-lived proof of passing the passcode check, sent to /api/agora/token. */
  joinTicket?: string;
}

export interface RequestOptions {
  method?: string;
  body?: Record<string, unknown>;
  token?: string;
  headers?: Record<string, string>;
}

export interface RoomAccessRecord {
  groupId: string;
  passcode: string;
  grantedAt: number;
}
