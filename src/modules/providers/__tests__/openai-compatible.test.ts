import { describe, expect, it } from "vitest";

import { resolveModelsDevProviderKey } from "@/modules/config/models-dev-catalog";
import { DEFAULT_PROVIDER_CONFIGS } from "@/modules/providers/catalog";
import { OPENAI_COMPATIBLE_PROFILE_PROVIDERS } from "@/modules/providers/openai-compatible";

/**
 * Provider IDs are also models.dev keys. Keeping the verified list explicit
 * catches a typo before it ships as a provider with an empty model list.
 */
const VERIFIED_MODELS_DEV_KEYS = new Set([
  "baseten",
  "cerebras",
  "deepinfra",
  "deepseek",
  "fireworks-ai",
  "groq",
  "opencode",
  "togetherai",
  "vercel",
  "mistral",
  "nvidia",
  "zai",
  "zhipuai",
  "moonshotai",
  "minimax",
  "ollama-cloud",
  "lmstudio",
  "huggingface",
  "nebius",
  "siliconflow",
  "requesty",
  "kilo",
  "poe",
  "venice",
  "302ai",
  "novita-ai",
]);

describe("OpenAI-compatible provider presets", () => {
  it("uses unique IDs and labels", () => {
    const ids = OPENAI_COMPATIBLE_PROFILE_PROVIDERS.map(
      (provider) => provider.config.id,
    );
    const labels = OPENAI_COMPATIBLE_PROFILE_PROVIDERS.map(
      (provider) => provider.config.label,
    );

    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it("does not collide with built-in providers", () => {
    const ids = DEFAULT_PROVIDER_CONFIGS.map((provider) => provider.id);

    expect(new Set(ids).size).toBe(ids.length);
  });

  it("uses a valid, normalized HTTP(S) base URL", () => {
    for (const provider of OPENAI_COMPATIBLE_PROFILE_PROVIDERS) {
      const baseUrl = provider.config.baseUrl;

      expect(baseUrl, provider.config.id).toBeTruthy();
      const url = new URL(baseUrl as string);
      expect(["http:", "https:"], provider.config.id).toContain(url.protocol);
      expect(baseUrl, provider.config.id).not.toMatch(/\/$/);
      expect(url.username, provider.config.id).toBe("");
      expect(url.password, provider.config.id).toBe("");
    }
  });

  it("uses models.dev keys that resolve to the same provider", () => {
    const aliases: Record<string, string> = { fireworks: "fireworks-ai" };
    const catalog = Object.fromEntries(
      [...VERIFIED_MODELS_DEV_KEYS].map((id) => [
        id,
        { api: `https://${id}.example/v1`, models: {} },
      ]),
    );

    for (const provider of OPENAI_COMPATIBLE_PROFILE_PROVIDERS) {
      const modelsDevKey =
        aliases[provider.config.id] ?? provider.config.id;
      const config = {
        ...provider.config,
        createdAt: "",
        updatedAt: "",
      };

      expect(VERIFIED_MODELS_DEV_KEYS, provider.config.id).toContain(
        modelsDevKey,
      );
      expect(
        resolveModelsDevProviderKey(catalog, config),
        provider.config.id,
      ).toBe(modelsDevKey);
    }
  });

  it("keeps the local LM Studio preset keyless", () => {
    const lmStudio = OPENAI_COMPATIBLE_PROFILE_PROVIDERS.find(
      (provider) => provider.config.id === "lmstudio",
    );

    expect(lmStudio?.config).toMatchObject({
      authType: "none",
      baseUrl: "http://127.0.0.1:1234/v1",
    });
  });
});
