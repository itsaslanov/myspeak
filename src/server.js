import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import cors from "cors";
import dotenv from "dotenv";
import express from "express";
import helmet from "helmet";
import { Server } from "socket.io";
import { createClient } from "@supabase/supabase-js";
import agoraToken from "agora-token";

dotenv.config();

const { RtcRole, RtcTokenBuilder } = agoraToken;

const app = express();
const server = http.createServer(app);
const port = Number(process.env.PORT || 4005);
const isProduction = process.env.NODE_ENV === "production";

/**
 * CLIENT_ORIGIN is a comma-separated list of frontend origins allowed by CORS
 * and Socket.IO. "*" is honoured only outside production.
 */
const allowedOrigins = String(process.env.CLIENT_ORIGIN || "http://localhost:5173")
  .split(",")
  .map((origin) => origin.trim().replace(/\/+$/, ""))
  .filter(Boolean);

let corsOrigin = allowedOrigins;
if (allowedOrigins.includes("*")) {
  if (isProduction) {
    console.warn(
      "WARNING: CLIENT_ORIGIN='*' is ignored in production. Set it to your frontend URL(s); " +
        "cross-origin requests from other origins are refused."
    );
    corsOrigin = allowedOrigins.filter((origin) => origin !== "*");
  } else {
    corsOrigin = true;
  }
}

/**
 * Number of reverse proxies in front of the server (Railway, Render, nginx...).
 * Needed so rate limits key on the real client IP, not the proxy's. Defaults
 * to 1 in production and 0 otherwise.
 */
const trustProxyEnv = Number.parseInt(process.env.TRUST_PROXY ?? "", 10);
const trustProxyHops = Number.isInteger(trustProxyEnv) && trustProxyEnv >= 0
  ? trustProxyEnv
  : isProduction ? 1 : 0;

const REQUIRED_SECRETS = ["ADMIN_USER", "ADMIN_PASSWORD", "ADMIN_TOKEN_SECRET"];
const missingSecrets = REQUIRED_SECRETS.filter((key) => !process.env[key]);

if (isProduction && missingSecrets.length > 0) {
  console.error(
    `FATAL: missing required environment variables: ${missingSecrets.join(", ")}. ` +
      "Refusing to start in production without them."
  );
  process.exit(1);
}

const envAdminUser = process.env.ADMIN_USER || "";
const envAdminPassword = process.env.ADMIN_PASSWORD || "";
const envAdminCredentialsLoaded = Boolean(envAdminUser && envAdminPassword);

if (!envAdminCredentialsLoaded) {
  console.warn("WARNING: ADMIN_USER / ADMIN_PASSWORD are not set. The env admin login is disabled.");
}

let adminSecret = process.env.ADMIN_TOKEN_SECRET || "";
if (!adminSecret) {
  adminSecret = crypto.randomBytes(32).toString("hex");
  console.warn(
    "WARNING: ADMIN_TOKEN_SECRET is not set. Using a random secret for this process only; " +
      "admin sessions will not survive a restart."
  );
}
const agoraAppId = process.env.AGORA_APP_ID || "";
const agoraAppCertificate = process.env.AGORA_APP_CERTIFICATE || "";
const agoraTokenExpireSeconds = Number(process.env.AGORA_TOKEN_EXPIRE_SECONDS);
const safeAgoraTokenExpireSeconds =
  Number.isFinite(agoraTokenExpireSeconds) && agoraTokenExpireSeconds > 0
    ? agoraTokenExpireSeconds
    : 3600;

const supabaseUrl = process.env.SUPABASE_URL || "";
const supabaseServiceRoleKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "";
const supabaseTable = process.env.SUPABASE_TABLE || "MySpeak";
const supabaseAdminTable = process.env.SUPABASE_ADMIN_TABLE || "admin_auth";
const supabaseChatTable = process.env.SUPABASE_CHAT_TABLE || "MySpeakChat";

const supabase =
  supabaseUrl && supabaseServiceRoleKey
    ? createClient(supabaseUrl, supabaseServiceRoleKey)
    : null;

let activeAdminSessionId = null;

const groups = new Map();
const sockets = new Map();
const chatMessages = new Map();

app.set("trust proxy", trustProxyHops);
app.use(
  helmet({
    // The SPA loads Agora (many regional hosts), Google Fonts and the Buy Me a
    // Coffee widget; a CSP would need an allow-list maintained alongside them.
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
    referrerPolicy: { policy: "strict-origin-when-cross-origin" }
  })
);
app.use(cors({ origin: corsOrigin, credentials: true }));
app.use(express.json({ limit: "64kb" }));

const io = new Server(server, {
  cors: {
    origin: corsOrigin,
    credentials: true
  }
});

function createId(prefix) {
  if (supabase) {
    return `${Date.now().toString().slice(-12)}${Math.floor(Math.random() * 1000)
      .toString()
      .padStart(3, "0")}`;
  }

  return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
}

function normalizeGroupName(name) {
  return String(name || "").trim().replace(/\s+/g, " ").slice(0, 50);
}

function createChannelName(name) {
  const slug = normalizeGroupName(name)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36);

  return `myspeak-${slug || "room"}-${Date.now().toString(36)}`.slice(0, 63);
}

function normalizePasscode(passcode) {
  const raw = String(passcode || "").trim();
  if (!raw) return "";
  return raw.slice(0, 20);
}

/**
 * Stable identity for one browser (shared across its tabs). Used to keep a
 * single active presence per person inside a room. Optional: older clients
 * that don't send one still work, they just fall back to per-socket presence.
 */
