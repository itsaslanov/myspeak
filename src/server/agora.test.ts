import { describe, expect, it } from "vitest";
import { issueAgoraToken, parseAgoraUid } from "./agora.ts";
import type { AgoraTokenDeps } from "./agora.ts";
import { createJoinTickets } from "./joinTicket.ts";
import type { Group } from "./types.ts";

function makeGroup(id: string, passcode = ""): Group {
  return {
    id,
    name: id,
    channelName: `myspeak-${id}`,
    maxUsers: 10,
    passcode,
    createdAt: new Date().toISOString(),
    order: 1,
    participants: new Map()
  };
}

const groups = new Map([
  ["open", makeGroup("open")],
  ["locked", makeGroup("locked", "scrypt$hash-placeholder")]
]);

function deps(overrides: Partial<AgoraTokenDeps> = {}): AgoraTokenDeps {
  return {
    appId: "0123456789abcdef0123456789abcdef",
    appCertificate: "fedcba9876543210fedcba9876543210",
    expireSeconds: 3600,
    getGroup: (id) => groups.get(id),
    tickets: createJoinTickets("t".repeat(40)),
    ...overrides
  };
}

describe("parseAgoraUid", () => {
  it("accepts unsigned 32-bit integers above zero", () => {
    expect(parseAgoraUid(1)).toBe(1);
    expect(parseAgoraUid("42")).toBe(42);
    expect(parseAgoraUid(0xffffffff)).toBe(0xffffffff);
  });

  it("rejects anything else", () => {
    for (const value of [0, -1, 1.5, 2 ** 32, "abc", null, undefined, {}]) {
      expect(parseAgoraUid(value)).toBeNull();
    }
  });
});

describe("issueAgoraToken", () => {
  it("issues a token for an open group with a valid ticket", () => {
    const d = deps();
    const ticket = d.tickets.sign("open", 1234);
    const result = issueAgoraToken({ groupId: "open", uid: 1234, ticket }, d);
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ channelName: "myspeak-open", uid: 1234, tokenRequired: true, expiresIn: 3600 });
    expect(typeof result.body.token).toBe("string");
  });

  it("returns a null token when no certificate is configured", () => {
    const d = deps({ appCertificate: "" });
    const ticket = d.tickets.sign("open", 1234);
    const result = issueAgoraToken({ groupId: "open", uid: 1234, ticket }, d);
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ token: null, tokenRequired: false, expiresIn: null });
  });

  it("rejects an arbitrary channel name without a group", () => {
    expect(issueAgoraToken({ channelName: "anything", uid: 1234 }, deps()).status).toBe(404);
    expect(issueAgoraToken({ groupId: "missing", uid: 1234 }, deps()).status).toBe(404);
  });

  it("rejects a channel name that is not the group's", () => {
    const d = deps();
    const ticket = d.tickets.sign("open", 1234);
    expect(issueAgoraToken({ groupId: "open", channelName: "other", uid: 1234, ticket }, d).status).toBe(400);
    expect(issueAgoraToken({ groupId: "open", channelName: "myspeak-open", uid: 1234, ticket }, d).status).toBe(200);
  });

  it("rejects an invalid uid instead of inventing one", () => {
    expect(issueAgoraToken({ groupId: "open" }, deps()).status).toBe(400);
    expect(issueAgoraToken({ groupId: "open", uid: -5 }, deps()).status).toBe(400);
  });

  it("refuses an open group without a join ticket", () => {
    expect(issueAgoraToken({ groupId: "open", uid: 1234 }, deps()).status).toBe(403);
  });

  it("refuses a passcode group without a join ticket", () => {
    expect(issueAgoraToken({ groupId: "locked", uid: 1234 }, deps()).status).toBe(403);
    expect(issueAgoraToken({ groupId: "locked", uid: 1234, ticket: "forged.ticket" }, deps()).status).toBe(403);
  });

  it("issues a token for a passcode group with a valid ticket", () => {
    const d = deps();
    const ticket = d.tickets.sign("locked", 1234);
    expect(issueAgoraToken({ groupId: "locked", uid: 1234, ticket }, d).status).toBe(200);
  });

  it("rejects a ticket for another group or another uid", () => {
    const d = deps();
    expect(issueAgoraToken({ groupId: "locked", uid: 1234, ticket: d.tickets.sign("open", 1234) }, d).status).toBe(403);
    expect(issueAgoraToken({ groupId: "locked", uid: 1234, ticket: d.tickets.sign("locked", 99) }, d).status).toBe(403);
  });

  it("rejects a ticket signed with another secret", () => {
    const foreign = createJoinTickets("other-secret").sign("locked", 1234);
    expect(issueAgoraToken({ groupId: "locked", uid: 1234, ticket: foreign }, deps()).status).toBe(403);
  });

  it("fails clearly when Agora is not configured", () => {
    expect(issueAgoraToken({ groupId: "open", uid: 1 }, deps({ appId: "" })).status).toBe(400);
  });
});

describe("join tickets", () => {
  it("expire", () => {
    let now = 1_000_000;
    const tickets = createJoinTickets("t".repeat(40), { ttlMs: 1000, now: () => now });
    const ticket = tickets.sign("locked", 5);
    expect(tickets.verify(ticket, "locked", 5)).toBe(true);
    now += 1001;
    expect(tickets.verify(ticket, "locked", 5)).toBe(false);
  });

  it("without a uid are valid for any uid in that group", () => {
    const tickets = createJoinTickets("t".repeat(40));
    const ticket = tickets.sign("locked");
    expect(tickets.verify(ticket, "locked", 5)).toBe(true);
    expect(tickets.verify(ticket, "open", 5)).toBe(false);
  });

  it("reject a tampered payload", () => {
    const tickets = createJoinTickets("t".repeat(40));
    const [, signature] = tickets.sign("open").split(".");
    const forgedPayload = Buffer.from(JSON.stringify({ gid: "locked", uid: null, exp: Date.now() + 60_000 })).toString(
      "base64url"
    );
    expect(tickets.verify(`${forgedPayload}.${signature}`, "locked", 5)).toBe(false);
  });
});
