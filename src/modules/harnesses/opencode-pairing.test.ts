import { beforeEach, describe, expect, it, vi } from "vitest";

import { redeemOpenCodePairing } from "./opencode-pairing";

const store = new Map<string, string>();

vi.mock("expo/fetch", () => ({
  fetch: (...args: Parameters<typeof globalThis.fetch>) =>
    globalThis.fetch(...args),
}));

vi.mock("expo-constants", () => ({
  default: { expoConfig: { version: "test" } },
}));

vi.mock("expo-secure-store", () => ({
  setItemAsync: vi.fn(async (key: string, value: string) => {
    store.set(key, value);
  }),
  getItemAsync: vi.fn(async (key: string) => store.get(key) ?? null),
  deleteItemAsync: vi.fn(async (key: string) => {
    store.delete(key);
  }),
}));

describe("OpenCode combined pairing", () => {
  beforeEach(() => {
    store.clear();
  });

  it("redeems the one-time code and verifies the saved session", async () => {
    const transport = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith("/auth/connect/oc_code_123")) {
        return Response.json({ token: "paired-session" });
      }
      if (url.endsWith("/api/info")) {
        return Response.json({ version: "2.3.0" });
      }
      if (url.includes("/api/session")) {
        return Response.json({ data: [], cursor: {} });
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    const connection = await redeemOpenCodePairing(
      { url: "http://192.168.1.20:49374", code: "oc_code_123" },
      { transport },
    );

    expect(connection).toMatchObject({
      url: "http://192.168.1.20:49374",
      username: "opencode",
      password: "paired-session",
    });
    expect(JSON.parse([...store.values()][0] ?? "{}")).toMatchObject({
      url: "http://192.168.1.20:49374",
      password: "paired-session",
    });
    expect(String(transport.mock.calls[0][0])).toBe(
      "http://192.168.1.20:49374/auth/connect/oc_code_123",
    );
    expect(
      new Headers(transport.mock.calls[1][1]?.headers).get("authorization"),
    ).toBe(`Basic ${btoa("opencode:paired-session")}`);
  });

  it("rejects a response without a session token", async () => {
    const transport = vi.fn<typeof fetch>(async () =>
      Response.json({ token: "" }),
    );
    await expect(
      redeemOpenCodePairing(
        { url: "http://192.168.1.20:49374", code: "oc_code_123" },
        { transport },
      ),
    ).rejects.toThrow(/session token/i);
  });
});
