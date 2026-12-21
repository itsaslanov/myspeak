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
