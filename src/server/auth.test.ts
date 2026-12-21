import { describe, expect, it, vi } from "vitest";
import { createAdminAuth, hashPassword, verifyPassword } from "./auth.ts";
import type { AdminStore } from "./auth.ts";

const SECRET = "a".repeat(48);

function memoryStore(initial: Record<string, string> = {}): AdminStore & { rows: Record<string, string> } {
  const rows = { ...initial };
  return {
    rows,
    async getAdminPasswordHash(username) {
      return rows[username] ?? null;
    },
    async saveAdminCredentials(username, password) {
      rows[username] = hashPassword(password);
      return true;
    }
  };
}

describe("admin passwords", () => {
  it("round-trips through scrypt", () => {
    const stored = hashPassword("hunter2");
    expect(verifyPassword("hunter2", stored)).toBe(true);
    expect(verifyPassword("hunter3", stored)).toBe(false);
  });

  it("rejects a plain-text value posing as a hash", () => {
    expect(verifyPassword("hunter2", "hunter2")).toBe(false);
    expect(verifyPassword("hunter2", "")).toBe(false);
    expect(verifyPassword("hunter2", null)).toBe(false);
  });
});

describe("createAdminAuth", () => {
  it("refuses to run without a secret", () => {
    expect(() => createAdminAuth({ secret: "", envUser: "", envPassword: "", store: null })).toThrow();
  });

  it("accepts the env admin and nothing else", async () => {
    const auth = createAdminAuth({ secret: SECRET, envUser: "owner", envPassword: "pw", store: null });
    expect(await auth.validateLogin("owner", "pw")).toBe(true);
    expect(await auth.validateLogin("owner", "wrong")).toBe(false);
    expect(await auth.validateLogin("admin", "1234")).toBe(false);
    expect(await auth.validateLogin("", "")).toBe(false);
  });

  it("has no login at all when env credentials and store are missing", async () => {
    const auth = createAdminAuth({ secret: SECRET, envUser: "", envPassword: "", store: null });
    expect(await auth.validateLogin("admin", "1234")).toBe(false);
    expect(await auth.validateLogin("", "")).toBe(false);
  });

  it("accepts a stored hashed admin", async () => {
    const store = memoryStore({ alice: hashPassword("pw") });
    const auth = createAdminAuth({ secret: SECRET, envUser: "", envPassword: "", store });
    expect(await auth.validateLogin("alice", "pw")).toBe(true);
    expect(await auth.validateLogin("alice", "nope")).toBe(false);
  });

  it("does not create an account when the admin table is empty", async () => {
    const store = memoryStore();
    const save = vi.spyOn(store, "saveAdminCredentials");
    const auth = createAdminAuth({ secret: SECRET, envUser: "", envPassword: "", store });
    expect(await auth.validateLogin("intruder", "anything")).toBe(false);
    expect(save).not.toHaveBeenCalled();
    expect(store.rows).toEqual({});
  });

  it("does not accept a plain-text password stored in place of a hash", async () => {
    const store = memoryStore({ alice: "pw" });
    const auth = createAdminAuth({ secret: SECRET, envUser: "", envPassword: "", store });
    expect(await auth.validateLogin("alice", "pw")).toBe(false);
  });

  it("issues sessions that verify, and only the newest one", () => {
    const auth = createAdminAuth({ secret: SECRET, envUser: "owner", envPassword: "pw", store: null });
    const first = auth.signSession("owner");
    expect(auth.verifySession(first)?.sub).toBe("owner");

    const second = auth.signSession("owner");
    expect(auth.verifySession(second)?.sub).toBe("owner");
    expect(auth.verifySession(first)).toBeNull();
  });

  it("rejects forged, foreign and expired sessions", () => {
    let now = 1_000_000;
    const auth = createAdminAuth({ secret: SECRET, envUser: "o", envPassword: "p", store: null, now: () => now });
    const other = createAdminAuth({ secret: "b".repeat(48), envUser: "o", envPassword: "p", store: null });

    const token = auth.signSession("o");
    expect(auth.verifySession(other.signSession("o"))).toBeNull();
    expect(auth.verifySession(`${token}x`)).toBeNull();
    expect(auth.verifySession("not-a-token")).toBeNull();

    now += 24 * 60 * 60 * 1000 + 1;
    expect(auth.verifySession(token)).toBeNull();
  });

  it("guards routes with requireAdmin", () => {
    const auth = createAdminAuth({ secret: SECRET, envUser: "o", envPassword: "p", store: null });
    const token = auth.signSession("o");
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn(), locals: {} as Record<string, unknown> };
    const next = vi.fn();

    auth.requireAdmin({ headers: { authorization: `Bearer ${token}` } } as never, res as never, next);
    expect(next).toHaveBeenCalledOnce();
    expect((res.locals.admin as { sub: string }).sub).toBe("o");

    next.mockClear();
    auth.requireAdmin({ headers: {} } as never, res as never, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(401);
  });
});
