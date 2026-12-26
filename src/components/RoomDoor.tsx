import { Lock } from "lucide-react";
import { usePrivateRoomAccess } from "../hooks/usePrivateRoomAccess";
import type { RoomCredentials } from "../hooks/usePrivateRoomAccess";
import type { Socket } from "socket.io-client";
import type { Group } from "../types";
import BackButton from "./BackButton";
import PrivateRoomAccess from "./PrivateRoomAccess";

interface RoomDoorProps {
  group: Group;
  socket: Socket | null;
  displayName: string;
  avatar: string;
  /** Why an earlier attempt was refused, e.g. an expired invite. */
  notice: string;
  onEnter: (credentials: RoomCredentials) => void;
  onBack: () => void;
}

/**
 * What you see when you open a private room without access, for example from
 * a link copied out of the address bar: enter a code or ask to be let in.
 */
export default function RoomDoor({ group, socket, displayName, avatar, notice, onEnter, onBack }: RoomDoorProps) {
  const access = usePrivateRoomAccess({
    getSocket: () => socket,
    displayName,
    avatar,
    onEnter: (_group, credentials) => onEnter(credentials),
  });

  const hint = group.isFull
    ? "This room is full right now."
    : group.count > 0
      ? "Enter the code, or ask the people inside to let you in."
      : "Nobody is inside yet. Generate a code to open the room.";

  return (
    <main className="flex min-h-dvh flex-col px-5 py-8 sm:px-6 sm:py-10">
      <BackButton onClick={onBack} ariaLabel="Back to rooms" />
      <div className="flex flex-1 items-center justify-center py-8">
        <section aria-labelledby="door-title" className="glass-card w-full max-w-md animate-scale-in p-6 sm:p-8">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-accent/10">
            <Lock size={20} className="text-accent" />
          </div>
          <h1 id="door-title" className="mt-5 text-xl font-semibold text-zinc-100">{group.name}</h1>
          <p className="mt-1 text-xs tabular-nums text-zinc-500">
            {group.count} of {group.maxUsers} seats · Private
          </p>
          {notice && (
            <p role="alert" className="mt-4 rounded-xl bg-amber-500/10 px-3.5 py-2.5 text-sm text-amber-300 ring-1 ring-inset ring-amber-500/20">
              {notice}
            </p>
          )}
          <p className="mt-4 text-sm leading-relaxed text-zinc-400">{hint}</p>
          <PrivateRoomAccess
            group={group}
            disabled={group.isFull}
            generatedCode={access.generatedCodeFor(group)}
            onClearGenerated={access.clearGenerated}
            onGenerate={access.generateCode}
            onSubmit={access.submitCode}
            onKnock={access.askToJoin}
            onCancelKnock={access.cancelKnock}
          />
        </section>
      </div>
    </main>
  );
}
