import type React from "react";
import { useEffect, useRef, useState } from "react";
import { AlertCircle, MessageSquare, Trash2, X } from "lucide-react";
import type { Socket } from "socket.io-client";
import { getAdminToken } from "../../lib/api";
import { useAutoDismiss } from "../../hooks/useAutoDismiss";
import type { ChatMessage, Participant } from "../../types";
import SystemToast from "../SystemToast";
import ChatComposer from "./ChatComposer";
import ChatMessageList from "./ChatMessageList";

interface ChatPanelProps {
  socket: Socket | null;
  showChat: boolean;
  onClose: () => void;
  participants: Participant[];
  displayName: string;
  isAdmin: boolean;
  messages: ChatMessage[];
  typingUsers: string[];
  chatPinned: boolean;
  setChatPinned: (pinned: boolean) => void;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
}

/** Slide-in chat: header with clear-history, message list, typing line, composer. */
export default function ChatPanel({
  socket,
  showChat,
  onClose,
  participants,
  displayName,
  isAdmin,
  messages,
  typingUsers,
  chatPinned,
  setChatPinned,
  inputRef,
}: ChatPanelProps) {
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const prevMsgCountRef = useRef(0);
  // Chat-scoped warnings render inside the chat panel rather than over the
  // whole screen: they only make sense while the chat is open, and a toast
  // pinned to the viewport lands on the voice stage where nobody expects it.
  const chatToast = useAutoDismiss();
  // Two-tap confirm for the destructive "clear history" action.
  const [confirmClear, setConfirmClear] = useState(false);
  const confirmClearTimerRef = useRef<number | undefined>(undefined);

  useEffect(
    () => () => {
      if (confirmClearTimerRef.current) window.clearTimeout(confirmClearTimerRef.current);
    },
    []
  );

  useEffect(() => {
    if (!chatPinned) return;
    const el = chatEndRef.current;
    if (!el) return;

    // A large jump means history just loaded: snap straight to the newest
    // messages. A "smooth" scroll across thousands of rows is slow to start
    // and gets cancelled, which leaves the view stranded at the top.
    const jumped = messages.length - prevMsgCountRef.current > 5;
    prevMsgCountRef.current = messages.length;

    const scrollToEnd = () => el.scrollIntoView({ behavior: "auto", block: "end" });

    if (jumped) {
      scrollToEnd();
      // Run again after layout settles so late-growing rows don't push it out of view.
      requestAnimationFrame(scrollToEnd);
    } else {
      el.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [messages, chatPinned]);

  useEffect(() => {
    if (showChat) {
      requestAnimationFrame(() => {
        chatEndRef.current?.scrollIntoView({ behavior: "auto", block: "end" });
      });
    } else {
      // Don't leave a pending confirm armed after the panel closes.
      setConfirmClear(false);
      // Same for a warning that only makes sense while the chat is open.
      chatToast.set("");
    }
  }, [showChat]);

  function clearChat() {
    if (!socket || !isAdmin) return;
    // Ack is required: the server rejects with a reason when the admin session
    // is missing/expired, and without a callback that failure is silent.
    socket.emit("chat:clear", { token: getAdminToken() }, (reply: { ok?: boolean; error?: string }) => {
      if (!reply?.ok) chatToast.show(reply?.error || "Failed to clear chat history.");
    });
  }

  return (
    <div
      className={`fixed inset-y-0 right-0 z-40 flex w-full flex-col bg-[#070709] shadow-[-24px_0_60px_-30px_rgba(0,0,0,0.9)] transition-transform duration-300 ease-out md:static md:z-auto md:w-80 md:translate-x-0 md:border-l md:border-white/[0.07] md:shadow-none lg:w-96 ${
        showChat ? "translate-x-0" : "translate-x-full md:hidden"
      }`}
    >
      <div className="relative flex shrink-0 items-center gap-3 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] md:px-5 md:py-4">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.07] ring-1 ring-inset ring-white/[0.07] md:h-8 md:w-8">
          <MessageSquare size={16} className="text-zinc-300" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[17px] font-semibold tracking-tight text-zinc-100 md:text-[15px]">Chat</h2>
          <p className="text-[12px] text-zinc-500 md:text-[11px]">{participants.length} in the room</p>
        </div>

        {/* Visible to everyone: clearing wipes the room's history for all, so only
            admins can actually do it — others get told why not. */}
        {messages.length > 0 && (
          <button
            type="button"
            onClick={() => {
              if (!isAdmin) {
                chatToast.show("Only admins can clear chat history.");
                return;
              }
              if (confirmClear) {
                clearChat();
                setConfirmClear(false);
              } else {
                setConfirmClear(true);
                if (confirmClearTimerRef.current) window.clearTimeout(confirmClearTimerRef.current);
                confirmClearTimerRef.current = window.setTimeout(() => setConfirmClear(false), 3500);
              }
            }}
            aria-label={
              isAdmin
                ? confirmClear
                  ? "Confirm clearing chat history"
                  : "Clear chat history"
                : "Clear chat history (admins only)"
            }
            title={
              isAdmin
                ? confirmClear
                  ? "Tap again to confirm"
                  : "Clear chat history"
                : "Only admins can clear chat history"
            }
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ring-1 ring-inset transition active:scale-90 md:h-7 md:w-7 ${
              confirmClear
                ? "bg-red-500/20 text-red-300 ring-red-500/40"
                : "bg-white/[0.07] text-zinc-500 ring-white/[0.07] hover:text-zinc-300"
            }`}
          >
            {confirmClear ? <AlertCircle size={15} /> : <Trash2 size={14} />}
          </button>
        )}

        <button
          type="button"
          onClick={onClose}
          aria-label="Close chat"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.07] text-zinc-400 ring-1 ring-inset ring-white/[0.07] transition active:scale-90 md:h-7 md:w-7"
        >
          <X size={15} />
        </button>

        {/* Chat-scoped warning. Anchored to the header's bottom edge so it reads as
            belonging to the chat, and spans the panel so it is
            full-width on mobile instead of a floating centred pill. */}
        <SystemToast
          message={chatToast.message}
          className="absolute inset-x-0 top-full z-30 px-3 pt-2 md:px-4"
        />
      </div>

      <div
        onScroll={(e) => {
          const el = e.currentTarget;
          const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
          setChatPinned(distance < 80);
        }}
        className="relative min-h-0 flex-1 overscroll-contain overflow-y-auto px-4 pb-2 pt-3"
      >
        <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col justify-end">
          <ChatMessageList messages={messages} participants={participants} displayName={displayName} />
          <div ref={chatEndRef} />
        </div>
      </div>

      {typingUsers.length > 0 && (
        <div className="relative px-3 pb-2 pt-1 md:px-4 md:pb-1.5 md:pt-1">
          <div className="mx-auto flex w-full max-w-3xl items-center gap-2">
            <div className="flex items-center gap-1 rounded-full bg-white/[0.04] px-2.5 py-1.5 ring-1 ring-inset ring-white/[0.04]">
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-zinc-400" style={{ animationDelay: "0ms" }} />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-zinc-400" style={{ animationDelay: "150ms" }} />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-zinc-400" style={{ animationDelay: "300ms" }} />
            </div>
            <p className="truncate text-[12px] text-zinc-500 md:text-[11px]">
              {typingUsers.length === 1 ? `${typingUsers[0]} is typing` : `${typingUsers.join(", ")} are typing`}
            </p>
          </div>
        </div>
      )}

      <ChatComposer socket={socket} showChat={showChat} inputRef={inputRef} onError={chatToast.show} />
    </div>
  );
}
