import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  selectUnifiedModel,
  type UnifiedModelSelectionDeps,
} from "./use-config";

// Keep the module graph free of React Native; these tests exercise the pure
// selection routing only.
vi.mock("@/providers/app-state", () => ({
  useChatSession: () => ({}),
  useConfig: () => ({}),
}));
vi.mock("@/providers/harness-state", () => ({
  useHarness: () => ({}),
}));

const state = vi.hoisted(() => ({
  currentConversation: { id: "local-chat" } as { id: string } | null,
  detachConversation: vi.fn(),
  directSelectModel: vi.fn(),
  harnessSelectModel: vi.fn(),
  attachConversation: vi.fn(),
  deactivate: vi.fn(),
  selectConversation: vi.fn(),
  setConversationModel: vi.fn(),
}));

function deps(
  overrides: Partial<UnifiedModelSelectionDeps> = {},
): UnifiedModelSelectionDeps {
  return {
    attachConversation: state.attachConversation,
    deactivate: state.deactivate,
    detachConversation: state.detachConversation,
    getCurrentConversation: () => state.currentConversation,
    getLinkedConversationId: () => null,
    harnessActive: false,
    selectConversation: state.selectConversation,
    selectDirectModel: state.directSelectModel,
    selectHarnessModel: state.harnessSelectModel,
    setConversationModel: state.setConversationModel,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  state.currentConversation = { id: "local-chat" };
  state.detachConversation.mockResolvedValue(null);
});

describe("unified model selection", () => {
  it("links the current local chat before switching to a harness model", async () => {
    const ref = "harness:opencode/provider/model";
    await selectUnifiedModel(ref, deps());

    expect(state.attachConversation).toHaveBeenCalledWith("local-chat", ref);
    expect(state.harnessSelectModel).not.toHaveBeenCalled();
    expect(state.directSelectModel).not.toHaveBeenCalled();
  });

  it("switches models inside the active harness session", async () => {
    const ref = "harness:opencode/provider/model";
    await selectUnifiedModel(ref, deps({ harnessActive: true }));

    expect(state.harnessSelectModel).toHaveBeenCalledWith(ref);
    expect(state.attachConversation).not.toHaveBeenCalled();
  });

  it("starts a harness chat when there is no local conversation yet", async () => {
    state.currentConversation = null;
    const ref = "harness:opencode/provider/model";
    await selectUnifiedModel(ref, deps());

    expect(state.harnessSelectModel).toHaveBeenCalledWith(ref);
    expect(state.attachConversation).not.toHaveBeenCalled();
  });

  it("copies the harness transcript back before switching to a direct model", async () => {
    state.detachConversation.mockResolvedValue("linked-chat");
    const ref = "provider/model";
    await selectUnifiedModel(ref, deps({ harnessActive: true }));

    expect(state.detachConversation).toHaveBeenCalledTimes(1);
    expect(state.deactivate).toHaveBeenCalledTimes(1);
    expect(state.selectConversation).toHaveBeenCalledWith("linked-chat");
    expect(state.setConversationModel).toHaveBeenCalledWith(
      "linked-chat",
      ref,
    );
    expect(state.directSelectModel).toHaveBeenCalledWith(ref);
    expect(
      state.detachConversation.mock.invocationCallOrder[0],
    ).toBeLessThan(state.directSelectModel.mock.invocationCallOrder[0]);
  });

  it("still switches direct models when copying the transcript fails", async () => {
    state.detachConversation.mockRejectedValue(new Error("offline"));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const ref = "provider/model";

    await selectUnifiedModel(ref, deps({ harnessActive: true }));

    expect(state.deactivate).toHaveBeenCalledTimes(1);
    expect(state.selectConversation).not.toHaveBeenCalled();
    expect(state.setConversationModel).not.toHaveBeenCalled();
    expect(state.directSelectModel).toHaveBeenCalledWith(ref);
    error.mockRestore();
  });

  it("keeps the linked conversation when detaching returns nothing", async () => {
    const ref = "provider/model";
    await selectUnifiedModel(
      ref,
      deps({
        harnessActive: true,
        getLinkedConversationId: () => "existing-chat",
      }),
    );

    expect(state.selectConversation).toHaveBeenCalledWith("existing-chat");
    expect(state.setConversationModel).toHaveBeenCalledWith(
      "existing-chat",
      ref,
    );
    expect(state.directSelectModel).toHaveBeenCalledWith(ref);
  });

  it("switches direct models normally when the harness is inactive", async () => {
    const ref = "provider/model";
    await selectUnifiedModel(ref, deps());

    expect(state.detachConversation).not.toHaveBeenCalled();
    expect(state.directSelectModel).toHaveBeenCalledWith(ref);
  });
});
