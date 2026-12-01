import { describe, expect, it, vi } from "vitest";

import {
  ACP_PROFILES,
  type AcpHarnessID,
} from "@/modules/harnesses/acp-profile";
import { MAX_PAIRING_BRIDGES } from "@/modules/harnesses/acp-pairing";
import { SUPPORTED_HARNESSES } from "@/modules/harnesses/catalog";

vi.mock("expo-constants", () => ({
  default: { expoConfig: { version: "test" } },
}));
vi.mock("expo/fetch", () => ({
  fetch: (...args: Parameters<typeof globalThis.fetch>) =>
    globalThis.fetch(...args),
}));

describe("ACP harness manifest", () => {
  const profiles = [...ACP_PROFILES];
  const ids = profiles.map((profile) => profile.id);

  it("uses unique ids, ports, namespaces, and storage keys", () => {
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(profiles.map((profile) => profile.defaultPort)).size).toBe(
      profiles.length,
    );
    expect(new Set(profiles.map((profile) => profile.providerId)).size).toBe(
      profiles.length,
    );
    expect(new Set(profiles.map((profile) => profile.modelPrefix)).size).toBe(
      profiles.length,
    );
    expect(new Set(profiles.map((profile) => profile.storageKey)).size).toBe(
      profiles.length,
    );
    expect(
      new Set(profiles.map((profile) => profile.bridgeDirectory)).size,
    ).toBe(profiles.length);
  });

  it("keeps every profile internally consistent", () => {
    for (const profile of profiles) {
      expect(profile.providerId, profile.id).toBe(`harness:${profile.id}`);
      expect(profile.modelPrefix, profile.id).toBe(
        `harness:${profile.id}/`,
      );
      expect(profile.bridgeDirectory, profile.id).toBe(
        `${profile.id}-bridge`,
      );
      expect(profile.storageKey, profile.id).toMatch(
        /^[a-z0-9_]+_harness_connection_v1$/,
      );
      expect(profile.defaultPort, profile.id).toBeGreaterThanOrEqual(7801);
      expect(profile.defaultPort, profile.id).toBeLessThanOrEqual(7899);
      expect(profile.label.trim(), profile.id).not.toBe("");
      expect(profile.description.trim(), profile.id).not.toBe("");
      expect(profile.signInHint.trim(), profile.id).not.toBe("");
      expect(profile.bridgeHint.trim(), profile.id).not.toBe("");
    }
  });

  it("exposes every ACP profile in the settings catalog exactly once", () => {
    const catalogByID = new Map(
      SUPPORTED_HARNESSES.map((harness) => [harness.id, harness]),
    );

    for (const profile of profiles) {
      const harness = catalogByID.get(profile.id);
      expect(harness, profile.id).toBeTruthy();
      expect(harness).toMatchObject({
        id: profile.id,
        label: profile.label,
        phoneTools: profile.phoneTools,
        description: profile.description,
        signInHint: profile.signInHint,
      });
    }

    const acpIDs = new Set<AcpHarnessID>(ids);
    for (const harness of SUPPORTED_HARNESSES) {
      if (harness.id === "opencode") continue;
      expect(acpIDs.has(harness.id), harness.id).toBe(true);
    }
  });

  it("keeps the pairing payload ceiling above the profile count", () => {
    expect(MAX_PAIRING_BRIDGES).toBeGreaterThanOrEqual(profiles.length);
    expect(MAX_PAIRING_BRIDGES).toBeLessThanOrEqual(32);
  });
});
