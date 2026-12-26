import type { AddressInfo } from "node:net";
import { io as connect } from "socket.io-client";
import type { Socket } from "socket.io-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMySpeakServer } from "./app.ts";
import { loadConfig } from "./config.ts";
import { createGroup } from "./groups.ts";
import { hashPasscode } from "./passcode.ts";
import {
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  createRoomInvites,
  formatRoomCode,
  generateRoomCode,
  normalizeRoomCode,
} from "./roomAccess.ts";

describe("room codes", () => {
  it("are 8 characters from a 32-symbol alphabet without look-alikes", () => {
    expect(ROOM_CODE_ALPHABET).toHaveLength(32);
    expect(new Set(ROOM_CODE_ALPHABET).size).toBe(32);
    expect(ROOM_CODE_ALPHABET).not.toMatch(/[01IO]/);
    for (let i = 0; i < 50; i++) {
      const code = generateRoomCode();
      expect(code).toHaveLength(ROOM_CODE_LENGTH);
      expect([...code].every((c) => ROOM_CODE_ALPHABET.includes(c))).toBe(true);
    }
  });

  it("are not repeated", () => {
    const codes = new Set(Array.from({ length: 500 }, () => generateRoomCode()));
    expect(codes.size).toBe(500);
  });

  it("accept the way people type them", () => {
    expect(normalizeRoomCode(" k7qm-9pxd ")).toBe("K7QM9PXD");
    expect(formatRoomCode("K7QM9PXD")).toBe("K7QM-9PXD");
  });
});

describe("room invites", () => {
  it("verify only for the same room and session, until they expire", () => {
    let now = 1_000;
    const invites = createRoomInvites("s".repeat(48), { ttlMs: 500, now: () => now });
    const { token } = invites.sign("room-a", 3);

    expect(invites.verify(token, "room-a", 3)).toBe(true);
    expect(invites.verify(token, "room-b", 3)).toBe(false);
    expect(invites.verify(token, "room-a", 4)).toBe(false);

    now += 501;
    expect(invites.verify(token, "room-a", 3)).toBe(false);
  });

  it("reject forged, foreign and malformed tokens", () => {
    const invites = createRoomInvites("s".repeat(48));
    const foreign = createRoomInvites("t".repeat(48)).sign("room-a", 1).token;
    const [payload, signature] = invites.sign("room-a", 1).token.split(".");
    const forgedPayload = Buffer.from(JSON.stringify({ gid: "room-b", ep: 1, exp: Date.now() + 60_000 })).toString("base64url");

    expect(invites.verify(foreign, "room-a", 1)).toBe(false);
    expect(invites.verify(`${forgedPayload}.${signature}`, "room-b", 1)).toBe(false);
    expect(invites.verify(`${payload}.`, "room-a", 1)).toBe(false);
    expect(invites.verify("x".repeat(600), "room-a", 1)).toBe(false);
    expect(invites.verify(undefined, "room-a", 1)).toBe(false);
  });
});

