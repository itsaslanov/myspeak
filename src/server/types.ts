import type { Admission, Knock, PendingCode, RoomSession } from "./roomAccess.ts";

export interface Participant {
  socketId: string;
  uid: number;
  displayName: string;
  avatar: string;
  /** Private per-browser id; never sent to other clients. */
  clientId: string;
  micMuted: boolean;
  admin: boolean;
  joinedAt: string;
}

export interface Group {
  id: string;
  name: string;
  channelName: string;
  maxUsers: number;
  /** "" (no passcode), an scrypt hash, or a legacy plain-text value. */
  passcode: string;
  createdAt: string;
  order: number;
  participants: Map<string, Participant>;
  /** Live access session of a private room (generated code, invite epoch). In memory only. */
  session?: RoomSession | null;
  /** Generated codes nobody has used yet, by hash. They never block the room. */
  pendingCodes?: Map<string, PendingCode>;
  /** Last epoch handed out, so a new session never reuses an old one. */
  sessionEpoch?: number;
  /** Pending knock-to-join requests, by knock id. In memory only. */
  knocks?: Map<string, Knock>;
  /** Unused admission passes from approved knocks, by pass. */
  admissions?: Map<string, Admission>;
  /** IPs that were just denied, with when they may knock again. */
  knockCooldowns?: Map<string, number>;
}

export interface ChatMessage {
  id: string;
  displayName: string;
  text: string;
  timestamp: string;
  system?: boolean;
  type?: string;
  admin?: boolean;
}

export type Reply = (response: Record<string, unknown>) => void;
