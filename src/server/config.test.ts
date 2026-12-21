import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "./config.ts";

const secrets = {
  ADMIN_USER: "owner",
  ADMIN_PASSWORD: "correct horse",
  ADMIN_TOKEN_SECRET: "s".repeat(48)
};

describe("loadConfig", () => {
  it("refuses to start in production when any admin secret is missing", () => {
    for (const key of Object.keys(secrets)) {
      const env = { NODE_ENV: "production", ...secrets, [key]: "" };
      expect(() => loadConfig(env)).toThrow(ConfigError);
      try {
        loadConfig(env);
      } catch (error) {
        expect((error as ConfigError).missing).toEqual([key]);
      }
    }
  });

  it("lists every missing secret in the production error", () => {
    expect(() => loadConfig({ NODE_ENV: "production" })).toThrow(
      /ADMIN_USER, ADMIN_PASSWORD, ADMIN_TOKEN_SECRET/
    );
  });

  it("starts in production when all secrets are present", () => {
    const { config, warnings } = loadConfig({ NODE_ENV: "production", ...secrets });
    expect(config.admin).toEqual({
      user: "owner",
      password: "correct horse",
      tokenSecret: secrets.ADMIN_TOKEN_SECRET
    });
    expect(warnings).toEqual([]);
  });

  it("generates a random session secret in development, never a fixed default", () => {
    const first = loadConfig({});
    const second = loadConfig({});
    expect(first.config.admin.tokenSecret).toMatch(/^[0-9a-f]{64}$/);
    expect(first.config.admin.tokenSecret).not.toBe(second.config.admin.tokenSecret);
    expect(first.config.admin.tokenSecret).not.toBe("dev-secret-change-me");
    expect(first.warnings.join("\n")).toMatch(/ADMIN_TOKEN_SECRET is not set/);
  });

  it("has no fallback admin credentials", () => {
    const { config, warnings } = loadConfig({});
    expect(config.admin.user).toBe("");
    expect(config.admin.password).toBe("");
    expect(warnings.join("\n")).toMatch(/env admin login is disabled/);
  });

  it("parses a comma-separated origin list", () => {
    const { config } = loadConfig({ CLIENT_ORIGIN: "https://a.example/, https://b.example" });
    expect(config.corsOrigin).toEqual(["https://a.example", "https://b.example"]);
  });

  it("ignores a wildcard origin in production", () => {
    const { config, warnings } = loadConfig({ NODE_ENV: "production", ...secrets, CLIENT_ORIGIN: "*" });
    expect(config.corsOrigin).toEqual([]);
    expect(warnings.join("\n")).toMatch(/ignored in production/);
    expect(loadConfig({ CLIENT_ORIGIN: "*" }).config.corsOrigin).toBe(true);
  });

  it("trusts one proxy hop by default in production only", () => {
    expect(loadConfig({ NODE_ENV: "production", ...secrets }).config.trustProxyHops).toBe(1);
    expect(loadConfig({}).config.trustProxyHops).toBe(0);
    expect(loadConfig({ TRUST_PROXY: "2" }).config.trustProxyHops).toBe(2);
  });
});