function normalizeClientId(clientId) {
  const raw = String(clientId || "").trim();
  if (!raw) return "";
  return raw.slice(0, 8);
}

/** `passcodeHash` must already be hashed (see preparePasscode) or "". */
function createGroup({ name, maxUsers, passcodeHash }) {
  const id = createId("grp");
  const maxOrder = Array.from(groups.values()).reduce((max, g) => Math.max(max, g.order || 0), 0);
  const group = {
    id,
    name: normalizeGroupName(name),
    channelName: createChannelName(name),
    maxUsers: Math.min(Math.max(Number(maxUsers) || 30, 2), 200),
    passcode: passcodeHash || "",
    createdAt: new Date().toISOString(),
    order: maxOrder + 1,
    participants: new Map()
  };

  groups.set(id, group);
  return group;
}

function serializeParticipant(participant) {
  // Sent to every client, so it must never leak the private clientId that is
  // used to enforce one presence per person (leaking it would let someone
  // impersonate another participant and evict them).
  return {
    socketId: participant.socketId,
    uid: participant.uid,
    displayName: participant.displayName,
    avatar: participant.avatar,
    admin: !!participant.admin,
    micMuted: !!participant.micMuted,
    joinedAt: participant.joinedAt
  };
}

function serializeGroup(group) {
  const participants = Array.from(group.participants.values())
    .sort((a, b) => a.joinedAt.localeCompare(b.joinedAt))
    .map(serializeParticipant);

  return {
    id: group.id,
    name: group.name,
    channelName: group.channelName,
    maxUsers: group.maxUsers,
    hasPasscode: Boolean(group.passcode),
    createdAt: group.createdAt,
    order: group.order ?? 0,
    count: participants.length,
    isFull: participants.length >= group.maxUsers,
    participants
  };
}

function serializeGroups() {
  return Array.from(groups.values())
    .map(serializeGroup)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.createdAt.localeCompare(b.createdAt));
}

function broadcastGroups() {
  io.emit("groups:update", serializeGroups());
}

async function loadGroupsFromStore() {
  if (!supabase) {
    return;
  }

  const { data, error } = await supabase
    .from(supabaseTable)
    .select("*")
    .order("createdat", { ascending: true });

  if (error) {
    console.error("Supabase load groups error:", error.message || error);
    return;
  }

  groups.clear();
  for (const row of data || []) {
    if (!row?.name || !row?.channelname) {
      continue;
    }

    const groupId = row.id?.toString?.() ?? String(row.id);
    groups.set(groupId, {
      id: groupId,
      name: row.name,
      channelName: row.channelName || row.channelname || "",
      maxUsers: Number(row.maxUsers ?? row.maxusers) || 30,
      passcode: row.passcode || "",
      createdAt: row.createdAt || row.createdat || new Date().toISOString(),
      order: Number(row.order ?? row.sort_order ?? 0),
      participants: new Map()
    });
  }
  console.log(`Loaded ${groups.size} groups from Supabase.`);
}

async function persistGroup(group) {
  if (!supabase) {
    return;
  }

  const numericId = Number(group.id);
  const payload = {
    id: Number.isFinite(numericId) ? numericId : group.id,
    name: group.name,
    channelname: group.channelName,
    maxusers: group.maxUsers,
    passcode: group.passcode || "",
    createdat: group.createdAt,
    "order": group.order ?? 0
  };

  const { error } = await supabase.from(supabaseTable).upsert([payload]);

  if (error) {
    console.error("Supabase persist group error:", error.message || error);
    console.error("Group table:", supabaseTable, "groupId:", group.id);
  } else {
    console.log(`Supabase persisted group: ${group.name} (${group.id})`);
  }
}

