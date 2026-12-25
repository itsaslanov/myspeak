import { useMemo, useState } from "react";
import { ChevronDown, History, LogIn, LogOut, MessageSquare } from "lucide-react";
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

/** Runs of this many join/leave notices or more fold into one row. */
const COLLAPSE_AT = 3;

type TimelineItem =
  | { kind: "day"; key: string; label: string }
  | { kind: "message"; key: string; msg: ChatMessage; index: number }
  | { kind: "events"; key: string; events: ChatMessage[]; earlier: boolean };

function dayKey(timestamp: string): string {
  return new Date(timestamp).toDateString();
}

/** "Today", "Yesterday", "Mon, Dec 21", or with the year when it is not this year. */
function dayLabel(timestamp: string): string {
  const date = new Date(timestamp);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return "Today";
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return date.toLocaleDateString([], {
    weekday: "short",
    month: "short",
    day: "numeric",
    ...(date.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }),
  });
}

function timeLabel(timestamp: string): string {
  return new Date(timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/**
 * Turns the flat message list into what the panel shows: a divider at the
 * start of each day, chat messages as they are, and runs of join/leave
 * notices folded into one expandable row so they never bury the conversation.
 */
function buildTimeline(messages: ChatMessage[]): TimelineItem[] {
  const items: TimelineItem[] = [];
  let currentDay = "";

  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];
    const day = dayKey(msg.timestamp);
    if (day !== currentDay) {
      currentDay = day;
      items.push({ kind: "day", key: `day-${day}-${i}`, label: dayLabel(msg.timestamp) });
    }

    if (!msg.system) {
      items.push({ kind: "message", key: `${msg.id}-${i}`, msg, index: i });
      continue;
    }

    // Gather consecutive system notices from the same day.
    let end = i;
    while (end + 1 < messages.length && messages[end + 1].system && dayKey(messages[end + 1].timestamp) === day) {
      end += 1;
    }
    const run = messages.slice(i, end + 1);
    if (run.length >= COLLAPSE_AT) {
      items.push({ kind: "events", key: `events-${msg.id}-${i}`, events: run, earlier: end < messages.length - 1 });
    } else {
      run.forEach((event, offset) =>
        items.push({ kind: "message", key: `${event.id}-${i + offset}`, msg: event, index: i + offset })
      );
    }
    i = end;
  }

  return items;
}

function SystemNotice({ msg }: { msg: ChatMessage }) {
  return (
    <div className="my-2.5 flex justify-center md:my-3">
      <span className="rounded-full bg-white/[0.04] px-3 py-1 text-[11px] font-medium text-zinc-500 ring-1 ring-inset ring-white/[0.04] md:text-[10px]">
        {msg.text}
      </span>
    </div>
  );
}

function DayDivider({ label }: { label: string }) {
  return (
    <div className="my-4 flex items-center gap-3" role="separator" aria-label={label}>
      <span className="h-px flex-1 bg-white/[0.06]" />
      <span className="text-[11px] font-medium text-zinc-500">{label}</span>
      <span className="h-px flex-1 bg-white/[0.06]" />
    </div>
  );
}

function EventGroup({ events, earlier, open, onToggle }: { events: ChatMessage[]; earlier: boolean; open: boolean; onToggle: () => void }) {
  const label = `${events.length} ${earlier ? "earlier " : ""}join and leave events`;
  return (
    <div className="my-2.5">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center gap-2.5 rounded-xl bg-white/[0.03] px-3.5 py-2.5 text-left text-[13px] text-zinc-400 ring-1 ring-inset ring-white/[0.06] transition hover:bg-white/[0.05] hover:text-zinc-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 md:text-[12px]"
      >
        <History size={15} className="shrink-0 text-zinc-500" />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <ChevronDown size={15} className={`shrink-0 text-zinc-500 transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <ul className="mt-1.5 space-y-0.5 px-1">
          {events.map((event, i) => {
            const Icon = event.type === "leave" ? LogOut : LogIn;
            return (
              <li key={`${event.id}-${i}`} className="flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[12px] text-zinc-500">
                <Icon size={13} className={event.type === "leave" ? "text-zinc-600" : "text-emerald-500/70"} />
                <span className="min-w-0 flex-1 truncate">{event.text}</span>
                <span className="shrink-0 tabular-nums text-zinc-600">{timeLabel(event.timestamp)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Day dividers, folded join/leave runs and message bubbles grouped per sender. */
export default function ChatMessageList({ messages, participants, displayName }: ChatMessageListProps) {
  const timeline = useMemo(() => buildTimeline(messages), [messages]);
  const [openGroups, setOpenGroups] = useState<Set<string>>(() => new Set());

  function toggleGroup(key: string) {
    setOpenGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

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
      {timeline.map((item) => {
        if (item.kind === "day") return <DayDivider key={item.key} label={item.label} />;
        if (item.kind === "events") {
          return (
            <EventGroup
              key={item.key}
              events={item.events}
              earlier={item.earlier}
              open={openGroups.has(item.key)}
              onToggle={() => toggleGroup(item.key)}
            />
          );
        }
        const { msg, index: i } = item;
        if (msg.system) return <SystemNotice key={item.key} msg={msg} />;
        const isSelf = msg.displayName === displayName;
        const sender = participants.find((p) => p.displayName === msg.displayName);
        const isSenderAdmin = sender?.admin;
        const senderMe = identityFor(msg.displayName);
        const prev = messages[i - 1];
        const next = messages[i + 1];
        const sameDay = (other?: ChatMessage) => !!other && dayKey(other.timestamp) === dayKey(msg.timestamp);
        const newGroup = !prev || prev.system || prev.displayName !== msg.displayName || !sameDay(prev);
        const endGroup = !next || next.system || next.displayName !== msg.displayName || !sameDay(next);

        return (
          <div
            key={item.key}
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
                  {timeLabel(msg.timestamp)}
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
