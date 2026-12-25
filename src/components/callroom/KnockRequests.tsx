import { useEffect, useRef, useState } from "react";
import { BellRing, Check, X } from "lucide-react";
import type { Socket } from "socket.io-client";
import Avatar from "../Avatar";

interface KnockNotice {
  knockId: string;
  displayName: string;
  avatar: string;
}

interface KnockRequestsProps {
  socket: Socket | null;
  /** Plays your own chosen notification sound. */
  onChime: () => void;
}

/**
 * "Alex wants to join": shown to everyone inside a private room. The first
 * person to answer decides; the notice then disappears for everyone, because
 * the server broadcasts knock:removed.
 */
export default function KnockRequests({ socket, onChime }: KnockRequestsProps) {
  const [knocks, setKnocks] = useState<KnockNotice[]>([]);
  const [answering, setAnswering] = useState<string | null>(null);
  const chimeRef = useRef(onChime);
  useEffect(() => {
    chimeRef.current = onChime;
  }, [onChime]);

  useEffect(() => {
    if (!socket) return;

    function add(knock: KnockNotice) {
      setKnocks((prev) => (prev.some((k) => k.knockId === knock.knockId) ? prev : [...prev, knock]));
    }
    function onIncoming(knock: KnockNotice) {
      add(knock);
      chimeRef.current();
    }
    function onList(list: KnockNotice[]) {
      (list || []).forEach(add);
    }
    function onRemoved({ knockId }: { knockId: string }) {
      setKnocks((prev) => prev.filter((k) => k.knockId !== knockId));
    }

    socket.on("knock:incoming", onIncoming);
    socket.on("knock:list", onList);
    socket.on("knock:removed", onRemoved);
    return () => {
      socket.off("knock:incoming", onIncoming);
      socket.off("knock:list", onList);
      socket.off("knock:removed", onRemoved);
    };
  }, [socket]);

  function answer(knockId: string, admit: boolean) {
    if (!socket) return;
    setAnswering(knockId);
    socket.emit("knock:respond", { knockId, admit }, () => {
      setAnswering(null);
      // Whatever the outcome (or if someone else answered first), it is settled.
      setKnocks((prev) => prev.filter((k) => k.knockId !== knockId));
    });
  }

  if (knocks.length === 0) return null;

  return (
    <div
      className="fixed inset-x-3 top-[max(4.75rem,calc(env(safe-area-inset-top)+4rem))] z-40 flex flex-col gap-2 sm:inset-x-auto sm:right-5 sm:w-[22rem]"
      aria-live="assertive"
    >
      {knocks.map((knock) => (
        <div
          key={knock.knockId}
          role="alertdialog"
          aria-label={`${knock.displayName} wants to join`}
          className="animate-scale-in rounded-2xl bg-[#141418]/95 p-3.5 shadow-[0_18px_40px_-16px_rgba(0,0,0,0.95)] ring-1 ring-inset ring-white/[0.08] backdrop-blur-xl"
        >
          <div className="flex items-center gap-3">
            <span className="relative shrink-0">
              <span className="block h-10 w-10 overflow-hidden rounded-full bg-zinc-800 text-sm font-semibold text-zinc-300">
                <span className="flex h-full w-full items-center justify-center">
                  <Avatar value={knock.avatar || knock.displayName.charAt(0).toUpperCase()} />
                </span>
              </span>
              <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-accent text-white ring-2 ring-[#141418]">
                <BellRing size={10} />
              </span>
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-zinc-100">{knock.displayName}</p>
              <p className="text-xs text-zinc-500">wants to join this room</p>
            </div>
          </div>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => answer(knock.knockId, false)}
              disabled={answering === knock.knockId}
              className="btn-secondary flex h-9 flex-1 items-center justify-center gap-1.5 text-xs"
            >
              <X size={14} />
              Deny
            </button>
            <button
              type="button"
              onClick={() => answer(knock.knockId, true)}
              disabled={answering === knock.knockId}
              className="btn-primary flex h-9 flex-1 items-center justify-center gap-1.5 text-xs"
            >
              <Check size={14} />
              Admit
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
