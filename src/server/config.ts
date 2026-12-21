import crypto from "node:crypto";

export interface ServerConfig {
  port: number;
  isProduction: boolean;
  /** `true` reflects any origin (development "*" only). */
  corsOrigin: string[] | true;
  trustProxyHops: number;
  admin: {
    user: string;
    password: string;
    tokenSecret: string;
  };
  agora: {
    appId: string;
    appCertificate: string;
    tokenExpireSeconds: number;
  };
  supabase: {
    url: string;
    serviceRoleKey: string;
    groupTable: string;
    adminTable: string;
    chatTable: string;
  };
}

export class ConfigError extends Error {
  missing: string[];

  constructor(missing: string[]) {
    super(
      `missing required environment variables: ${missing.join(", ")}. ` +
        "Refusing to start in production without them."
    );
    this.name = "ConfigError";
    this.missing = missing;
  }
}

export const REQUIRED_PRODUCTION_SECRETS = ["ADMIN_USER", "ADMIN_PASSWORD", "ADMIN_TOKEN_SECRET"] as const;

type Env = Record<string, string | undefined>;

/**
 * Reads the server configuration from the environment.
 *
 * Fails closed: in production (NODE_ENV=production) a missing admin secret
 * throws a ConfigError. In development a random per-process session secret is
 * generated instead and a warning is returned; there are no fixed defaults.
 */
export function loadConfig(env: Env = process.env): { config: ServerConfig; warnings: string[] } {
  const warnings: string[] = [];
  const isProduction = env.NODE_ENV === "production";

  const missing = REQUIRED_PRODUCTION_SECRETS.filter((key) => !env[key]);
  if (isProduction && missing.length > 0) {
    throw new ConfigError(missing);
  }

  const adminUser = env.ADMIN_USER || "";
  const adminPassword = env.ADMIN_PASSWORD || "";
  if (!adminUser || !adminPassword) {
    warnings.push("ADMIN_USER / ADMIN_PASSWORD are not set. The env admin login is disabled.");
  }

  let tokenSecret = env.ADMIN_TOKEN_SECRET || "";
  if (!tokenSecret) {
    tokenSecret = crypto.randomBytes(32).toString("hex");
    warnings.push(
      "ADMIN_TOKEN_SECRET is not set. Using a random secret for this process only; " +
        "admin sessions will not survive a restart."
    );
  }

  // CLIENT_ORIGIN is a comma-separated list of frontend origins allowed by
  // CORS and Socket.IO. "*" is honoured only outside production.
  const origins = String(env.CLIENT_ORIGIN || "http://localhost:5173")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);

  let corsOrigin: string[] | true = origins;
  if (origins.includes("*")) {
    if (isProduction) {
      warnings.push(
        "CLIENT_ORIGIN='*' is ignored in production. Set it to your frontend URL(s); " +
          "cross-origin requests from other origins are refused."
      );
      corsOrigin = origins.filter((origin) => origin !== "*");
    } else {
      corsOrigin = true;
    }
  }

  // Number of reverse proxies in front of the server, so rate limits key on
  // the real client IP. Defaults to 1 in production and 0 otherwise.
  const trustProxyEnv = Number.parseInt(env.TRUST_PROXY ?? "", 10);
  const trustProxyHops =
    Number.isInteger(trustProxyEnv) && trustProxyEnv >= 0 ? trustProxyEnv : isProduction ? 1 : 0;

  const tokenExpire = Number(env.AGORA_TOKEN_EXPIRE_SECONDS);

  return {
    warnings,
    config: {
      port: Number(env.PORT || 4005),
      isProduction,
      corsOrigin,
      trustProxyHops,
      admin: { user: adminUser, password: adminPassword, tokenSecret },
      agora: {
        appId: env.AGORA_APP_ID || "",
        appCertificate: env.AGORA_APP_CERTIFICATE || "",
        tokenExpireSeconds: Number.isFinite(tokenExpire) && tokenExpire > 0 ? tokenExpire : 3600
      },
      supabase: {
        url: env.SUPABASE_URL || "",
        serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SECRET_KEY || "",
        groupTable: env.SUPABASE_TABLE || "MySpeak",
        adminTable: env.SUPABASE_ADMIN_TABLE || "admin_auth",
        chatTable: env.SUPABASE_CHAT_TABLE || "MySpeakChat"
      }
    }
  };
}