async function updateGroupRecord(groupId, updates) {
  if (!supabase) {
    return;
  }

  const numericId = Number(groupId);
  const targetId = Number.isFinite(numericId) ? numericId : groupId;
  const { error } = await supabase.from(supabaseTable).update(updates).eq("id", targetId);

  if (error) {
    console.error("Supabase update group error:", error.message || error);
  }
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64);
  return `${salt}:${derived.toString("hex")}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== "string") {
    return false;
  }

  const [salt, key] = storedHash.split(":");
  if (!salt || !key) {
    return false;
  }

  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  const derivedBuffer = Buffer.from(derived, "hex");
  const keyBuffer = Buffer.from(key, "hex");

  if (derivedBuffer.length !== keyBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(derivedBuffer, keyBuffer);
}

async function getSupabaseAdminRow(username) {
  if (!supabase || !username) {
    return null;
  }

  const { data, error } = await supabase
    .from(supabaseAdminTable)
    .select("admin_user,password_hash")
    .eq("admin_user", username)
    .maybeSingle();

  if (error) {
    console.error("Supabase admin lookup error:", error.message || error);
    return null;
  }

  if (!data?.admin_user || !data.password_hash) {
    return null;
  }

  return {
    user: String(data.admin_user),
    passwordHash: String(data.password_hash)
  };
}

async function saveAdminCredentials(username, password) {
  if (!supabase || !username || !password) {
    return false;
  }

  const payload = {
    admin_user: username,
    password_hash: hashPassword(password)
  };

  const { error } = await supabase
    .from(supabaseAdminTable)
    .upsert([payload], { onConflict: "admin_user" });

  if (error) {
    console.error("Supabase admin save error:", error.message || error);
    return false;
  }

  return true;
}

async function countAdminRows() {
  if (!supabase) return 0;
  const { count, error } = await supabase
    .from(supabaseAdminTable)
    .select("admin_user", { count: "exact", head: true });
  if (error) return 0;
  return count || 0;
}

async function validateAdminLogin(username, password) {
  if (!username || !password) {
    return false;
  }

  if (supabase) {
    const row = await getSupabaseAdminRow(username);
    if (row && verifyPassword(password, row.passwordHash)) {
      return true;
    }

    if (!row) {
      const adminCount = await countAdminRows();
      if (adminCount === 0) {
        await saveAdminCredentials(username, password);
        return true;
      }
    }
  }

  if (
    envAdminCredentialsLoaded &&
    safeEqual(username, envAdminUser) &&
    safeEqual(password, envAdminPassword)
  ) {
    return true;
  }

  return false;
}

/** Constant-time string comparison that does not leak length via early exit. */
function safeEqual(a, b) {
  const left = crypto.createHash("sha256").update(String(a)).digest();
  const right = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(left, right);
}

async function deleteGroupRecord(groupId) {
  if (!supabase) {
    return;
  }

  const numericId = Number(groupId);
  const targetId = Number.isFinite(numericId) ? numericId : groupId;
  const { error } = await supabase.from(supabaseTable).delete().eq("id", targetId);

  if (error) {
    console.error("Supabase delete group error:", error.message || error);
  }
}

/**
 * Loads one room's chat into the in-memory buffer. Called lazily per room on
 * the first chat:history request for it, rather than preloading every room at
 * boot. With unlimited history, preloading everything would hold the entire
 * database in RAM forever; this keeps only the rooms people actually use.
 */
async function loadChatForGroup(groupId) {
  if (!supabase) return [];
  if (!chatMessages.has(groupId)) chatMessages.set(groupId, []);

  // PostgREST caps a single response at db-max-rows (1000 by default) even
  // without an explicit .limit(), so page through with .range() to get the
  // room's full history instead of silently losing the oldest messages.
  const PAGE = 1000;
  const rows = [];
  let offset = 0;
  let truncated = false;

  try {
    for (;;) {
      const { data, error } = await supabase
        .from(supabaseChatTable)
        .select("*")
        .eq("group_id", groupId)
        .order("timestamp", { ascending: false })
        .range(offset, offset + PAGE - 1);

      if (error) {
        console.error("Supabase load chat error:", error.message || error);
        console.error(
          `Chat history will NOT persist while this is failing. Table: ${supabaseChatTable}. Code: ${error.code || "n/a"}. Hint: ${error.hint || "n/a"}`
        );
        return chatMessages.get(groupId) || [];
      }

      rows.push(...(data || []));
      if (!data || data.length < PAGE) break;
      offset += PAGE;
    }
  } catch (err) {
    console.error("Supabase load chat paging error:", err?.message || err);
    truncated = true;
  }

  chatMessages.set(groupId, rows.map((row) => ({
    id: String(row.id || ""),
    displayName: row.display_name || "",
    text: row.text || "",
    timestamp: row.timestamp || new Date().toISOString(),
    system: !!row.system,
    type: row.type || undefined
  })));

  // Rows came back newest-first; keep the buffer chronological.
  chatMessages.get(groupId).sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );
  if (truncated) {
    console.warn(`chat:history for group ${groupId} returned partial data after a paging error.`);
  }
  return chatMessages.get(groupId);
}

async function persistChatMessage(groupId, msg) {
  if (!supabase) return false;

  const row = {
    id: msg.id,
    group_id: groupId,
    display_name: msg.displayName,
    text: msg.text,
    timestamp: msg.timestamp,
    system: !!msg.system,
    type: msg.type || null
  };

  const { error } = await supabase.from(supabaseChatTable).upsert([row], { onConflict: "id" });

  if (error) {
    console.error("Supabase persist chat error:", error.message || error);
    console.error("Chat table:", supabaseChatTable, "groupId:", groupId);
    console.error("Failed row:", JSON.stringify(row));
    console.error("Code:", error.code || "n/a", "| Details:", JSON.stringify(error.details || null), "| Hint:", error.hint || "n/a");
    return false;
  }
  return true;
}

async function deleteChatForGroup(groupId) {
  if (!supabase) return;

  const { error } = await supabase.from(supabaseChatTable).delete().eq("group_id", groupId);
  if (error) {
    console.error("Supabase delete chat error:", error.message || error);
  }
}

function signAdminSession(username) {
  activeAdminSessionId = crypto.randomUUID();
  const payload = Buffer.from(
    JSON.stringify({
      sub: username,
      role: "admin",
      sid: activeAdminSessionId,
      exp: Date.now() + 24 * 60 * 60 * 1000
    })
  ).toString("base64url");
  const signature = crypto.createHmac("sha256", adminSecret).update(payload).digest("base64url");

  return `${payload}.${signature}`;
}

function verifyAdminSession(token) {
  if (!token || !token.includes(".")) {
    return null;
  }

  const [payload, signature] = token.split(".");
  const expected = crypto.createHmac("sha256", adminSecret).update(payload).digest("base64url");
  const signatureBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);

  if (
    signatureBuffer.length !== expectedBuffer.length ||
    !crypto.timingSafeEqual(signatureBuffer, expectedBuffer)
  ) {
    return null;
  }

  try {
    const session = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (session.role !== "admin" || session.sid !== activeAdminSessionId || Date.now() > session.exp) {
      return null;
    }
    return session;
  } catch {
    return null;
  }
}

/*
 * Join tickets prove that the holder passed the passcode check for one group.
 * They are short-lived, HMAC-signed with a key derived from the admin secret,
 * and optionally bound to the Agora uid the caller will use.
 */
const JOIN_TICKET_TTL_MS = 5 * 60 * 1000;
const joinTicketKey = crypto.createHmac("sha256", adminSecret).update("myspeak:join-ticket").digest();

function signJoinTicket(groupId, uid) {
  const payload = Buffer.from(
    JSON.stringify({
      gid: String(groupId),
      uid: Number.isInteger(uid) ? uid : null,
      exp: Date.now() + JOIN_TICKET_TTL_MS
    })
  ).toString("base64url");
  const signature = crypto.createHmac("sha256", joinTicketKey).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

function verifyJoinTicket(ticket, groupId, uid) {
  if (typeof ticket !== "string" || !ticket.includes(".")) {
    return false;
  }

  const [payload, signature] = ticket.split(".");
  const expected = crypto.createHmac("sha256", joinTicketKey).update(payload).digest("base64url");
  const signatureBuffer = Buffer.from(signature || "");
  const expectedBuffer = Buffer.from(expected);
  if (
    signatureBuffer.length !== expectedBuffer.length ||
    !crypto.timingSafeEqual(signatureBuffer, expectedBuffer)
  ) {
    return false;
  }

  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (claims.gid !== String(groupId)) return false;
    if (typeof claims.exp !== "number" || Date.now() > claims.exp) return false;
    if (claims.uid !== null && claims.uid !== uid) return false;
    return true;
  } catch {
    return false;
  }
}

/** Agora uids are unsigned 32-bit integers; 0 means "assign one for me". */
function parseAgoraUid(value) {
  const uid = Number(value);
  return Number.isInteger(uid) && uid >= 1 && uid <= 0xffffffff ? uid : null;
}

/**
 * Fixed-window in-memory rate limiter. Each key gets `max` hits per
 * `windowMs`; expired windows are swept periodically.
 */
function createRateLimiter({ windowMs, max }) {
  const windows = new Map();

  const sweeper = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of windows) {
      if (entry.resetAt <= now) windows.delete(key);
    }
  }, Math.max(windowMs, 60_000));
  sweeper.unref?.();

  function current(key, now) {
    let entry = windows.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      windows.set(key, entry);
    }
    return entry;
  }

  function status(entry, now) {
    return {
      allowed: entry.count <= max,
      retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000))
    };
  }

  return {
    /** Records one hit and reports whether it is within the limit. */
    hit(key) {
      const now = Date.now();
      const entry = current(key, now);
      entry.count += 1;
      return status(entry, now);
    },
    /** Reports whether the next hit would be allowed, without recording it. */
    check(key) {
      const now = Date.now();
      const entry = current(key, now);
      return { ...status(entry, now), allowed: entry.count < max };
    },
    reset(key) {
      windows.delete(key);
    }
  };
}

function rateLimit(limiter, message) {
  return (req, res, next) => {
    const result = limiter.hit(req.ip || "unknown");
    if (!result.allowed) {
      res.set("Retry-After", String(result.retryAfterSec));
      return res.status(429).json({ error: message, retryAfter: result.retryAfterSec });
    }
    return next();
  };
}

const agoraTokenLimiter = createRateLimiter({ windowMs: 60_000, max: 30 });
const adminLoginLimiter = createRateLimiter({ windowMs: 15 * 60_000, max: 10 });
// Counts wrong passcodes only, per client IP across all rooms.
const passcodeLimiter = createRateLimiter({ windowMs: 10 * 60_000, max: 10 });

/**
 * Client IP for a Socket.IO connection, resolved the same way Express resolves
 * req.ip with a numeric "trust proxy" setting.
 */
function socketClientIp(socket) {
  const request = socket.request;
  const remote = request?.socket?.remoteAddress || socket.handshake?.address || "unknown";
  if (!trustProxyHops) return remote;
  const forwarded = String(request?.headers?.["x-forwarded-for"] || "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .reverse();
  const addresses = [remote, ...forwarded];
  return addresses[Math.min(trustProxyHops, addresses.length - 1)];
}

/*
 * Room passcodes are stored as "scrypt$<salt hex>$<key hex>". Values that do
 * not match that shape are legacy plain text (at most 20 characters, so they
 * can never be mistaken for a hash) and are re-hashed on the next successful
 * verify or the next time an admin sets the passcode.
 */
const PASSCODE_HASH_PATTERN = /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{64}$/;
const PASSCODE_KEY_LENGTH = 32;

function scryptAsync(secret, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(secret, salt, PASSCODE_KEY_LENGTH, (error, key) => (error ? reject(error) : resolve(key)));
  });
}

function isHashedPasscode(stored) {
  return typeof stored === "string" && PASSCODE_HASH_PATTERN.test(stored);
}

async function hashPasscode(passcode) {
  const salt = crypto.randomBytes(16).toString("hex");
  const key = await scryptAsync(String(passcode), salt);
  return `scrypt$${salt}$${key.toString("hex")}`;
}

/** Returns { ok, needsRehash }. Comparison is constant-time in both formats. */
async function verifyPasscode(passcode, stored) {
  if (!stored) return { ok: false, needsRehash: false };

  if (isHashedPasscode(stored)) {
    const [, salt, keyHex] = stored.split("$");
    const derived = await scryptAsync(String(passcode), salt);
    return { ok: crypto.timingSafeEqual(derived, Buffer.from(keyHex, "hex")), needsRehash: false };
  }

  const ok = safeEqual(passcode, stored);
  return { ok, needsRehash: ok };
}

/** Normalises and hashes an admin-supplied passcode; "" means no passcode. */
async function preparePasscode(passcode) {
  const normalized = normalizePasscode(passcode);
  return normalized ? hashPasscode(normalized) : "";
}

/**
 * Verifies a passcode for a socket, applying the wrong-passcode rate limit and
 * migrating a legacy plain-text value. Returns null on success, otherwise the
 * reply to send.
 */
async function checkGroupPasscode(socket, group, passcode) {
  if (!group.passcode) return null;

  const ip = socketClientIp(socket);
  const limit = passcodeLimiter.check(ip);
  if (!limit.allowed) return passcodeLimitReply(limit);

  const stored = group.passcode;
  const result = await verifyPasscode(passcode, stored);
  if (!result.ok) {
    passcodeLimiter.hit(ip);
    return { ok: false, error: "Wrong passcode." };
  }

  if (result.needsRehash) {
    const hashed = await hashPasscode(stored);
    // Skip if an admin changed the passcode while we were hashing.
    if (group.passcode === stored) {
      group.passcode = hashed;
      await updateGroupRecord(group.id, { passcode: hashed });
    }
  }

  return null;
}

function passcodeLimitReply(result) {
  return {
    ok: false,
    status: 429,
    error: `Too many wrong passcodes. Try again in ${result.retryAfterSec}s.`,
    retryAfter: result.retryAfterSec
  };
}

function requireAdmin(req, res, next) {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, "");
  const session = verifyAdminSession(token);

  if (!session) {
    return res.status(401).json({ error: "Admin sign in is required." });
  }

  req.admin = session;
  return next();
}

function leaveGroup(socket) {
  const active = sockets.get(socket.id);
  if (!active) {
    return;
  }

  const group = groups.get(active.groupId);
  if (group) {
    const participant = group.participants.get(socket.id);
    const displayName = participant?.displayName;
    group.participants.delete(socket.id);
    socket.leave(group.id);
    io.to(group.id).emit("presence:update", serializeGroup(group));

    if (displayName) {
      const sysMsg = {
        id: `${Date.now()}-sys`,
        displayName: "",
        text: `${displayName} left the group`,
        timestamp: new Date().toISOString(),
        system: true,
        type: "leave"
      };
      if (!chatMessages.has(group.id)) chatMessages.set(group.id, []);
      const roomMessages = chatMessages.get(group.id);
      roomMessages.push(sysMsg);
      persistChatMessage(group.id, sysMsg);
      io.to(group.id).emit("chat:message", sysMsg);
    }
  }

  sockets.delete(socket.id);
  broadcastGroups();
}

/**
 * Drops a single participant from a room without the "left the group" chatter.
 * When the same person rejoins (a second tab, a reload racing the old socket's
 * disconnect, or a reconnect), the stale session is evicted silently and the
 * newest connection takes over, so one person can never occupy two seats.
 */
function evictParticipant(group, targetSocketId) {
  const participant = group.participants.get(targetSocketId);
  if (!participant) {
    return false;
  }

  group.participants.delete(targetSocketId);
  sockets.delete(targetSocketId);

  const targetSocket = io.sockets.sockets.get(targetSocketId);
  if (targetSocket) {
    targetSocket.leave(group.id);
    targetSocket.emit("presence:replaced", { groupId: group.id });
  }
  return true;
}

/**
 * Removes every other presence in `group` that belongs to the same browser as
 * `clientId`. Returns how many stale sessions were evicted.
 */
function evictClientSessions(group, clientId, keepSocketId) {
  if (!clientId) {
    return 0;
  }

  let evicted = 0;
  for (const [socketId, participant] of Array.from(group.participants.entries())) {
    if (socketId === keepSocketId) continue;
    if (participant.clientId && participant.clientId === clientId) {
      if (evictParticipant(group, socketId)) evicted += 1;
    }
  }
  return evicted;
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

app.get("/api/config", (_req, res) => {
  res.json({
    agoraAppId,
    tokenEnabled: Boolean(agoraAppCertificate)
  });
});

app.get("/api/groups", (_req, res) => {
  res.json({ groups: serializeGroups() });
});

async function adminLogin(req, res) {
  const username = String(req.body?.username || "").trim();
  const password = String(req.body?.password || "");

  const valid = await validateAdminLogin(username, password);
  if (!valid) {
    return res.status(401).json({ error: "Wrong admin username or password." });
  }

  adminLoginLimiter.reset(req.ip || "unknown");

  res.json({
    token: signAdminSession(username),
    admin: { username }
  });
}

app.post(
  "/api/admin/login",
  rateLimit(adminLoginLimiter, "Too many sign-in attempts. Try again later."),
  adminLogin
);

app.get("/api/admin/me", requireAdmin, (req, res) => {
  res.json({ admin: { username: req.admin.sub } });
});

app.post("/api/admin/credentials", requireAdmin, async (req, res) => {
  if (!supabase) {
    return res.status(500).json({ error: "Supabase is not configured for admin credentials." });
  }

  const username = String(req.body?.username || "").trim();
  const password = String(req.body?.password || "");

  if (!username || !password) {
    return res.status(400).json({ error: "Admin username and password are required." });
  }

  const saved = await saveAdminCredentials(username, password);
  if (!saved) {
    return res.status(500).json({ error: "Unable to save admin credentials." });
  }

  res.json({ ok: true, admin: { username } });
});

app.post("/api/groups", requireAdmin, async (req, res) => {
  const name = normalizeGroupName(req.body?.name);

  if (name.length < 2) {
    return res.status(400).json({ error: "Group name must be at least 2 characters." });
  }

  const group = createGroup({
    name,
    maxUsers: req.body?.maxUsers,
    passcodeHash: await preparePasscode(req.body?.passcode)
  });

  await persistGroup(group);
  broadcastGroups();
  res.status(201).json({ group: serializeGroup(group) });
});

app.delete("/api/groups/:id", requireAdmin, async (req, res) => {
  const groupId = String(req.params.id);
  const group = groups.get(groupId);

  if (!group) {
    return res.status(404).json({ error: "Group not found." });
  }

  io.to(group.id).emit("group:deleted", { id: group.id });
  for (const socketId of group.participants.keys()) {
    sockets.delete(socketId);
  }
  io.in(group.id).socketsLeave(group.id);

  await deleteGroupRecord(group.id);
  await deleteChatForGroup(group.id);
  groups.delete(group.id);
  chatMessages.delete(group.id);
  broadcastGroups();
  res.json({ ok: true });
});

app.patch("/api/groups/:id", requireAdmin, async (req, res) => {
  const groupId = String(req.params.id);
  const group = groups.get(groupId);

  if (!group) {
    return res.status(404).json({ error: "Group not found." });
  }

  const updates = {};
  const supabaseUpdates = {};

  if (req.body?.name !== undefined) {
    const name = normalizeGroupName(req.body.name);
    if (name.length < 2) {
      return res.status(400).json({ error: "Group name must be at least 2 characters." });
    }
    group.name = name;
    updates.name = name;
    supabaseUpdates.name = name;
  }

  if (req.body?.maxUsers !== undefined) {
    const maxUsers = Math.min(Math.max(Number(req.body.maxUsers) || 2, 2), 200);
    group.maxUsers = maxUsers;
    updates.maxUsers = maxUsers;
    supabaseUpdates.maxusers = maxUsers;
  }

  if (req.body?.passcode !== undefined) {
    const passcode = await preparePasscode(req.body.passcode);
    group.passcode = passcode;
    supabaseUpdates.passcode = passcode;
  }

  if (Object.keys(supabaseUpdates).length > 0) {
    await updateGroupRecord(group.id, supabaseUpdates);
  }

  broadcastGroups();
  res.json({ ok: true, group: serializeGroup(group) });
});

app.put("/api/groups/reorder", requireAdmin, async (req, res) => {
  const { order } = req.body;
  if (!Array.isArray(order)) {
    return res.status(400).json({ error: "order must be an array of group IDs." });
  }

  const supabaseUpdates = [];
  for (let i = 0; i < order.length; i++) {
    const groupId = String(order[i]);
    const group = groups.get(groupId);
    if (group) {
      group.order = i;
      const numericId = Number(groupId);
      supabaseUpdates.push({
        id: Number.isFinite(numericId) ? numericId : groupId,
        order: i
      });
    }
  }

  if (supabaseUpdates.length > 0 && supabase) {
    for (const row of supabaseUpdates) {
      const { error } = await supabase.from(supabaseTable).update({ order: row.order }).eq("id", row.id);
      if (error) console.error("Supabase reorder error:", error.message || error);
    }
  }

  broadcastGroups();
  res.json({ ok: true });
});

function issueAgoraToken(req, res) {
  if (!agoraAppId) {
    return res.status(400).json({ error: "AGORA_APP_ID is not configured on the server." });
  }

  // Tokens are only ever issued for the channel of an existing group; the
  // caller cannot choose an arbitrary channel.
  const group = req.body?.groupId ? groups.get(String(req.body.groupId)) : null;
  if (!group) {
    return res.status(404).json({ error: "Group not found." });
  }

  const requestedChannel = req.body?.channelName;
  if (requestedChannel !== undefined && String(requestedChannel) !== group.channelName) {
    return res.status(400).json({ error: "Channel does not belong to this group." });
  }

  const uid = parseAgoraUid(req.body?.uid);
  if (uid === null) {
    return res.status(400).json({ error: "A valid uid (1 to 4294967295) is required." });
  }

  if (group.passcode && !verifyJoinTicket(req.body?.ticket, group.id, uid)) {
    return res.status(403).json({ error: "Join this room with its passcode first." });
  }

  const channelName = group.channelName;

  const token = agoraAppCertificate
    ? RtcTokenBuilder.buildTokenWithUid(
        agoraAppId,
        agoraAppCertificate,
        channelName,
        uid,
        RtcRole.PUBLISHER,
        safeAgoraTokenExpireSeconds,
        safeAgoraTokenExpireSeconds
      )
    : null;

  res.json({
    appId: agoraAppId,
    channelName,
    uid,
    token,
    expiresIn: token ? safeAgoraTokenExpireSeconds : null,
    tokenRequired: Boolean(agoraAppCertificate)
  });
}

app.post(
  "/api/agora/token",
  rateLimit(agoraTokenLimiter, "Too many voice token requests. Try again shortly."),
  issueAgoraToken
);

io.on("connection", (socket) => {
  socket.emit("groups:update", serializeGroups());

  socket.on("group:verify-passcode", async (payload, respond) => {
    const reply = typeof respond === "function" ? respond : () => {};
    const group = groups.get(String(payload?.groupId || ""));
    const passcode = String(payload?.passcode || "");

    if (!group) {
      return reply({ ok: false, error: "Group not found." });
    }

    const failure = await checkGroupPasscode(socket, group, passcode);
    if (failure) return reply(failure);

    return reply({ ok: true, ticket: signJoinTicket(group.id) });
  });

  socket.on("presence:join", async (payload, respond) => {
    const reply = typeof respond === "function" ? respond : () => {};
    const group = groups.get(String(payload?.groupId || ""));
    const displayName = String(payload?.displayName || "").trim().slice(0, 32);
    const uid = Number(payload?.uid);
    const passcode = String(payload?.passcode || "");
    const adminToken = String(payload?.adminToken || "");
    const avatar = String(payload?.avatar || "").slice(0, 32);
    const clientId = normalizeClientId(payload?.clientId);
    const micMuted = !!payload?.micMuted;
    const isAdmin = !!verifyAdminSession(adminToken);

    if (!group) {
      return reply({ ok: false, error: "Group not found." });
    }

    if (!displayName) {
      return reply({ ok: false, error: "Please enter your name first." });
    }

    const failure = await checkGroupPasscode(socket, group, passcode);
    if (failure) return reply(failure);
    // The room may have been deleted, or this socket disconnected, while the
    // passcode was being hashed.
    if (groups.get(group.id) !== group) {
      return reply({ ok: false, error: "Group not found." });
    }
    if (socket.disconnected) return;

    // One person, one seat. A user who opens the room link in a second tab (or
    // whose old socket is still lingering after a reload/reconnect) must not
    // appear as a second participant — otherwise they can talk to themselves.
    // The newest connection takes over: the previous session is evicted and
    // told it was replaced, and their own old seat does not count against the
    // room capacity.
    let ownSessions = 0;
    if (clientId) {
      for (const [socketId, participant] of group.participants) {
        if (socketId !== socket.id && participant.clientId === clientId) ownSessions += 1;
      }
    }
    const selfInGroup = group.participants.has(socket.id) ? 1 : 0;

    // Check capacity before leaving any current room, so a rejected join never
    // kicks a user out of the room they were already in.
    if (group.participants.size - ownSessions - selfInGroup >= group.maxUsers) {
      return reply({ ok: false, error: "This group is full." });
    }

    leaveGroup(socket);
    const replaced = evictClientSessions(group, clientId, socket.id) > 0;

    socket.join(group.id);
    group.participants.set(socket.id, {
      socketId: socket.id,
      uid,
      displayName,
      avatar,
      clientId,
      micMuted,
      admin: isAdmin,
      joinedAt: new Date().toISOString()
    });
    sockets.set(socket.id, { groupId: group.id });

    const serialized = serializeGroup(group);
    io.to(group.id).emit("presence:update", serialized);
    broadcastGroups();

    // A takeover by the same person isn't a real join, so don't announce it.
    if (!replaced) {
      const joinMsg = {
        id: `${Date.now()}-sys`,
        displayName: "",
        text: `${displayName} joined the group`,
        timestamp: new Date().toISOString(),
        system: true,
        type: "join"
      };
      if (!chatMessages.has(group.id)) chatMessages.set(group.id, []);
      const roomMessages = chatMessages.get(group.id);
      roomMessages.push(joinMsg);
      persistChatMessage(group.id, joinMsg);
      io.to(group.id).emit("chat:message", joinMsg);
    }

    // Proof for /api/agora/token that this caller passed the passcode check.
    const joinTicket = signJoinTicket(group.id, parseAgoraUid(uid) ?? undefined);
    return reply({ ok: true, group: serialized, joinTicket });
  });

  socket.on("presence:leave", (_payload, respond) => {
    leaveGroup(socket);
    if (typeof respond === "function") {
      respond({ ok: true });
    }
  });

  // Live mute state. Broadcast over the socket rather than relying on Agora so
  // it works even for people whose voice never connected (bad mic, denied
  // permission), and so others can see at a glance who is muted.
  socket.on("presence:mic", (payload) => {
    const active = sockets.get(socket.id);
    if (!active) return;

    const group = groups.get(active.groupId);
    if (!group) return;

    const participant = group.participants.get(socket.id);
    if (!participant) return;

    const muted = !!payload?.muted;
    if (participant.micMuted === muted) return;

    participant.micMuted = muted;
    io.to(group.id).emit("presence:update", serializeGroup(group));
    broadcastGroups();
  });

  socket.on("chat:history", async (payload, respond) => {
    const reply = typeof respond === "function" ? respond : () => {};
    const groupId = String(payload?.groupId || "");

    if (supabase) {
      // Full history, no cap. loadChatForGroup reads newest-first, stores the
      // room buffer chronologically, and returns the previous buffer on error
      // so a database blip degrades gracefully instead of wiping the room.
      const messages = await loadChatForGroup(groupId);
      console.log(`chat:history loaded ${messages.length} messages for group ${groupId}`);
      return reply({ ok: true, messages });
    }

    console.log(`chat:history fallback to memory for group ${groupId}, ${(chatMessages.get(groupId) || []).length} messages`);
    const messages = chatMessages.get(groupId) || [];
    return reply({ ok: true, messages });
  });

  socket.on("chat:send", (payload, respond) => {
    const reply = typeof respond === "function" ? respond : () => {};
    const active = sockets.get(socket.id);
    if (!active) return reply({ ok: false, error: "Join a room first." });

    const text = String(payload?.text || "").trim().slice(0, 500);
    if (!text) return reply({ ok: false, error: "Empty message." });

    const group = groups.get(active.groupId);
    if (!group) return reply({ ok: false, error: "Room not found." });

    const participant = group.participants.get(socket.id);
    if (!participant) return reply({ ok: false, error: "Not in this room." });

    const msg = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      displayName: participant.displayName,
      admin: !!participant.admin,
      text,
      timestamp: new Date().toISOString()
    };

    if (!chatMessages.has(group.id)) chatMessages.set(group.id, []);
    const roomMessages = chatMessages.get(group.id);
    roomMessages.push(msg);

    persistChatMessage(group.id, msg);
    io.to(group.id).emit("chat:message", msg);
    return reply({ ok: true });
  });

  socket.on("chat:typing", (payload) => {
    const active = sockets.get(socket.id);
    if (!active) return;
    const group = groups.get(active.groupId);
    if (!group) return;
    const participant = group.participants.get(socket.id);
    if (!participant) return;
    socket.to(group.id).emit("chat:typing", {
      displayName: participant.displayName,
      typing: !!payload?.typing
    });
  });

  socket.on("chat:clear", async (payload, respond) => {
    const reply = typeof respond === "function" ? respond : () => {};
    const token = String(payload?.token || "");
    const session = verifyAdminSession(token);
    if (!session) return reply({ ok: false, error: "Admin access required." });

    const active = sockets.get(socket.id);
    if (!active) return reply({ ok: false, error: "Join a room first." });

    const group = groups.get(active.groupId);
    if (!group) return reply({ ok: false, error: "Room not found." });

    chatMessages.delete(group.id);

    if (supabase) {
      const { error } = await supabase
        .from(supabaseChatTable)
        .delete()
        .eq("group_id", group.id);
      if (error) console.error("Chat clear from Supabase failed:", error.message || error);
    }

    io.to(group.id).emit("chat:cleared");
    return reply({ ok: true });
  });

  socket.on("presence:rename", (payload, respond) => {
    const reply = typeof respond === "function" ? respond : () => {};
    const active = sockets.get(socket.id);
    if (!active) return reply({ ok: false, error: "Join a room first." });

    const group = groups.get(active.groupId);
    if (!group) return reply({ ok: false, error: "Room not found." });

    const participant = group.participants.get(socket.id);
    if (!participant) return reply({ ok: false, error: "Not in this room." });

    const newName = String(payload?.displayName || "").trim().slice(0, 32);
    if (!newName) return reply({ ok: false, error: "Name cannot be empty." });

    participant.displayName = newName;
    if (typeof payload?.avatar === "string") participant.avatar = payload.avatar.slice(0, 32);

    const serialized = serializeGroup(group);
    io.to(group.id).emit("presence:update", serialized);
    broadcastGroups();
    return reply({ ok: true });
  });

  socket.on("disconnect", () => {
    leaveGroup(socket);
  });

  socket.on("kick:user", (payload, respond) => {
    const reply = typeof respond === "function" ? respond : () => {};
    const adminToken = String(payload?.adminToken || "");
    const session = verifyAdminSession(adminToken);
    if (!session) return reply({ ok: false, error: "Admin access required." });

    const active = sockets.get(socket.id);
    if (!active) return reply({ ok: false, error: "Join a room first." });

    const group = groups.get(active.groupId);
    if (!group) return reply({ ok: false, error: "Room not found." });

    const targetSocketId = String(payload?.socketId || "");
    if (!targetSocketId) return reply({ ok: false, error: "Target socket ID required." });

    const targetParticipant = group.participants.get(targetSocketId);
    if (!targetParticipant) return reply({ ok: false, error: "User not found in this room." });

    if (targetParticipant.admin) return reply({ ok: false, error: "Cannot kick another admin." });

    const targetSocket = io.sockets.sockets.get(targetSocketId);
    if (targetSocket) {
      targetSocket.emit("kicked", { groupId: group.id, by: session.sub });
    }

    const kickedName = targetParticipant.displayName;
    group.participants.delete(targetSocketId);
    if (targetSocket) {
      targetSocket.leave(group.id);
    }
    sockets.delete(targetSocketId);

    io.to(group.id).emit("presence:update", serializeGroup(group));
    broadcastGroups();

    const sysMsg = {
      id: `${Date.now()}-sys`,
      displayName: "",
      text: `${kickedName} was kicked by admin`,
      timestamp: new Date().toISOString(),
      system: true,
      type: "leave"
    };
    if (!chatMessages.has(group.id)) chatMessages.set(group.id, []);
    const roomMessages = chatMessages.get(group.id);
    roomMessages.push(sysMsg);
    persistChatMessage(group.id, sysMsg);
    io.to(group.id).emit("chat:message", sysMsg);

    return reply({ ok: true });
  });
});

const distDir = path.join(process.cwd(), "dist");
const indexPath = path.join(distDir, "index.html");

app.use((err, req, res, next) => {
  console.error("Express error:", err);
  res.status(500).json({ error: err?.message || "Internal server error" });
});

if (fs.existsSync(indexPath)) {
  app.use(express.static(distDir));
  app.get(/^(?!\/api|\/socket\.io).*/, (_req, res) => {
    res.sendFile(indexPath);
  });
}

(async () => {
  if (supabase) {
    console.log(`Supabase connected: ${supabaseUrl}`);
  } else {
    console.error("WARNING: Supabase is NOT configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Railway variables.");
  }

  try {
    await loadGroupsFromStore();
    // Chat is loaded lazily per room in loadChatForGroup() on first
    // chat:history, so the whole chat database is never held in memory.
  } catch (error) {
    console.error("Failed to initialize Supabase data:", error?.message || error);
  }

  server.listen(port, () => {
    console.log(`MySpeak running on port ${port}`);
  });
})();
