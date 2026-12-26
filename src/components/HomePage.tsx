import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { io } from "socket.io-client";
import { Lock, LogOut, Mic, Pencil, RefreshCw, Users, Info, Settings, Heart, ChevronDown } from "lucide-react";
import { request, SOCKET_URL, grantRoomAccess, getAdminToken, setAdminToken, takePendingRoom } from "../lib/api";
import MySpeakLogo from "./MySpeakLogo";
import type { Group, Participant } from "../types";
import NameModal from "./NameModal";
import Footer from "./Footer";
import Avatar from "./Avatar";
import SnowCap from "./winter/SnowCap";
import SnowmenLine from "./winter/SnowmenLine";
import StringLights from "./winter/StringLights";
import WinterScene from "./winter/WinterScene";
import { usePrivateRoomAccess } from "../hooks/usePrivateRoomAccess";
import PrivateRoomAccess from "./PrivateRoomAccess";
import type { KnockResult } from "./PrivateRoomAccess";
import { DEFAULT_MEMOJI, coerceAvatar } from "../lib/avatar";
import { isWinterActive } from "../lib/winter";

interface GroupCardProps {
  group: Group;
  displayName: string;
  onJoin: (group: Group) => void;
  generatedCode: string;
  onClearGenerated: () => void;
  onGenerateCode: (group: Group) => Promise<string | null>;
  onSubmitCode: (group: Group, code: string) => Promise<string | null>;
  onKnock: (group: Group, onWaiting: (knockId: string) => void) => Promise<KnockResult>;
  onCancelKnock: (knockId: string) => void;
  index: number;
  /** Position among the cards with snow on top; the first also has it on phones. */
  snowCap?: number;
}

