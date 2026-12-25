import { beforeEach, describe, expect, it, vi } from "vitest";

import type { GenerateModelTextStreamParams } from "@/modules/runtime/drivers/types";
import { modelRuntime } from "@/modules/runtime/model-runtime";

const mocks = vi.hoisted(() => ({
  streaming: vi.fn(),
  nonStreaming: vi.fn(),
  shouldStream: vi.fn(),
}));

vi.mock("@/modules/runtime/drivers/ai-sdk-runtime", () => ({
  generateViaAISDK: mocks.streaming,
  generateViaAISDKNonStreaming: mocks.nonStreaming,
  shouldUseStreamingAISDK: mocks.shouldStream,
}));
// These providers import native OAuth helpers; Anthropic does not use them.
vi.mock("@/modules/providers/openai-client", () => ({
  createOpenAIClient: vi.fn(),
  getOpenAIProviderTools: vi.fn(),
}));
vi.mock("@/modules/providers/openai-chatgpt-oauth", () => ({
  NON_RETRYABLE_CHATGPT_SHARING_CODES: [],
}));

describe.each([true, false])("Anthropic runtime (streaming: %s)", (streaming) => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.shouldStream.mockReturnValue(streaming);
    mocks.streaming.mockResolvedValue({ text: "ok" });
    mocks.nonStreaming.mockResolvedValue({ text: "ok" });
  });

  function params(modelId: string): GenerateModelTextStreamParams {
    return {
      provider: { id: "anthropic", family: "anthropic", label: "Anthropic" },
      model: { modelId },
      reasoning: "medium",
      secretStore: { getProviderApiKey: vi.fn().mockResolvedValue("test-key") },
      messages: [],
      maxToolSteps: 1,
    } as unknown as GenerateModelTextStreamParams;
  }

  it("passes adaptive thinking to the selected driver", async () => {
    const input = params("claude-haiku-5-5");
    expect(await modelRuntime.generateTextStream(input)).toEqual({ text: "ok" });
    const selected = streaming ? mocks.streaming : mocks.nonStreaming;
    const unused = streaming ? mocks.nonStreaming : mocks.streaming;
    expect(selected).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ modelId: "claude-haiku-5-5" }),
      {
        ...input,
        temperature: undefined,
        providerOptions: {
          anthropic: { thinking: { type: "adaptive" }, effort: "medium" },
        },
      },
    );
    expect(unused).not.toHaveBeenCalled();
  });

  it("leaves legacy Claude requests unchanged", async () => {
    const input = params("claude-haiku-4-5");
    await modelRuntime.generateTextStream(input);
    const selected = streaming ? mocks.streaming : mocks.nonStreaming;
    expect(selected.mock.calls[0][1]).toBe(input);
  });
});
