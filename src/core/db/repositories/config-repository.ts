import * as Crypto from "expo-crypto";
import { and, desc, eq, sql } from "drizzle-orm";

import { normalizeBuiltInToolSettings } from "@/modules/config/built-in-tools";
import { DEFAULT_PROVIDER_CONFIGS } from "@/modules/config/registry";
import { normalizeRemoteRenderSettings } from "@/modules/preview/remote-render-settings";
import { appSettings, modelPresets, providerConfigs } from "@/core/db/schema";
import { buildSettings, nowIso } from "@/core/db/repositories/shared";
import type {
  AppDatabase,
  ConfigRepository,
} from "@/core/db/repositories/types";

const UPSERT_APP_SETTING =
  "INSERT INTO app_settings (key, value) VALUES (?, ?) " +
  "ON CONFLICT(key) DO UPDATE SET value = excluded.value";

/** The slice of an `expo-sqlite` handle needed for a commit-before-return write. */
type SyncSettingWriter = {
  runSync(source: string, ...params: unknown[]): unknown;
};

export function createConfigRepository(
  db: AppDatabase,
  sqliteDb?: SyncSettingWriter,
): ConfigRepository {
  // Approval choices must survive the app being closed right after a tap.
  // expo-sqlite's sync path commits before the handler returns, unlike a
  // fire-and-forget drizzle write that can still be queued when the process
  // is killed. Fall back to the async write when no raw handle is available.
  const writeApprovalSettingSync = (key: string, value: string) => {
    if (!sqliteDb) return false;
    try {
      sqliteDb.runSync(UPSERT_APP_SETTING, key, value);
      return true;
    } catch (error) {
      console.warn(`Could not write ${key} synchronously.`, error);
      return false;
    }
  };

  return {
    async createProvider(input) {
      const timestamp = nowIso();

      await db
        .insert(providerConfigs)
        .values({
          id: input.id,
          family: input.family,
          label: input.label,
          authType: input.authType,
          baseUrl: input.baseUrl ?? null,
          enabled: input.enabled ?? false,
          oauthAccountEmail: input.oauthAccountEmail ?? null,
          createdAt: timestamp,
          updatedAt: timestamp,
        })
        .onConflictDoNothing();

      const row = (
        await db
          .select()
          .from(providerConfigs)
          .where(eq(providerConfigs.id, input.id))
          .limit(1)
      )[0];

      if (!row) {
        throw new Error("Failed to create provider");
      }

      return row;
    },
    async deleteProvider(providerId) {
      await db.transaction(async (tx) => {
        await tx
          .delete(modelPresets)
          .where(eq(modelPresets.providerId, providerId));
        await tx
          .delete(providerConfigs)
          .where(eq(providerConfigs.id, providerId));
      });
    },
    async ensureDefaultProviders() {
      const timestamp = nowIso();

      // One multi-row upsert instead of ~35 sequential statements on every
      // launch/resume. Provider family and auth scheme stay application-owned;
      // user-editable labels, URLs, credentials and enabled state are kept.
      await db
        .insert(providerConfigs)
        .values(
          DEFAULT_PROVIDER_CONFIGS.map((provider) => ({
            id: provider.id,
            family: provider.family,
            label: provider.label,
            authType: provider.authType,
            baseUrl: provider.baseUrl,
            enabled: provider.enabled,
            oauthAccountEmail: provider.oauthAccountEmail,
            createdAt: timestamp,
            updatedAt: timestamp,
          })),
        )
        .onConflictDoUpdate({
          target: providerConfigs.id,
          set: {
            authType: sql`excluded.auth_type`,
            family: sql`excluded.family`,
          },
        });

      // Built-in labels we renamed after they first shipped. Only overwrite the
      // stored value when it is still the old default, so custom labels survive.
      const renamedLabels: Record<string, string> = {
        openai: "OpenAI (ChatGPT OAuth)",
      };

      for (const provider of DEFAULT_PROVIDER_CONFIGS) {
        const previousLabel = renamedLabels[provider.id];

        if (!previousLabel || previousLabel === provider.label) {
          continue;
        }

        await db
          .update(providerConfigs)
          .set({ label: provider.label, updatedAt: nowIso() })
          .where(
            and(
              eq(providerConfigs.id, provider.id),
              eq(providerConfigs.label, previousLabel),
            ),
          );
      }
    },
    async getSettings() {
      const rows = await db.select().from(appSettings);

      return buildSettings(rows);
    },
    async getSetting(key) {
      const rows = await db
        .select()
        .from(appSettings)
        .where(eq(appSettings.key, key))
        .limit(1);

      return rows[0]?.value ?? null;
    },
    async getApprovedToolsByConversation() {
      const rows = await db.select().from(appSettings);
      const raw = rows.find(
        (row) => row.key === "conversation_approved_tools_json",
      )?.value;

      if (!raw) {
        return {};
      }

      try {
        const parsed = JSON.parse(raw) as Record<string, unknown>;

        return Object.fromEntries(
          Object.entries(parsed).filter(
            (entry): entry is [string, string[]] =>
              Array.isArray(entry[1]) &&
              entry[1].every((item) => typeof item === "string"),
          ),
        );
      } catch {
        return {};
      }
    },
    async setApprovedToolsByConversation(modes: Record<string, string[]>) {
      const value = JSON.stringify(modes);
      if (
        writeApprovalSettingSync("conversation_approved_tools_json", value)
      ) {
        return;
      }
      await this.setSetting("conversation_approved_tools_json", value);
    },
    async getConversationApprovalModes() {
      const rows = await db.select().from(appSettings);
      const raw = rows.find(
        (row) => row.key === "conversation_approval_modes_json",
      )?.value;

      if (!raw) {
        return {};
      }

      try {
        const parsed = JSON.parse(raw) as Record<string, "ask" | "auto">;

        return Object.fromEntries(
          Object.entries(parsed).filter(
            ([, mode]) => mode === "ask" || mode === "auto",
          ),
        );
      } catch {
        return {};
      }
    },
    async listModelPresets() {
      return db
        .select()
        .from(modelPresets)
        .orderBy(
          modelPresets.providerId,
          desc(modelPresets.isDefault),
          desc(modelPresets.updatedAt),
        );
    },
    async listProviderConfigs() {
      return db.select().from(providerConfigs).orderBy(providerConfigs.label);
    },
    async createModelPreset(input) {
      const timestamp = nowIso();
      const existing = (
        await db
          .select()
          .from(modelPresets)
          .where(eq(modelPresets.providerId, input.providerId))
      ).find((preset) => preset.modelId === input.modelId);

      const presetId = existing?.id ?? Crypto.randomUUID();

      if (existing) {
        await db
          .update(modelPresets)
          .set({
            label: input.label !== undefined ? input.label : existing.label,
            options:
              input.options !== undefined ? input.options : existing.options,
            updatedAt: timestamp,
          })
          .where(eq(modelPresets.id, existing.id));
      } else {
        await db.insert(modelPresets).values({
          id: presetId,
          providerId: input.providerId,
          modelId: input.modelId,
          label: input.label ?? null,
          isDefault: false,
          options: input.options ?? null,
          createdAt: timestamp,
          updatedAt: timestamp,
        });
      }

      if (input.makeDefault) {
        await this.setDefaultModelPreset(presetId);
      }

      const row = (
        await db
          .select()
          .from(modelPresets)
          .where(eq(modelPresets.id, presetId))
          .limit(1)
      )[0];

      if (!row) {
        throw new Error("Failed to save model preset");
      }

      return row;
    },
    async deleteModelPreset(modelPresetId) {
      await db.delete(modelPresets).where(eq(modelPresets.id, modelPresetId));
    },
    async setDatabaseSettings(input) {
      if (input.databaseMode !== undefined) {
        await this.setSetting("database_mode", input.databaseMode);
      }

      if (input.databaseUrl !== undefined) {
        await this.setSetting("database_url", input.databaseUrl);
      }
    },
    async setBuiltInToolSettings(input) {
      const settings = await this.getSettings();
      const nextSettings = normalizeBuiltInToolSettings({
        ...settings.builtInToolSettings,
        ...input,
      });

      await this.setSetting(
        "built_in_tool_settings_json",
        JSON.stringify(nextSettings),
      );
    },
    async setMemoryEnabled(enabled) {
      await this.setSetting("memory_enabled", enabled ? "true" : "false");
    },
    async setSchedulingEnabled(enabled) {
      await this.setSetting("scheduling_enabled", enabled ? "true" : "false");
    },
    async setThemeMode(mode) {
      await this.setSetting("theme_mode", mode);
    },
    async setConversationApprovalModes(modes: Record<string, "ask" | "auto">) {
      const value = JSON.stringify(modes);
      if (writeApprovalSettingSync("conversation_approval_modes_json", value)) {
        return;
      }
      await this.setSetting("conversation_approval_modes_json", value);
    },
    async setNotificationSettings(input) {
      const settings = await this.getSettings();
      const nextSettings = {
        ...settings.notificationSettings,
        ...input,
      };

      await this.setSetting(
        "notification_settings_json",
        JSON.stringify(nextSettings),
      );
    },
    async setRemoteRenderSettings(input) {
      const settings = await this.getSettings();
      const nextSettings = normalizeRemoteRenderSettings({
        ...settings.remoteRender,
        ...input,
      });

      await this.setSetting(
        "remote_render_json",
        JSON.stringify(nextSettings),
      );
    },
    async setDefaultModelPreset(modelPresetId) {
      const targetPreset = (
        await db
          .select()
          .from(modelPresets)
          .where(eq(modelPresets.id, modelPresetId))
          .limit(1)
      )[0];

      if (!targetPreset) {
        return;
      }

      await db
        .update(modelPresets)
        .set({
          isDefault: false,
          updatedAt: nowIso(),
        })
        .where(eq(modelPresets.providerId, targetPreset.providerId));

      await db
        .update(modelPresets)
        .set({
          isDefault: true,
          updatedAt: nowIso(),
        })
        .where(eq(modelPresets.id, modelPresetId));
    },
    async updateProvider(providerId, input) {
      const current = (
        await db
          .select()
          .from(providerConfigs)
          .where(eq(providerConfigs.id, providerId))
          .limit(1)
      )[0];

      if (!current) {
        return;
      }

      await db
        .update(providerConfigs)
        .set({
          baseUrl: input.baseUrl ?? current.baseUrl,
          enabled: input.enabled ?? current.enabled,
          label: input.label ?? current.label,
          oauthAccountEmail:
            input.oauthAccountEmail !== undefined
              ? input.oauthAccountEmail
              : current.oauthAccountEmail,
          updatedAt: nowIso(),
        })
        .where(eq(providerConfigs.id, providerId));
    },
    async setProviderOauthEmail(providerId, email) {
      await db
        .update(providerConfigs)
        .set({
          oauthAccountEmail: email,
          updatedAt: nowIso(),
        })
        .where(eq(providerConfigs.id, providerId));
    },
    async setSetting(key, value) {
      await db.insert(appSettings).values({ key, value }).onConflictDoUpdate({
        target: appSettings.key,
        set: { value },
      });
    },
  };
}