describe("private room access over sockets", () => {
  // Long enough that the scrypt checks between generating and joining always fit.
  const GRACE_MS = 1000;
  const { config } = loadConfig({
    ADMIN_USER: "owner",
    ADMIN_PASSWORD: "pw",
    ADMIN_TOKEN_SECRET: "x".repeat(48),
  });
  const instance = createMySpeakServer(config, null, { sessionGraceMs: GRACE_MS });
  const sockets: Socket[] = [];
  let base = "";
  let groupId = "";

  beforeAll(async () => {
    const group = createGroup(instance.ctx.state, {
      name: "Private Duo",
      maxUsers: 3,
      passcodeHash: await hashPasscode("master"),
      numericIds: false,
    });
    groupId = group.id;
    await new Promise<void>((resolve) => instance.server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(instance.server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    sockets.forEach((s) => s.close());
    await instance.close();
  });

  async function client(): Promise<Socket> {
    const socket = connect(base, { transports: ["websocket"], forceNew: true });
    sockets.push(socket);
    await new Promise<void>((resolve) => socket.on("connect", () => resolve()));
    return socket;
  }

  const emit = (socket: Socket, event: string, payload: Record<string, unknown> = {}) =>
    new Promise<Record<string, any>>((resolve) => socket.emit(event, payload, resolve));
  const join = (socket: Socket, name: string, extra: Record<string, unknown>) =>
    emit(socket, "presence:join", { groupId, displayName: name, uid: Math.floor(Math.random() * 1e6) + 1, ...extra });
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const group = () => instance.ctx.state.groups.get(groupId)!;

  it("runs the whole generate, join, invite and reset flow securely", async () => {
    const host = await client();
    const stranger = await client();
    const friend = await client();

    // 1. Generate on an empty private room.
    const generated = await emit(host, "room:generate-code", { groupId });
    expect(generated.ok).toBe(true);
    expect(generated.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(JSON.stringify([...group().pendingCodes!.keys()])).not.toContain(generated.code.replace("-", ""));

    // 2. The room is not reserved: others can still generate their own code.
    const second = await emit(stranger, "room:generate-code", { groupId });
    expect(second.ok).toBe(true);

    // 3. A wrong code fails; the generated one works, typed loosely.
    expect(await join(stranger, "Mallory", { passcode: "AAAA-AAAA" })).toMatchObject({ ok: false, accessDenied: true });
    const hostJoin = await join(host, "Host", { passcode: generated.code.toLowerCase() });
    expect(hostJoin.ok).toBe(true);
    expect(typeof hostJoin.joinTicket).toBe("string");
    // First one in wins: the stranger's unused code is void, and no new one is given out.
    expect(await join(stranger, "Mallory", { passcode: second.code })).toMatchObject({ ok: false, accessDenied: true });
    expect((await emit(stranger, "room:generate-code", { groupId })).ok).toBe(false);

    // 4. Invites come only from people inside.
    expect((await emit(stranger, "room:create-invite")).ok).toBe(false);
    const invite = await emit(host, "room:create-invite");
    expect(invite.ok).toBe(true);

    // 5. The invite lets a friend in with no code; a forged one does not.
    expect((await join(stranger, "Mallory", { invite: `${invite.token}x` })).ok).toBe(false);
    expect((await join(friend, "Friend", { invite: invite.token })).ok).toBe(true);

    // 6. The admin master passcode still works.
    const admin = await client();
    expect((await join(admin, "Admin", { passcode: "master" })).ok).toBe(true);

    // 7. Everyone leaves: after the grace period the code and invites are gone.
    for (const s of [host, friend, admin]) await emit(s, "presence:leave");
    await wait(GRACE_MS + 100);
    expect(group().session).toBeNull();

    const late = await client();
    expect((await join(late, "Late", { invite: invite.token })).ok).toBe(false);
    expect((await join(late, "Late", { passcode: generated.code })).ok).toBe(false);

    // 8. The room is free again for a new code, which old invites never match.
    const fresh = await emit(late, "room:generate-code", { groupId });
    expect(fresh.ok).toBe(true);
    expect(fresh.code).not.toBe(generated.code);
    expect((await join(late, "Late", { invite: invite.token })).ok).toBe(false);
  });

  it("never lets generated codes block a room for others", async () => {
    const rooms = await Promise.all(["A", "B", "C"].map(async (name) =>
      createGroup(instance.ctx.state, { name: `Spam ${name}`, maxUsers: 3, passcodeHash: await hashPasscode("master"), numericIds: false })
    ));
    const generate = (socket: Socket, room: { id: string }) => emit(socket, "room:generate-code", { groupId: room.id });
    const enter = (socket: Socket, room: { id: string }, passcode: string) =>
      emit(socket, "presence:join", { groupId: room.id, displayName: "P", uid: 9, passcode });

    // One person presses Generate everywhere, repeatedly.
    const spammer = await client();
    const codes: string[] = [];
    for (const room of [...rooms, ...rooms]) codes.push((await generate(spammer, room)).code);
    expect(codes.every(Boolean)).toBe(true);

    // Every room still looks free, and they hold a single code.
    const { groups } = await (await fetch(`${base}/api/groups`)).json();
    for (const room of rooms) expect(groups.find((g: { id: string }) => g.id === room.id).hasActiveCode).toBe(false);
    expect(rooms.map((room) => room.pendingCodes?.size ?? 0)).toEqual([0, 0, 1]);

    // Someone else can generate for the same room and gets in first.
    const other = await client();
    const mine = await generate(other, rooms[2]);
    expect(mine.ok).toBe(true);
    expect((await enter(other, rooms[2], mine.code)).ok).toBe(true);

    // The spammer's unused code does not open somebody else's room.
    expect(await enter(spammer, rooms[2], codes[5])).toMatchObject({ ok: false, accessDenied: true });
    expect((await generate(spammer, rooms[2])).ok).toBe(false);
    // Nor does it come back to life when that room empties.
    await emit(other, "presence:leave");
    expect((await enter(spammer, rooms[2], codes[5])).ok).toBe(false);
  });

  it("frees the room at once on a deliberate leave, but holds it through a dropped connection", async () => {
    const room = createGroup(instance.ctx.state, {
      name: "Leave Room",
      maxUsers: 3,
      passcodeHash: await hashPasscode("master"),
      numericIds: false,
    });
    const enter = (socket: Socket, passcode: string) =>
      emit(socket, "presence:join", { groupId: room.id, displayName: "Host", uid: 7, passcode });
    // Straight on the state's limiter: this file generates more codes than one IP may.
    const generate = async (socket: Socket) => {
      instance.ctx.limiters.roomCode.reset("127.0.0.1");
      instance.ctx.limiters.roomCode.reset("::ffff:127.0.0.1");
      return emit(socket, "room:generate-code", { groupId: room.id });
    };

    // Leave button: generating again works immediately, and the old code is dead.
    const host = await client();
    const first = await generate(host);
    expect((await enter(host, first.code)).ok).toBe(true);
    await emit(host, "presence:leave");
    expect(room.session).toBeNull();
    const second = await generate(host);
    expect(second.ok).toBe(true);
    expect((await enter(host, first.code)).ok).toBe(false);
    expect((await enter(host, second.code)).ok).toBe(true);

    // Navigating away in the app closes the socket on purpose: also immediate.
    host.disconnect();
    await expect.poll(() => room.participants.size).toBe(0);
    expect(room.session).toBeNull();

    // A dropped connection (reload, lost network): the same code still works.
    const other = await client();
    const third = await generate(other);
    expect((await enter(other, third.code)).ok).toBe(true);
    other.io.reconnection(false);
    other.io.engine.close();
    await expect.poll(() => room.participants.size).toBe(0);
    expect(room.session).not.toBeNull();
    const back = await client();
    expect((await enter(back, third.code)).ok).toBe(true);
  });

  it("refuses codes for open rooms and never exposes the code in room listings", async () => {
    const open = createGroup(instance.ctx.state, { name: "Open", maxUsers: 3, passcodeHash: "", numericIds: false });
    const s = await client();
    expect((await emit(s, "room:generate-code", { groupId: open.id })).ok).toBe(false);

    const listing = await (await fetch(`${base}/api/groups`)).json();
    const text = JSON.stringify(listing);
    expect(text).not.toContain("scrypt");
    expect(text).not.toContain("codeHash");
    expect(listing.groups.find((g: { id: string }) => g.id === groupId)).toHaveProperty("hasActiveCode");
  });

  it("handles knock to join: notify, deny with cooldown, admit once, withdraw, expire", async () => {
    // Trust one proxy hop so each simulated person can have their own IP.
    const knockConfig = { ...config, trustProxyHops: 1 };
    const knockServer = createMySpeakServer(knockConfig, null, { sessionGraceMs: GRACE_MS, knockTtlMs: 400 });
    const room = createGroup(knockServer.ctx.state, {
      name: "Knock Room",
      maxUsers: 10,
      passcodeHash: await hashPasscode("master"),
      numericIds: false,
    });
    await new Promise<void>((resolve) => knockServer.server.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${(knockServer.server.address() as AddressInfo).port}`;
    const local: Socket[] = [];
    let nextIp = 10;
    const open = async () => {
      const sock = connect(url, { transports: ["websocket"], forceNew: true, extraHeaders: { "x-forwarded-for": `203.0.113.${nextIp++}` } });
      local.push(sock);
      await new Promise<void>((resolve) => sock.on("connect", () => resolve()));
      return sock;
    };
    const next = <T,>(sock: Socket, event: string) => new Promise<T>((resolve) => sock.once(event, resolve));
    const knockJoin = (sock: Socket, name: string, extra: Record<string, unknown>) =>
      emit(sock, "presence:join", { groupId: room.id, displayName: name, uid: Math.floor(Math.random() * 1e6) + 1, ...extra });

    try {
      const host = await open();
      const knocker = await open();

      // Nobody inside: nothing to knock on.
      expect((await emit(knocker, "knock:request", { groupId: room.id, displayName: "Kim" })).ok).toBe(false);

      expect((await knockJoin(host, "Host", { passcode: "master" })).ok).toBe(true);

      // Knock reaches the people inside, without the knocker's IP or socket.
      const incoming = next<Record<string, unknown>>(host, "knock:incoming");
      const request = await emit(knocker, "knock:request", { groupId: room.id, displayName: "  Kim  ", avatar: "memoji:2" });
      expect(request.ok).toBe(true);
      const notice = await incoming;
      expect(notice).toEqual({ knockId: request.knockId, displayName: "Kim", avatar: "memoji:2" });

      // One pending knock per person.
      expect((await emit(knocker, "knock:request", { groupId: room.id, displayName: "Kim" })).ok).toBe(false);

      // Deny: the knocker hears it, and is cooled down.
      const denied = next<Record<string, unknown>>(knocker, "knock:resolved");
      expect((await emit(host, "knock:respond", { knockId: request.knockId, admit: false })).ok).toBe(true);
      expect((await denied).status).toBe("denied");
      const again = await emit(knocker, "knock:request", { groupId: room.id, displayName: "Kim" });
      expect(again.ok).toBe(false);
      expect(again.status).toBe(429);

      // Someone else knocks and is admitted: a pass, never the code.
      const guest = await open();
      const guestKnock = await emit(guest, "knock:request", { groupId: room.id, displayName: "Guest" });
      const admitted = next<Record<string, any>>(guest, "knock:resolved");
      expect((await emit(host, "knock:respond", { knockId: guestKnock.knockId, admit: true })).ok).toBe(true);
      const outcome = await admitted;
      expect(outcome.status).toBe("admitted");
      expect(typeof outcome.admission).toBe("string");
      expect(JSON.stringify(outcome)).not.toContain("master");

      // The pass gets them in without a code, exactly once.
      const roomSocket = await open();
      expect((await knockJoin(roomSocket, "Guest", { admission: outcome.admission })).ok).toBe(true);
      const replay = await open();
      expect((await knockJoin(replay, "Copycat", { admission: outcome.admission })).ok).toBe(false);

      // A knock answered twice: the second answer finds nothing.
      expect((await emit(host, "knock:respond", { knockId: guestKnock.knockId, admit: true })).ok).toBe(false);

      // Strangers cannot answer knocks.
      const outsider = await open();
      const third = await open();
      const thirdKnock = await emit(third, "knock:request", { groupId: room.id, displayName: "Third" });
      expect((await emit(outsider, "knock:respond", { knockId: thirdKnock.knockId, admit: true })).ok).toBe(false);

      // Closing the tab withdraws the knock for everyone inside.
      const removed = next<Record<string, unknown>>(host, "knock:removed");
      third.close();
      expect((await removed).knockId).toBe(thirdKnock.knockId);

      // Unanswered knocks expire.
      const slow = await open();
      const expired = next<Record<string, unknown>>(slow, "knock:resolved");
      await emit(slow, "knock:request", { groupId: room.id, displayName: "Slow" });
      expect((await expired).status).toBe("timeout");

      // The waiting line is capped.
      const crowd = await Promise.all(Array.from({ length: 6 }, () => open()));
      const answers = [];
      for (const [i, sock] of crowd.entries()) answers.push(await emit(sock, "knock:request", { groupId: room.id, displayName: `P${i}` }));
      expect(answers.filter((a) => a.ok)).toHaveLength(5);
    } finally {
      local.forEach((sock) => sock.close());
      await knockServer.close();
    }
  });
});
