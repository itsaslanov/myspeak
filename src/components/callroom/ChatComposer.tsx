import type React from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowUp, Clipboard } from "lucide-react";
import type { Socket } from "socket.io-client";

interface ChatComposerProps {
  socket: Socket | null;
  showChat: boolean;
  /** Shared with CallRoom so Escape can tell whether the composer has text. */
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  onError: (message: string) => void;
}

/** Auto-growing message field with typing indicator, paste chip and send. */
export default function ChatComposer({ socket, showChat, inputRef, onError }: ChatComposerProps) {
  const [chatInput, setChatInput] = useState("");
  const [inputFocused, setInputFocused] = useState(false);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(
    () => () => {
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    },
    []
  );

  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    // A hidden element reports scrollHeight 0 — the chat panel is display:none
    // while closed on desktop. Bail out instead of collapsing the field to a
    // zero-height box that then can't be clicked or typed into.
    const contentH = el.scrollHeight;
    if (contentH === 0) return;
    // Grow with content, but never past max-h — past that the textarea scrolls
    // internally instead of the composer eating the whole screen.
    const maxH = parseFloat(window.getComputedStyle(el).maxHeight) || Infinity;
    el.style.height = `${Math.min(contentH, maxH)}px`;
    el.style.overflowY = contentH > maxH ? "auto" : "hidden";
  }, [chatInput, showChat]);

  function sendMessage(e: React.FormEvent) {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text || !socket) return;
    socket.emit("chat:send", { text }, (reply: { ok?: boolean; error?: string }) => {
      if (!reply?.ok) onError(reply?.error || "Failed to send.");
    });
    socket.emit("chat:typing", { typing: false });
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    setChatInput("");
    inputRef.current?.focus();
  }

  async function handlePaste() {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setChatInput((prev) => prev + text);
      }
    } catch {}
  }

  return (
    <form onSubmit={sendMessage} className="relative shrink-0 px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-2 md:px-4 md:pb-4 md:pt-3">
      <div className="relative mx-auto w-full max-w-3xl">
        {inputFocused && (
          <button
            type="button"
            onMouseDown={(e) => { e.preventDefault(); handlePaste(); }}
            className="absolute bottom-full left-0 mb-2 flex items-center gap-2 rounded-full bg-white/[0.07] px-3.5 py-2 text-[11px] font-medium text-zinc-400 ring-1 ring-inset ring-white/[0.07] backdrop-blur transition active:scale-95 md:text-[10px]"
          >
            <Clipboard size={12} />
            Paste
          </button>
        )}
        <div className="flex items-end gap-2 rounded-[26px] bg-white/[0.07] py-1.5 pl-4 pr-1.5 ring-1 ring-inset ring-white/[0.08] backdrop-blur-xl shadow-[0_8px_24px_-14px_rgba(0,0,0,0.9)] transition-colors focus-within:bg-white/[0.09] md:pl-3.5">
          <textarea
            ref={inputRef}
            value={chatInput}
            rows={1}
            onFocus={() => setInputFocused(true)}
            onBlur={() => setInputFocused(false)}
            onChange={(e) => {
              setChatInput(e.target.value);
              if (socket && e.target.value) {
                socket.emit("chat:typing", { typing: true });
                if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
                typingTimerRef.current = setTimeout(() => { socket.emit("chat:typing", { typing: false }); }, 2000);
              } else if (socket) { socket.emit("chat:typing", { typing: false }); }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                sendMessage(e);
                return;
              }
              if (e.key === "Escape" && chatInput) {
                e.preventDefault();
                e.stopPropagation();
                setChatInput("");
                socket?.emit("chat:typing", { typing: false });
                if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
              }
            }}
            placeholder="Message"
            maxLength={500}
            className="max-h-28 min-w-0 flex-1 resize-none overflow-y-auto bg-transparent py-[7px] text-[16px] leading-[22px] text-white outline-none placeholder:text-zinc-500 md:max-h-24 md:py-[5px] md:text-[15px]"
          />
          {chatInput.length >= 400 && (
            <span
              className={`pointer-events-none absolute -top-5 right-4 text-[11px] font-medium tabular-nums ${
                chatInput.length >= 500 ? "text-red-400" : "text-amber-400/80"
              }`}
            >
              {chatInput.length}/500
            </span>
          )}
          <button
            type="submit"
            disabled={!chatInput.trim()}
            aria-label="Send message"
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-all duration-200 active:scale-90 md:h-8 md:w-8 ${
              chatInput.trim() ? "bg-[#0A84FF] text-white shadow-[0_2px_10px_-2px_rgba(10,132,255,0.6)]" : "scale-95 bg-white/[0.06] text-zinc-600"
            }`}
          >
            <ArrowUp size={18} strokeWidth={2.5} />
          </button>
        </div>
      </div>
    </form>
  );
}
