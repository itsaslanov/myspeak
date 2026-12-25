import { useEffect, useRef, useState } from "react";
import type { Socket } from "socket.io-client";
import type { ChatMessage } from "../types";
import { useVoiceAnnounce } from "./useVoiceAnnounce";

export interface TypingPayload {
  displayName: string;
  typing: boolean;
}

/**
 * Chat state for one room: messages, typing indicators, unread count and
 * whether the panel is open. The socket listeners themselves are attached by
 * useCallSession, which owns the room's lifecycle.
 */
export function useRoomChat(socket: Socket | null, groupId: string) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [typingUsers, setTypingUsers] = useState<string[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [showChat, setShowChat] = useState(false);
  const showChatRef = useRef(showChat);
  // Only follow new messages when the user is already at the bottom, so a
  // long history is never yanked out from under someone reading older ones.
  const [chatPinned, setChatPinned] = useState(true);
  const { announce, chimeId, setChimeId, testChime } = useVoiceAnnounce();
  // Socket listeners are attached once per room, so read the chime through a
  // ref: changing the sound mid-call then applies to the very next event.
  const announceRef = useRef(announce);
  useEffect(() => {
    announceRef.current = announce;
  }, [announce]);

  useEffect(() => {
    showChatRef.current = showChat;
    if (showChat) {
      setUnreadCount(0);
      // The panel slides in after history has already mounted; re-assert the
      // bottom position once it is actually visible.
      setChatPinned(true);
    }
  }, [showChat]);

  function handleChatMessage(msg: ChatMessage) {
    if (msg?.system || msg?.displayName) {
      setMessages((prev) => [...prev, msg]);
      if (!showChatRef.current) setUnreadCount((c) => c + 1);
    }
    if (msg?.system && msg.type) {
      announceRef.current();
    }
  }

  function handleTyping({ displayName: name, typing }: TypingPayload) {
    setTypingUsers((prev) => {
      if (typing) {
        if (prev.includes(name)) return prev;
        return [...prev, name];
      }
      return prev.filter((n) => n !== name);
    });
  }

  function handleCleared() {
    setMessages([]);
    setTypingUsers([]);
  }

  function loadHistory() {
    if (!socket) return;
    const startedAt = performance.now();
    socket.emit("chat:history", { groupId }, (reply: { ok: boolean; messages?: ChatMessage[] }) => {
      const received = reply?.messages?.length ?? 0;
      console.info(
        `[chat:history] room=${groupId} received=${received} in ${Math.round(performance.now() - startedAt)}ms`
      );
      if (!reply?.ok) {
        console.warn("[chat:history] request failed:", reply);
        return;
      }
      // Land on the newest messages, never the top of a long backlog.
      setChatPinned(true);
      setMessages((prev) => {
        const byId = new Map<string, ChatMessage>();
        for (const m of (reply.messages || []) as ChatMessage[]) if (m?.id) byId.set(m.id, m);
        for (const m of prev) if (m?.id) byId.set(m.id, m);
        const merged = Array.from(byId.values()).sort(
          (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
        );
        console.info(`[chat:history] merged total=${merged.length} (had ${prev.length} before)`);
        return merged;
      });
    });
  }

  return {
    messages,
    typingUsers,
    unreadCount,
    showChat,
    setShowChat,
    chatPinned,
    setChatPinned,
    /** Join/leave sound settings, shared with the settings panel. */
    sounds: { chimeId, setChimeId, testChime },
    /** Socket event handlers and history loader, wired by useCallSession. */
    events: { handleChatMessage, handleTyping, handleCleared, loadHistory },
  };
}

export type RoomChatEvents = ReturnType<typeof useRoomChat>["events"];
