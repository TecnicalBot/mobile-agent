import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { BRIDGE_PROFILES, BRIDGE_VERSION } from "../tools/acp-bridge/bridge.mjs";

const profileSource = await readFile(
  fileURLToPath(
    new URL("../src/modules/harnesses/acp-profile.ts", import.meta.url),
  ),
  "utf8",
);

function appProfiles() {
  const profiles = [];
  const pattern =
    /export const \w+_PROFILE = \{([\s\S]*?)\n\} as const satisfies AcpHarnessProfile;/g;

  for (const match of profileSource.matchAll(pattern)) {
    const body = match[1];
    const id = /id: "([^"]+)"/.exec(body)?.[1];
    const defaultPort = Number(/defaultPort: (\d+)/.exec(body)?.[1]);
    const bridgeDirectory = /bridgeDirectory: "([^"]+)"/.exec(body)?.[1];
    const providerId = /providerId: "([^"]+)"/.exec(body)?.[1];
    const modelPrefix = /modelPrefix: "([^"]+)"/.exec(body)?.[1];

    if (
      !id ||
      !Number.isInteger(defaultPort) ||
      !bridgeDirectory ||
      !providerId ||
      !modelPrefix
    ) {
      throw new Error(
        `Could not parse an ACP profile block: ${body.slice(0, 80)}`,
      );
    }

    profiles.push({ id, defaultPort, bridgeDirectory, providerId, modelPrefix });
  }

  return profiles;
}

describe("ACP harness bridge manifest", () => {
  const profiles = appProfiles();

  it("parses every app profile", () => {
    expect(profiles.length).toBeGreaterThanOrEqual(2);
  });

  it("matches the bridge profiles by id, port, and launcher directory", () => {
    expect(profiles.map((profile) => profile.id).sort()).toEqual(
      Object.keys(BRIDGE_PROFILES).sort(),
    );

    for (const profile of profiles) {
      const bridge = BRIDGE_PROFILES[profile.id];

      expect(bridge, profile.id).toBeTruthy();
      expect(bridge.id, profile.id).toBe(profile.id);
      expect(bridge.defaultPort, profile.id).toBe(profile.defaultPort);
      expect(profile.bridgeDirectory, profile.id).toBe(
        `${profile.id}-bridge`,
      );
      expect(profile.providerId, profile.id).toBe(`harness:${profile.id}`);
      expect(profile.modelPrefix, profile.id).toBe(`harness:${profile.id}/`);
    }
  });

  it("ships a launcher and installer check for every profile", async () => {
    const installSource = await readFile(
      fileURLToPath(new URL("../tools/install.sh", import.meta.url)),
      "utf8",
    );

    for (const profile of profiles) {
      const launcher = await readFile(
        new URL(`../tools/${profile.bridgeDirectory}/bridge.mjs`, import.meta.url),
        "utf8",
      );

      expect(launcher, profile.id).toContain("runBridge(");
      expect(launcher.toLowerCase(), profile.id).toContain(
        profile.id.replace(/-/g, "_"),
      );
      // The installer no longer prints one URL per bridge; it detects each
      // harness command and sends everyone to `mabridge` for the QR instead.
      expect(installSource, profile.id).toContain(
        `"${BRIDGE_PROFILES[profile.id].defaultCommand}"`,
      );
    }
  });

  it("uses unique bridge ports", () => {
    const ports = Object.values(BRIDGE_PROFILES).map(
      (profile) => profile.defaultPort,
    );

    expect(new Set(ports).size).toBe(ports.length);
  });

  it("keeps the npm package in sync with the bridge", async () => {
    const packageJson = JSON.parse(
      await readFile(
        fileURLToPath(
          new URL("../tools/acp-bridge/package.json", import.meta.url),
        ),
        "utf8",
      ),
    );

    expect(packageJson.name).toBe("mabridge");
    expect(packageJson.bin).toEqual({ mabridge: "./bridge.mjs" });
    expect(packageJson.version).toBe(BRIDGE_VERSION);
    expect(packageJson.engines.node).toBe(">=20");
    expect(packageJson.files).toContain("bridge.mjs");
  });
});
