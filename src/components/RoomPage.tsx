import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { io } from "socket.io-client";
import { AlertCircle } from "lucide-react";
import {
  request,
  SOCKET_URL,
  hasRoomAccess,
  grantRoomAccess,
  revokeRoomAccess,
  getRoomPasscode,
  readInviteFromUrl,
  saveRoomInvite,
  getRoomInvite,
  clearRoomInvite,
  savePendingRoom,
} from "../lib/api";
import type { Group, Config } from "../types";
import { coerceAvatar } from "../lib/avatar";
import type { RoomCredentials } from "../hooks/usePrivateRoomAccess";
import CallRoom from "./CallRoom";
import RoomDoor from "./RoomDoor";

/**
 * Credentials passed by the home page in history state. The admission pass is
 * single use, so it is removed right away and a reload never resends it.
 */
function takeHistoryCredentials(): RoomCredentials {
  const state = window.history.state as { usr?: { passcode?: unknown; admission?: unknown } } | null;
  const usr = state?.usr;
  const passcode = typeof usr?.passcode === "string" ? usr.passcode : "";
  const admission = typeof usr?.admission === "string" ? usr.admission : "";
  if (admission) window.history.replaceState({ ...state, usr: { ...usr, admission: undefined } }, "");
  return { passcode, admission };
}

export default function RoomPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [group, setGroup] = useState<Group | null>(null);
  // An invite from the link (stripped from the address bar right away), or one
  // kept from earlier in this tab so a reload still works.
  const [invite] = useState(() => {
    const fromUrl = readInviteFromUrl();
    if (fromUrl && id) saveRoomInvite(id, fromUrl);
    return fromUrl || (id ? getRoomInvite(id) : "");
  });
  // What to present when joining. Null shows the door of a private room.
  const [credentials, setCredentials] = useState<(RoomCredentials & { invite?: string }) | null>(null);
  const [doorNotice, setDoorNotice] = useState("");
  const [config, setConfig] = useState<Config>({ agoraAppId: "", tokenEnabled: false });
  const [displayName, setDisplayName] = useState(
    () => localStorage.getItem("myspeak:display-name") || ""
  );
  const [userAvatar] = useState(
    () => coerceAvatar(localStorage.getItem("myspeak:avatar"))
  );
  const [socket, setSocket] = useState<ReturnType<typeof io> | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!displayName) {
      // Pick a name first; the home page brings them back here.
      if (id) savePendingRoom(id, invite);
      navigate("/", { replace: true });
      return;
    }

    const socketConn = io(SOCKET_URL, { transports: ["websocket", "polling"] });
    setSocket(socketConn);

    async function load() {
      try {
        const [configData, groupsData] = await Promise.all([
          request<Config>("/api/config"),
          request<{ groups: Group[] }>("/api/groups")
        ]);
        setConfig(configData);

        const found = (groupsData.groups || []).find((g) => g.id === id);
        if (!found) {
          setError("Room not found.");
          return;
        }

        const fromHome = takeHistoryCredentials();
        const passcode = fromHome.passcode || (hasRoomAccess(id!) ? getRoomPasscode(id!) : "");
        const { admission } = fromHome;
        // A private room with nothing to present opens at its door.
        if (!found.hasPasscode || invite || admission || passcode) {
          setCredentials({ invite, admission, passcode });
        }
        setGroup((prev) => prev || found);
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setLoading(false);
      }
    }

    load();

    return () => {
      socketConn.disconnect();
    };
  }, [id, displayName, navigate, invite]);

  useEffect(() => {
    if (!socket || !group) return;
    // Keeps seat counts live, on the door as well as in the room.
    function onUpdate(next: Group[]) {
      const current = (next || []).find((g) => g.id === group!.id);
      if (current) setGroup(current);
    }
    socket.on("groups:update", onUpdate);
    return () => { socket.off("groups:update", onUpdate); };
  }, [socket, group?.id]);

  /** The server refused these credentials: drop them and go to the door. */
  function handleAccessDenied(message: string) {
    revokeRoomAccess(id!);
    clearRoomInvite(id!);
    window.history.replaceState({ ...window.history.state, usr: null }, "");
    // "Wrong passcode" would be puzzling here: nobody just typed one.
    setDoorNotice(credentials?.invite || credentials?.admission ? message : "Your earlier access to this room has ended.");
    setCredentials(null);
  }

  function handleEnter(next: RoomCredentials) {
    if (next.passcode) grantRoomAccess(id!, next.passcode);
    setDoorNotice("");
    setCredentials(next);
  }

  function handleLeave() {
    revokeRoomAccess(id!);
    clearRoomInvite(id!);
    navigate("/", { replace: true });
  }

  if (!displayName) return null;

  if (loading) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-surface-3">
          <div className="h-5 w-5 animate-spin rounded-full border-2 border-zinc-600 border-t-zinc-300" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-4">
        <div className="glass-card max-w-sm p-6 text-center">
          <AlertCircle className="mx-auto text-red-400" size={24} />
          <h2 className="mt-3 text-[15px] sm:text-sm font-semibold text-zinc-200">{error}</h2>
          <button
            type="button"
            onClick={() => { revokeRoomAccess(id!); clearRoomInvite(id!); navigate("/"); }}
            className="btn-primary mt-4 flex h-10 mx-auto items-center gap-1.5 px-4 text-[13px] sm:text-xs"
          >
            Back to rooms
          </button>
        </div>
      </div>
    );
  }

  if (!group) return null;

  if (!credentials) {
    return (
      <RoomDoor
        group={group}
        socket={socket}
        displayName={displayName}
        avatar={userAvatar}
        notice={doorNotice}
        onEnter={handleEnter}
        onBack={handleLeave}
      />
    );
  }

  return (
    <CallRoom
      config={config}
      displayName={displayName}
      avatar={userAvatar}
      group={group}
      passcode={credentials.passcode ?? ""}
      invite={credentials.invite}
      admission={credentials.admission}
      onAccessDenied={handleAccessDenied}
      socket={socket}
      onLeave={handleLeave}
    />
  );
}
