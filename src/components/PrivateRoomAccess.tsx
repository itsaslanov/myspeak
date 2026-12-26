import type React from "react";
import { useEffect, useState } from "react";
import { ArrowRight, BellRing, KeyRound, Loader2 } from "lucide-react";
import type { Group } from "../types";

export interface KnockResult {
  status: "admitted" | "denied" | "timeout" | "cancelled" | "error";
  admission?: string;
  error?: string;
}

/** Matches the server's knock lifetime; only used for the countdown shown. */
const KNOCK_WAIT_SECONDS = 60;

interface PrivateRoomAccessProps {
  group: Group;
  disabled: boolean;
  /** The code this person just generated for this room, or "". */
  generatedCode: string;
  onClearGenerated: () => void;
  /** Asks the server for a fresh code; resolves to an error message, or null on success. */
  onGenerate: (group: Group) => Promise<string | null>;
  /** Checks the code and joins; resolves to an error message, or null on success. */
  onSubmit: (group: Group, code: string) => Promise<string | null>;
  /** Knock to join; resolves when the people inside answer (or it ends). */
  onKnock: (group: Group, onWaiting: (knockId: string) => void) => Promise<KnockResult>;
  onCancelKnock: (knockId: string) => void;
}

const KNOCK_MESSAGES: Partial<Record<KnockResult["status"], string>> = {
  denied: "Not admitted this time. You can ask again in a few minutes.",
  timeout: "No answer. Try again, or ask for an invite link.",
};

/**
 * Code field for a private room. In an empty room the button offers to
 * generate a code; once generated (or typed), it becomes Join. Generating
 * reserves nothing, so the room stays available to everyone until someone
 * joins. A room in use can be entered with its code, an invite link, or by
 * asking to join, which notifies the people inside.
 */
export default function PrivateRoomAccess({ group, disabled, generatedCode, onClearGenerated, onGenerate, onSubmit, onKnock, onCancelKnock }: PrivateRoomAccessProps) {
  const [typed, setTyped] = useState("");
  const [knockId, setKnockId] = useState<string | null>(null);
  const [knocking, setKnocking] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(KNOCK_WAIT_SECONDS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const canGenerate = group.count === 0 && !group.hasActiveCode;
  // A generated code is only good until somebody else opens the room.
  const generated = Boolean(generatedCode) && canGenerate && !typed;
  const missedOut = Boolean(generatedCode) && !canGenerate;
  const code = generated ? generatedCode : typed;
  const showGenerate = canGenerate && !code.trim();

  async function handleGenerate() {
    setBusy(true);
    setError("");
    setTyped("");
    const failure = await onGenerate(group);
    setBusy(false);
    if (failure) setError(failure);
  }

  // Countdown while waiting at the door.
  useEffect(() => {
    if (!knockId) return;
    const timer = window.setInterval(() => setSecondsLeft((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [knockId]);

  async function handleKnock() {
    setKnocking(true);
    setError("");
    const result = await onKnock(group, (id) => {
      setSecondsLeft(KNOCK_WAIT_SECONDS);
      setKnockId(id);
    });
    setKnocking(false);
    setKnockId(null);
    if (result.status === "error") setError(result.error || "Could not ask to join.");
    else if (KNOCK_MESSAGES[result.status]) setError(KNOCK_MESSAGES[result.status]!);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (showGenerate) {
      handleGenerate();
      return;
    }
    const value = code.trim();
    if (!value || busy) return;
    setBusy(true);
    setError("");
    const failure = await onSubmit(group, value);
    setBusy(false);
    if (!failure) return;
    if (generated) onClearGenerated();
    setError(generated ? "That code is no longer valid. Generate a new one." : failure);
  }

  if (knockId) {
    return (
      <div className="mt-4 rounded-xl bg-white/[0.03] p-4 ring-1 ring-inset ring-white/[0.06] sm:mt-5" role="status" aria-live="polite">
        <div className="flex items-center gap-3">
          <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent/10 text-blue-300">
            <span className="absolute inset-0 animate-ping rounded-full bg-accent/20" />
            <BellRing size={16} className="relative" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-zinc-200">Asking to join…</p>
            <p className="mt-0.5 text-xs tabular-nums text-zinc-500">{secondsLeft}s left</p>
          </div>
          <button
            type="button"
            onClick={() => onCancelKnock(knockId)}
            className="btn-secondary h-9 shrink-0 px-3 text-xs"
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  // Someone has to be inside to answer.
  const canKnock = group.count > 0 && !group.isFull;
  // The last person's connection dropped moments ago: briefly held for them.
  const isHeld = group.count === 0 && Boolean(group.hasActiveCode);

  return (
    <form onSubmit={handleSubmit} className="mt-4 sm:mt-5">
      <div className="flex gap-2">
        <input
          // A generated code is shown so it can be read or copied; a typed one stays hidden.
          // Drops the field's built-in 20-character width, which pushed cards wider than a phone.
          size={1}
          type={generated ? "text" : "password"}
          value={code}
          onChange={(e) => {
            setTyped(e.target.value);
            if (generatedCode) onClearGenerated();
            setError("");
          }}
          placeholder="Enter code"
          aria-label={`Code for ${group.name}`}
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          className={`glass-input h-12 min-w-0 flex-1 px-4 text-base sm:h-11 sm:text-sm ${
            generated ? "font-semibold tracking-[0.18em] text-zinc-100" : ""
          }`}
        />
        <button
          type="submit"
          disabled={disabled || busy}
          className={`${showGenerate ? "btn-secondary" : "btn-primary"} flex h-12 shrink-0 items-center gap-2 px-4 text-sm sm:h-11`}
        >
          {busy ? (
            <Loader2 size={15} className="animate-spin" />
          ) : showGenerate ? (
            <KeyRound size={15} />
          ) : (
            <ArrowRight size={15} />
          )}
          {showGenerate ? "Generate" : "Join"}
        </button>
      </div>

      {error ? (
        <p className="mt-2 text-xs text-red-400" role="alert">{error}</p>
      ) : generated ? (
        <p className="mt-2 text-xs text-emerald-400/90">Code ready. The room is yours once you join.</p>
      ) : missedOut ? (
        <p className="mt-2 text-xs text-amber-300/90">Someone else opened this room first.</p>
      ) : isHeld ? (
        <p className="mt-2 text-xs text-zinc-500">Someone lost connection. Free again in a few seconds.</p>
      ) : null}

      {canKnock && (
        <button
          type="button"
          onClick={handleKnock}
          disabled={disabled || knocking}
          className="btn-secondary mt-2.5 flex h-11 w-full items-center justify-center gap-2 text-sm"
        >
          {knocking ? <Loader2 size={15} className="animate-spin" /> : <BellRing size={15} />}
          No code? Ask to join
        </button>
      )}
    </form>
  );
}
