import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { hashPassword } from "./auth.ts";
import type { AdminStore } from "./auth.ts";
import type { ServerConfig } from "./config.ts";
import type { ChatMessage, Group } from "./types.ts";

type Row = Record<string, any>;

export interface GroupRecord {
  id: string;
  name: string;
  channelName: string;
  maxUsers: number;
  passcode: string;
  createdAt: string;
  order: number;
}

/** Supabase persistence. Every method logs and swallows its own errors. */
export interface Store extends AdminStore {
  url: string;
  loadGroups(): Promise<GroupRecord[] | null>;
  persistGroup(group: Group): Promise<void>;
  updateGroup(groupId: string, updates: Record<string, unknown>): Promise<void>;
  deleteGroup(groupId: string): Promise<void>;
  /** Full chat history for one room, chronological; null if loading failed. */
  loadChat(groupId: string): Promise<{ messages: ChatMessage[]; truncated: boolean } | null>;
  persistChatMessage(groupId: string, message: ChatMessage): Promise<boolean>;
  deleteChat(groupId: string, logLabel?: string): Promise<void>;
}

/** Supabase ids are numeric; in-memory ids are strings. */
export function storeId(groupId: string): number | string {
  const numericId = Number(groupId);
  return Number.isFinite(numericId) ? numericId : groupId;
}

export function createStore(config: ServerConfig["supabase"]): Store | null {
  if (!config.url || !config.serviceRoleKey) return null;

  const supabase: SupabaseClient = createClient(config.url, config.serviceRoleKey);
  const { groupTable, adminTable, chatTable } = config;

  return {
    url: config.url,

    async loadGroups() {
      const { data, error } = await supabase.from(groupTable).select("*").order("createdat", { ascending: true });
      if (error) {
        console.error("Supabase load groups error:", error.message || error);
        return null;
      }

      const records: GroupRecord[] = [];
      for (const row of (data || []) as Row[]) {
        if (!row?.name || !row?.channelname) continue;
        records.push({
          id: row.id?.toString?.() ?? String(row.id),
          name: row.name,
          channelName: row.channelName || row.channelname || "",
          maxUsers: Number(row.maxUsers ?? row.maxusers) || 30,
          passcode: row.passcode || "",
          createdAt: row.createdAt || row.createdat || new Date().toISOString(),
          order: Number(row.order ?? row.sort_order ?? 0)
        });
      }
      return records;
    },

    async persistGroup(group) {
      const payload = {
        id: storeId(group.id),
        name: group.name,
        channelname: group.channelName,
        maxusers: group.maxUsers,
        passcode: group.passcode || "",
        createdat: group.createdAt,
        order: group.order ?? 0
      };

      const { error } = await supabase.from(groupTable).upsert([payload]);
      if (error) {
        console.error("Supabase persist group error:", error.message || error);
        console.error("Group table:", groupTable, "groupId:", group.id);
      } else {
        console.log(`Supabase persisted group: ${group.name} (${group.id})`);
      }
    },

    async updateGroup(groupId, updates) {
      const { error } = await supabase.from(groupTable).update(updates).eq("id", storeId(groupId));
      if (error) console.error("Supabase update group error:", error.message || error);
    },

    async deleteGroup(groupId) {
      const { error } = await supabase.from(groupTable).delete().eq("id", storeId(groupId));
      if (error) console.error("Supabase delete group error:", error.message || error);
    },

    async getAdminPasswordHash(username) {
      if (!username) return null;
      // Only hashed passwords are accepted; there is no plain-text fallback.
      const { data, error } = await supabase
        .from(adminTable)
        .select("admin_user,password_hash")
        .eq("admin_user", username)
        .maybeSingle();

      if (error) {
        console.error("Supabase admin lookup error:", error.message || error);
        return null;
      }
      if (!data?.admin_user || !data.password_hash) return null;
      return String(data.password_hash);
    },

    async countAdmins() {
      const { count, error } = await supabase.from(adminTable).select("admin_user", { count: "exact", head: true });
      if (error) return 0;
      return count || 0;
    },

    async saveAdminCredentials(username, password) {
      if (!username || !password) return false;
      const { error } = await supabase
        .from(adminTable)
        .upsert([{ admin_user: username, password_hash: hashPassword(password) }], { onConflict: "admin_user" });
      if (error) {
        console.error("Supabase admin save error:", error.message || error);
        return false;
      }
      return true;
    },

    async loadChat(groupId) {
      // PostgREST caps a single response at db-max-rows (1000 by default) even
      // without an explicit .limit(), so page through with .range() to get the
      // room's full history instead of silently losing the oldest messages.
      const PAGE = 1000;
      const rows: Row[] = [];
      let offset = 0;
      let truncated = false;

      try {
        for (;;) {
          const { data, error } = await supabase
            .from(chatTable)
            .select("*")
            .eq("group_id", groupId)
            .order("timestamp", { ascending: false })
            .range(offset, offset + PAGE - 1);

          if (error) {
            console.error("Supabase load chat error:", error.message || error);
            console.error(
              `Chat history will NOT persist while this is failing. Table: ${chatTable}. Code: ${error.code || "n/a"}. Hint: ${error.hint || "n/a"}`
            );
            return null;
          }

          rows.push(...((data || []) as Row[]));
          if (!data || data.length < PAGE) break;
          offset += PAGE;
        }
      } catch (err) {
        console.error("Supabase load chat paging error:", (err as Error)?.message || err);
        truncated = true;
      }

      const messages: ChatMessage[] = rows.map((row) => ({
        id: String(row.id || ""),
        displayName: row.display_name || "",
        text: row.text || "",
        timestamp: row.timestamp || new Date().toISOString(),
        system: !!row.system,
        type: row.type || undefined
      }));
      // Rows came back newest-first; keep the buffer chronological.
      messages.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
      return { messages, truncated };
    },

    async persistChatMessage(groupId, msg) {
      const row = {
        id: msg.id,
        group_id: groupId,
        display_name: msg.displayName,
        text: msg.text,
        timestamp: msg.timestamp,
        system: !!msg.system,
        type: msg.type || null
      };

      const { error } = await supabase.from(chatTable).upsert([row], { onConflict: "id" });
      if (error) {
        console.error("Supabase persist chat error:", error.message || error);
        console.error("Chat table:", chatTable, "groupId:", groupId);
        console.error("Failed row:", JSON.stringify(row));
        console.error(
          "Code:", error.code || "n/a",
          "| Details:", JSON.stringify(error.details || null),
          "| Hint:", error.hint || "n/a"
        );
        return false;
      }
      return true;
    },

    async deleteChat(groupId, logLabel = "Supabase delete chat error:") {
      const { error } = await supabase.from(chatTable).delete().eq("group_id", groupId);
      if (error) console.error(logLabel, error.message || error);
    }
  };
}
