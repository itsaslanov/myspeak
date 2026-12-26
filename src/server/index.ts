import dotenv from "dotenv";
import { createMySpeakServer } from "./app.ts";
import { ConfigError, loadConfig } from "./config.ts";
import type { ServerConfig } from "./config.ts";
import { createStore } from "./store.ts";

dotenv.config();

let config: ServerConfig;
try {
  const loaded = loadConfig(process.env);
  config = loaded.config;
  loaded.warnings.forEach((warning) => console.warn(`WARNING: ${warning}`));
} catch (error) {
  if (error instanceof ConfigError) {
    console.error(`FATAL: ${error.message}`);
    process.exit(1);
  }
  throw error;
}

const store = createStore(config.supabase);
const { server, loadGroups } = createMySpeakServer(config, store);

if (store) {
  console.log(`Supabase connected: ${store.url}`);
} else {
  console.error(
    "WARNING: Supabase is NOT configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in your server's environment variables."
  );
}

try {
  // Chat is loaded lazily per room on first chat:history, so the whole chat
  // database is never held in memory.
  await loadGroups();
} catch (error) {
  console.error("Failed to initialize Supabase data:", (error as Error)?.message || error);
}

server.listen(config.port, () => {
  console.log(`MySpeak running on port ${config.port}`);
});
