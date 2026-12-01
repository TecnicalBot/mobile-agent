import { describe, expect, it, vi } from "vitest";

import { createConfigRepository } from "./config-repository";
import type { AppDatabase } from "./types";

vi.mock("expo-crypto", () => ({ randomUUID: vi.fn() }));
vi.mock("./shared", () => ({
  buildSettings: vi.fn(),
  nowIso: () => "2026-12-01T00:00:00.000Z",
}));

describe("approval persistence", () => {
  it("commits approval changes through the synchronous handle", async () => {
    const runSync = vi.fn();
    const insert = vi.fn();
    const db = { insert } as unknown as AppDatabase;
    const repository = createConfigRepository(
      db,
      { runSync } as unknown as Parameters<typeof createConfigRepository>[1],
    );

    await repository.setConversationApprovalModes({ chat: "auto" });
    await repository.setApprovedToolsByConversation({ chat: ["shell"] });

    expect(runSync).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining("INSERT INTO app_settings"),
      "conversation_approval_modes_json",
      JSON.stringify({ chat: "auto" }),
    );
    expect(runSync).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining("INSERT INTO app_settings"),
      "conversation_approved_tools_json",
      JSON.stringify({ chat: ["shell"] }),
    );
    // The async path must not run when the sync commit succeeded.
    expect(insert).not.toHaveBeenCalled();
  });

  it("falls back to the async write without a raw handle", async () => {
    const onConflictDoUpdate = vi.fn().mockResolvedValue(undefined);
    const values = vi.fn(() => ({ onConflictDoUpdate }));
    const db = { insert: vi.fn(() => ({ values })) } as unknown as AppDatabase;
    const repository = createConfigRepository(db);

    await repository.setConversationApprovalModes({ chat: "ask" });

    expect(values).toHaveBeenCalledWith({
      key: "conversation_approval_modes_json",
      value: JSON.stringify({ chat: "ask" }),
    });
  });
});