const GroupCard = React.memo(function GroupCard({ group, displayName, onJoin, generatedCode, onClearGenerated, onGenerateCode, onSubmitCode, onKnock, onCancelKnock, index, snowCap }: GroupCardProps) {
  const isLive = group.participants.length > 0;
  return (
    <div
      className={`glass-card relative p-5 sm:p-6 opacity-0 animate-slide-up stagger-${Math.min(index + 1, 6)} ${isLive ? "ring-1 ring-emerald-500/20" : ""}`}
      style={{ animationFillMode: "forwards" }}
    >
      {snowCap !== undefined && <SnowCap seed={group.id} className={snowCap > 0 ? "hidden sm:block" : ""} />}
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-3">
          <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${isLive ? "bg-emerald-500/10" : "bg-accent/10"}`}>
            <Mic size={20} className={isLive ? "text-emerald-500" : "text-accent"} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="truncate text-sm sm:text-base font-semibold text-zinc-100">{group.name}</h3>
              {group.hasPasscode && <Lock size={12} className="shrink-0 text-zinc-600" />}
              {isLive && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-400 ring-1 ring-emerald-500/20">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  Live
                </span>
              )}
            </div>
            <div className="mt-1.5 flex items-center gap-1.5 text-xs text-zinc-500">
              <Users size={13} />
              {group.count}/{group.maxUsers} speaking
            </div>
          </div>
        </div>
        {group.participants.length > 0 && (
          <div className="flex -space-x-2">
            {group.participants.slice(0, 3).map((p: Participant) => (
              <div
                key={p.socketId}
                className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full border-2 border-surface-2 bg-surface-3 text-[11px]"
                title={p.displayName}
              >
                <Avatar value={p.avatar || p.displayName.charAt(0).toUpperCase()} />
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="mt-4 min-h-[24px]">
        {group.participants.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {group.participants.slice(0, 4).map((p: Participant) => (
              <span
                key={p.socketId}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white/[0.04] px-2.5 py-1 text-xs text-zinc-400"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                {p.displayName}
              </span>
            ))}
            {group.participants.length > 4 && (
              <span className="text-xs text-zinc-600">+{group.participants.length - 4}</span>
            )}
          </div>
        ) : (
          <p className="text-xs text-zinc-600">No one speaking</p>
        )}
      </div>

      {group.hasPasscode ? (
        <PrivateRoomAccess
          group={group}
          disabled={!displayName || group.isFull}
          generatedCode={generatedCode}
          onClearGenerated={onClearGenerated}
          onGenerate={onGenerateCode}
          onSubmit={onSubmitCode}
          onKnock={onKnock}
          onCancelKnock={onCancelKnock}
        />
      ) : (
        <button
          type="button"
          onClick={() => onJoin(group)}
          disabled={!displayName || group.isFull}
          className="btn-primary mt-4 flex h-12 w-full items-center justify-center gap-2 text-sm sm:mt-5 sm:h-11"
        >
          <Mic size={16} />
          Join room
        </button>
      )}
    </div>
  );
});

interface RoomSection {
  key: string;
  label: string;
  icon: "open" | "private";
  rooms: Group[];
}

/** Open rooms first, then passcode rooms in their own section. Order inside each is kept. */
function splitPrivateRooms(rooms: Group[]): RoomSection[] {
  const sections: RoomSection[] = [
    { key: "open", label: "Open rooms", icon: "open", rooms: rooms.filter((r) => !r.hasPasscode) },
    { key: "private", label: "Private rooms", icon: "private", rooms: rooms.filter((r) => r.hasPasscode) },
  ];
  return sections.filter((section) => section.rooms.length > 0);
}

export default function HomePage() {
  const navigate = useNavigate();
  const [displayName, setDisplayName] = useState(
    () => localStorage.getItem("myspeak:display-name") || ""
  );
  const [groups, setGroups] = useState<Group[]>([]);
  const [config, setConfig] = useState<{ agoraAppId: string; tokenEnabled: boolean }>({ agoraAppId: "", tokenEnabled: false });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const socketRef = useRef<ReturnType<typeof io> | null>(null);
  const [editingName, setEditingName] = useState(false);
  const [isAdmin, setIsAdmin] = useState(() => !!getAdminToken());
  const [userAvatar, setUserAvatar] = useState(() => coerceAvatar(localStorage.getItem("myspeak:avatar")));
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    }
    if (menuOpen) document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [menuOpen]);

  const visibleGroups = useMemo(() => groups.filter((g) => !g.isFull), [groups]);
  const [winter] = useState(() => isWinterActive());
  const snowCaps = useMemo(
    () => new Map(visibleGroups.filter((g) => !g.hasPasscode).slice(0, 3).map((g, i) => [g.id, i])),
    [visibleGroups]
  );
  const totalOnline = useMemo(() => groups.reduce((sum, g) => sum + g.count, 0), [groups]);
  const roomSections = useMemo(() => splitPrivateRooms(visibleGroups), [visibleGroups]);

  function handleAdminLogout() {
    setAdminToken("");
    setIsAdmin(false);
  }

  async function loadInitialData() {
    try {
      setError("");
      const [c, g] = await Promise.all([
        request<{ agoraAppId: string; tokenEnabled: boolean }>("/api/config"),
        request<{ groups: Group[] }>("/api/groups")
      ]);
      setConfig(c);
      setGroups(g.groups || []);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadInitialData();
    const socket = io(SOCKET_URL, { transports: ["websocket", "polling"] });
    socketRef.current = socket;
    socket.on("groups:update", (next: Group[]) => {
      setGroups(next || []);
    });
    return () => { socket.disconnect(); };
  }, []);

  function saveDisplayName(name: string, avatar: string) {
    localStorage.setItem("myspeak:display-name", name);
    if (avatar) {
      localStorage.setItem("myspeak:avatar", avatar);
      setUserAvatar(avatar);
    }
    setDisplayName(name);
    setEditingName(false);

    const pending = takePendingRoom();
    if (pending) navigate(`/room/${pending.roomId}${pending.token ? `#invite=${pending.token}` : ""}`);
  }

  // Avatar applies the moment it's tapped — not only on Save — so a pick is
  // never lost if the person joins a room without pressing Save first.
  function handleAvatarPick(avatar: string) {
    localStorage.setItem("myspeak:avatar", avatar);
    setUserAvatar(avatar);
  }

  function resetDisplayName() {
    setEditingName(true);
  }

  function cancelEditName() {
    setEditingName(false);
  }

  function joinRoom(group: Group, passcode = "", admission = "") {
    grantRoomAccess(group.id, passcode);
    navigate(`/room/${group.id}`, {
      // The admission pass rides in history state, never in the URL.
      state: { group, passcode, admission }
    });
  }

  function handleJoinRequest(group: Group) {
    joinRoom(group);
  }

  const access = usePrivateRoomAccess({
    getSocket: () => socketRef.current,
    displayName,
    avatar: userAvatar,
    onEnter: (group, { passcode, admission }) => joinRoom(group, passcode, admission),
  });

  return (
    <WinterScene active={winter}>
    <main className="min-h-[100dvh] pb-[env(safe-area-inset-bottom)]">
      {(!displayName || editingName) && (
        <NameModal
          onSave={saveDisplayName}
          onAvatarPick={handleAvatarPick}
          onCancel={displayName ? cancelEditName : undefined}
          initialName={editingName ? displayName : ""}
          initialAvatar={editingName ? coerceAvatar(localStorage.getItem("myspeak:avatar")) : DEFAULT_MEMOJI}
        />
      )}

      <div className="page-container flex min-h-[100dvh] flex-col py-4 sm:py-6 lg:py-8">
        <header
          className={`relative flex items-center justify-between ${winter ? "mb-14 lg:mb-16" : "mb-8 sm:mb-10 lg:mb-12"}`}
        >
          <div className="flex items-center gap-2.5">
            <MySpeakLogo className="h-8 w-8 rounded-lg" />
            <h1 className="text-lg sm:text-xl font-semibold text-zinc-100">MySpeak</h1>
            {totalOnline > 0 && (
              <div className="flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-3 py-1.5 ring-1 ring-emerald-500/20">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                <span className="text-xs font-semibold text-emerald-400">{totalOnline} online</span>
              </div>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <Link to="/about" className="btn-secondary flex h-10 sm:h-9 items-center gap-2 px-3 text-sm">
              <Info size={14} />
              <span className="hidden sm:inline">About</span>
            </Link>
            <Link to="/donate" className="flex h-10 sm:h-9 items-center gap-2 rounded-[14px] bg-gradient-to-r from-rose-500/20 to-pink-500/20 px-3.5 text-sm ring-1 ring-inset ring-rose-500/20 transition hover:from-rose-500/30 hover:to-pink-500/30 hover:ring-rose-500/30">
              <Heart size={15} className="animate-[heart-beat_1.5s_ease-in-out_infinite] text-rose-400 drop-shadow-[0_0_6px_rgba(251,113,133,0.6)]" />
              <span className="hidden sm:inline font-medium text-rose-300">Donate</span>
            </Link>
            {displayName && !isAdmin && (
              <button
                type="button"
                onClick={() => resetDisplayName()}
                className="btn-secondary flex h-10 sm:h-9 items-center gap-2 px-3 text-sm"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-full">
                  <Avatar value={userAvatar} className="text-base" />
                </span>
                <span className="hidden sm:inline">{displayName}</span>
                <Pencil size={11} className="text-zinc-600" />
              </button>
            )}
            {isAdmin && (
              <div className="relative" ref={menuRef}>
                <button
                  type="button"
                  onClick={() => setMenuOpen(!menuOpen)}
                  className="btn-secondary flex h-10 sm:h-9 items-center gap-2 px-3 text-sm"
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-full">
                    <Avatar value={userAvatar} className="text-base" />
                  </span>
                  <span className="hidden sm:inline">{displayName}</span>
                  <ChevronDown size={13} className={`text-zinc-500 transition-transform ${menuOpen ? "rotate-180" : ""}`} />
                </button>
                {menuOpen && (
                  <div className="absolute right-0 top-full z-50 mt-2 w-44 overflow-hidden rounded-xl border border-white/[0.08] bg-[rgba(24,24,27,0.9)] p-1 shadow-xl backdrop-blur-xl">
                    <Link
                      to="/admin"
                      onClick={() => setMenuOpen(false)}
                      className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-zinc-300 transition hover:bg-white/[0.06] hover:text-white"
                    >
                      <Settings size={14} />
                      Admin Panel
                    </Link>
                    <button
                      type="button"
                      onClick={() => { setMenuOpen(false); resetDisplayName(); }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-zinc-300 transition hover:bg-white/[0.06] hover:text-white"
                    >
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-full">
                        <Avatar value={userAvatar} className="text-base" />
                      </span>
                      Change Name
                    </button>
                    <div className="my-1 h-px bg-white/[0.06]" />
                    <button
                      type="button"
                      onClick={() => { setMenuOpen(false); handleAdminLogout(); }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-zinc-300 transition hover:bg-white/[0.06] hover:text-red-400"
                    >
                      <LogOut size={14} />
                      Sign Out
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
          <StringLights />
        </header>

        <section className="flex flex-1 flex-col pb-8">
          {error && (
            <div className="mb-3 rounded-lg border border-red-500/20 bg-red-500/5 px-3 py-2 text-[13px] sm:text-xs text-red-400">
              {error}
            </div>
          )}

          {!loading && !config.agoraAppId && (
            <div className="mb-3 rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-[13px] sm:text-xs text-amber-400">
              Add <code className="rounded bg-surface-3 px-1 py-0.5 text-[11px]">AGORA_APP_ID</code> to{" "}
              <code className="rounded bg-surface-3 px-1 py-0.5 text-[11px]">.env</code> to enable voice.
            </div>
          )}

          <div className="mb-4 flex items-center justify-between sm:mb-5">
            <p className="text-sm text-zinc-500">
              {visibleGroups.length} open room{visibleGroups.length === 1 ? "" : "s"}
            </p>
            <button
              type="button"
              onClick={loadInitialData}
              title="Refresh"
              className="btn-secondary flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center !rounded-xl p-0"
            >
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            </button>
          </div>

          {loading ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 sm:gap-5">
              {[1, 2, 3].map((i) => (
                <div key={i} className="glass-card h-44 sm:h-40 animate-pulse p-5 sm:p-6">
                  <div className="space-y-4">
                    <div className="h-3.5 w-32 rounded bg-white/[0.06]" />
                    <div className="h-3.5 w-20 rounded bg-white/[0.06]" />
                    <div className="mt-8 h-12 sm:h-11 w-full rounded-xl bg-white/[0.06]" />
                  </div>
                </div>
              ))}
            </div>
          ) : visibleGroups.length ? (
            <div className="flex flex-col gap-8 sm:gap-10">
              {roomSections.map((section, sectionIndex) => (
                <section key={section.key} aria-labelledby={`rooms-${section.key}`}>
                  <div className="mb-4 flex items-center gap-3">
                    <h2
                      id={`rooms-${section.key}`}
                      className="flex shrink-0 items-center gap-2 text-sm font-semibold text-zinc-200"
                    >
                      {section.icon === "private" ? (
                        <Lock size={15} className="text-zinc-400" />
                      ) : (
                        <Users size={15} className="text-accent" />
                      )}
                      {section.label}
                    </h2>
                    <div className="relative flex-1">
                      <hr className="border-t border-white/[0.08]" />
                      {sectionIndex === 0 && <SnowmenLine />}
                    </div>
                    <span className="shrink-0 text-xs text-zinc-500">
                      {section.rooms.length} room{section.rooms.length === 1 ? "" : "s"}
                    </span>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 sm:gap-5">
                    {section.rooms.map((group, i) => (
                      <GroupCard
                        key={group.id}
                        group={group}
                        displayName={displayName}
                        onJoin={handleJoinRequest}
                        generatedCode={access.generatedCodeFor(group)}
                        onClearGenerated={access.clearGenerated}
                        onGenerateCode={access.generateCode}
                        onSubmitCode={access.submitCode}
                        onKnock={access.askToJoin}
                        onCancelKnock={access.cancelKnock}
                        index={i}
                        snowCap={winter ? snowCaps.get(group.id) : undefined}
                      />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          ) : (
            <div className="flex flex-1 items-center justify-center">
              <div className="glass-card p-8 text-center animate-fade-in sm:p-12">
                <Users className="mx-auto text-zinc-600" size={28} />
                <h2 className="mt-5 text-lg sm:text-xl font-semibold text-zinc-200">No rooms available</h2>
                <p className="mt-2 text-sm text-zinc-500">
                  Ask an admin to create a room.
                </p>
              </div>
            </div>
          )}
        </section>

        <Footer />
      </div>
    </main>
    </WinterScene>
  );
}
