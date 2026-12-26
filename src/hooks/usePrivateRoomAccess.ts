import { useRef, useState } from "react";
import type { Socket } from "socket.io-client";
import type { KnockResult } from "../components/PrivateRoomAccess";
import type { Group } from "../types";

export interface RoomCredentials {
  passcode?: string;
  /** Single-use pass from an approved knock. */
  admission?: string;
}

const NOT_CONNECTED = "Not connected yet. Try again in a moment.";

/**
 * The ways into a private room without an invite link: generate a code, enter
 * one, or ask the people inside. Shared by the home page cards and the door
 * screen of the room itself. `onEnter` runs once access is granted.
 */
export function usePrivateRoomAccess({
  getSocket,
  displayName,
  avatar,
  onEnter,
}: {
  getSocket: () => Socket | null;
  displayName: string;
  avatar: string;
  onEnter: (group: Group, credentials: RoomCredentials) => void;
}) {
  // The one code this person holds. A new one replaces it, here and on the server.
  const [generated, setGenerated] = useState<{ groupId: string; code: string } | null>(null);
  // Ends the wait for a pending knock, by knock id.
  const waitersRef = useRef(new Map<string, (result: KnockResult) => void>());

  /** Resolves to an error message, or null once `generated` holds the new code. */
  function generateCode(group: Group): Promise<string | null> {
    const socket = getSocket();
    if (!socket) return Promise.resolve(NOT_CONNECTED);
    return new Promise((resolve) => {
      socket.emit("room:generate-code", { groupId: group.id }, (reply: { ok: boolean; code?: string; error?: string }) => {
        if (reply?.ok && reply.code) setGenerated({ groupId: group.id, code: reply.code });
        resolve(reply?.ok && reply.code ? null : reply?.error || "Could not create a code.");
      });
    });
  }

  /** Checks a code (generated or the admin passcode); null means it was accepted. */
  function submitCode(group: Group, code: string): Promise<string | null> {
    const socket = getSocket();
    if (!socket) return Promise.resolve(NOT_CONNECTED);
    return new Promise((resolve) => {
      socket.emit("group:verify-passcode", { groupId: group.id, passcode: code }, (reply: { ok: boolean; error?: string }) => {
        if (reply?.ok) onEnter(group, { passcode: code });
        resolve(reply?.ok ? null : reply?.error || "Wrong code.");
      });
    });
  }

  /** Knock to join. Resolves when someone answers, it expires, or it fails. */
  function askToJoin(group: Group, onWaiting: (knockId: string) => void): Promise<KnockResult> {
    const socket = getSocket();
    if (!socket) return Promise.resolve({ status: "error", error: NOT_CONNECTED });
    return new Promise((resolve) => {
      socket.emit(
        "knock:request",
        { groupId: group.id, displayName, avatar },
        (reply: { ok: boolean; knockId?: string; error?: string }) => {
          const knockId = reply?.knockId;
          if (!reply?.ok || !knockId) {
            resolve({ status: "error", error: reply?.error || "Could not ask to join." });
            return;
          }

          const onResolved = (result: KnockResult & { knockId: string }) => {
            if (result?.knockId === knockId) finish({ status: result.status, admission: result.admission });
          };
          // The server withdraws a knock when its connection drops.
          const onDisconnect = () => finish({ status: "error", error: "Connection lost. Ask again." });
          function finish(result: KnockResult) {
            socket!.off("knock:resolved", onResolved);
            socket!.off("disconnect", onDisconnect);
            waitersRef.current.delete(knockId!);
            if (result.status === "admitted" && result.admission) onEnter(group, { admission: result.admission });
            resolve(result);
          }

          socket.on("knock:resolved", onResolved);
          socket.on("disconnect", onDisconnect);
          waitersRef.current.set(knockId, finish);
          onWaiting(knockId);
        }
      );
    });
  }

  function cancelKnock(knockId: string) {
    getSocket()?.emit("knock:cancel", { knockId });
    waitersRef.current.get(knockId)?.({ status: "cancelled" });
  }

  /** The held code if it belongs to `group`, else "". */
  const generatedCodeFor = (group: Group) => (generated?.groupId === group.id ? generated.code : "");
  const clearGenerated = () => setGenerated(null);

  return { generatedCodeFor, clearGenerated, generateCode, submitCode, askToJoin, cancelKnock };
}
