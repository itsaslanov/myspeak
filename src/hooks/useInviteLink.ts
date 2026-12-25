import { useEffect, useState } from "react";
import type { Socket } from "socket.io-client";
import { saveRoomInvite } from "../lib/api";
import type { Group } from "../types";

/** Ask for a fresh invite this long before the current one expires. */
const REFRESH_BEFORE_EXPIRY_MS = 5 * 60 * 1000;

/**
 * The link to share for this room. Open rooms: the plain room URL. Private
 * rooms: the room URL plus a signed invite (in the fragment, never sent to a
 * server), fetched once you are inside and refreshed before it expires. Null
 * while a private invite is not ready yet.
 *
 * Fetching ahead of time keeps "copy" synchronous, which Safari requires for
 * clipboard writes.
 */
export function useInviteLink(socket: Socket | null, group: Group, inRoom: boolean): string | null {
  const [link, setLink] = useState<string | null>(null);
  const roomUrl = `${window.location.origin}/room/${group.id}`;

  useEffect(() => {
    if (!group.hasPasscode) {
      setLink(roomUrl);
      return;
    }
    if (!socket || !inRoom) {
      setLink(null);
      return;
    }

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function fetchInvite() {
      socket!.emit("room:create-invite", {}, (reply: { ok?: boolean; token?: string; expiresAt?: number }) => {
        if (cancelled) return;
        if (reply?.ok && reply.token) {
          setLink(`${roomUrl}#invite=${reply.token}`);
          // Lets this tab rejoin on reload, even after a single-use admission.
          saveRoomInvite(group.id, reply.token);
          const delay = Math.max(60_000, (reply.expiresAt ?? 0) - Date.now() - REFRESH_BEFORE_EXPIRY_MS);
          timer = setTimeout(fetchInvite, delay);
        } else {
          setLink(null);
        }
      });
    }

    fetchInvite();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [socket, group.id, group.hasPasscode, inRoom, roomUrl]);

  return link;
}
