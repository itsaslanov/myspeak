import { MessageSquare } from "lucide-react";
import type { ChatMessage, Participant } from "../../types";
import AdminBadge from "../AdminBadge";
import Avatar from "../Avatar";
import { identityFor } from "./identity";
import MessageText from "./MessageText";

interface ChatMessageListProps {
  messages: ChatMessage[];
  participants: Participant[];
  displayName: string;
}

/** Message bubbles grouped into runs per sender, or the empty state. */
export default function ChatMessageList({ messages, participants, displayName }: ChatMessageListProps) {
  if (messages.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center py-16">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-white/[0.05] ring-1 ring-inset ring-white/[0.06]">
          <MessageSquare size={18} className="text-zinc-500" />
        </div>
        <p className="mt-4 text-[14px] font-semibold text-zinc-300">No messages yet</p>
        <p className="mt-1 text-[12px] text-zinc-600">Say something to get things going</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      {messages.map((msg, i) => {
        if (msg.system) {
          return (
            <div key={msg.id} className="my-2.5 flex justify-center md:my-3">
              <span className="rounded-full bg-white/[0.04] px-3 py-1 text-[11px] font-medium text-zinc-500 ring-1 ring-inset ring-white/[0.04] md:text-[10px]">
                {msg.text}
              </span>
            </div>
          );
        }
        const isSelf = msg.displayName === displayName;
        const sender = participants.find((p) => p.displayName === msg.displayName);
        const isSenderAdmin = sender?.admin;
        const senderMe = identityFor(msg.displayName);
        const prev = messages[i - 1];
        const next = messages[i + 1];
        const newGroup = !prev || prev.system || prev.displayName !== msg.displayName;
        const endGroup = !next || next.system || next.displayName !== msg.displayName;

        return (
          <div
            key={msg.id}
            className={`msg-in flex items-end gap-2 ${isSelf ? "flex-row-reverse" : ""} ${
              newGroup ? "mt-4" : "mt-1"
            }`}
          >
            {/* Avatar on the last message of a run */}
            <div className="w-7 shrink-0 self-end">
              {!isSelf && endGroup && (
                <div
                  className="flex h-7 w-7 items-center justify-center overflow-hidden rounded-full text-[10px] font-bold shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] ring-1 ring-inset ring-white/10"
                  style={{
                    background: isSenderAdmin
                      ? "linear-gradient(145deg, #4a4539, #544e41)"
                      : senderMe.solid,
                  }}
                >
                  <Avatar value={sender?.avatar || msg.displayName.charAt(0).toUpperCase()} />
                </div>
              )}
            </div>

            <div
              className={`flex min-w-0 max-w-[84%] flex-col md:max-w-[76%] ${
                isSelf ? "items-end" : "items-start"
              }`}
            >
              {!isSelf && newGroup && (
                <div className="mb-1.5 flex items-center gap-1.5 pl-1 md:mb-1">
                  <span className="text-[13px] font-semibold text-zinc-300 md:text-[12px]">
                    {msg.displayName}
                  </span>
                  {isSenderAdmin && <AdminBadge size={13} />}
                </div>
              )}
              <div
                className={`rounded-[20px] px-4 py-2.5 text-[16px] leading-[22px] break-words md:px-3.5 md:py-2 md:text-[15px] md:leading-[21px] ${
                  isSelf
                    ? "bg-[#0A84FF] text-white shadow-[0_2px_10px_rgba(10,132,255,0.22)]"
                    : "bg-white/[0.07] text-zinc-200 ring-1 ring-inset ring-white/[0.06]"
                } ${newGroup ? (isSelf ? "rounded-br-[9px]" : "rounded-bl-[9px]") : ""} ${
                  !endGroup ? (isSelf ? "rounded-br-[9px]" : "rounded-bl-[9px]") : ""
                }`}
              >
                <MessageText text={msg.text} onBlue={isSelf} />
              </div>
              {endGroup && (
                <span className="mt-1.5 px-1 text-[11px] tabular-nums text-zinc-600 md:mt-1 md:text-[10px]">
                  {new Date(msg.timestamp).toLocaleTimeString([], {
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
