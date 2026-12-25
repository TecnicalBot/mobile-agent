import { createAnthropic } from "@ai-sdk/anthropic";
import { describe, expect, it, vi } from "vitest";

import {
  isAdaptiveAnthropicModel,
  prepareAnthropicReasoning,
} from "@/modules/providers/anthropic-reasoning";
import { resolveModelProfile } from "@/modules/providers/profile";
import type { GenerateModelTextStreamParams } from "@/modules/runtime/drivers/types";

function params(
  modelId: string,
  extra: Partial<GenerateModelTextStreamParams> = {},
): GenerateModelTextStreamParams {
  return {
    model: { modelId },
    reasoning: "medium",
    ...extra,
  } as GenerateModelTextStreamParams;
}

describe("Anthropic reasoning compatibility", () => {
  it.each([
    "claude-haiku-5-5",
    "claude-haiku-5-5-20261201",
    "claude-opus-5",
    "claude-opus-5-5",
    "claude-opus-5-6",
    "claude-sonnet-5-5",
    "claude-fable-5-2",
    "claude-mythos-5",
    "claude-mythos-preview",
    "claude-opus-4-7",
    "claude-sonnet-4-6",
    "anthropic/claude-haiku-5-5",
  ])("uses adaptive thinking and effort for %s", (modelId) => {
    expect(prepareAnthropicReasoning(params(modelId)).providerOptions).toEqual({
      anthropic: { thinking: { type: "adaptive" }, effort: "medium" },
    });
  });

  it.each([
    "claude-haiku-4-5",
    "claude-opus-4-5-20251101",
    "claude-sonnet-4-20250514",
    "claude-3-7-sonnet-20250219",
    "claude-3-haiku-20240307",
    "claude-haiku-5-50",
    "claude-opus-50",
    "custom-model",
  ])("leaves legacy and unrecognized models to the SDK: %s", (modelId) => {
    const input = params(modelId);
    expect(isAdaptiveAnthropicModel(modelId)).toBe(false);
    expect(prepareAnthropicReasoning(input)).toBe(input);
  });

  it.each([undefined, "provider-default"] as const)(
    "preserves provider defaults when reasoning is %s",
    (reasoning) => {
      const input = params("claude-haiku-5-5", { reasoning });
      expect(prepareAnthropicReasoning(input)).toBe(input);
    },
  );

  it.each([
    ["minimal", "low"],
    ["low", "low"],
    ["medium", "medium"],
    ["high", "high"],
    ["xhigh", "xhigh"],
  ] as const)("maps %s reasoning to %s effort", (reasoning, effort) => {
    expect(
      prepareAnthropicReasoning(params("claude-haiku-5-5", { reasoning }))
        .providerOptions?.anthropic,
    ).toEqual({ thinking: { type: "adaptive" }, effort });
  });

  it.each(["claude-opus-4-6", "claude-sonnet-4-6", "claude-mythos-preview"])(
    "uses max rather than unsupported xhigh effort for %s",
    (modelId) => {
      expect(
        prepareAnthropicReasoning(params(modelId, { reasoning: "xhigh" }))
          .providerOptions?.anthropic,
      ).toEqual({ thinking: { type: "adaptive" }, effort: "max" });
    },
  );

  it.each(["claude-haiku-5-5", "claude-opus-5", "claude-sonnet-5"])(
    "can still turn thinking off on %s",
    (modelId) => {
      expect(
        prepareAnthropicReasoning(params(modelId, { reasoning: "none" }))
          .providerOptions?.anthropic,
      ).toEqual({ thinking: { type: "disabled" }, effort: "low" });
    },
  );

  it.each(["claude-opus-5-5", "claude-sonnet-5-5", "claude-fable-5"])(
    "explains unsupported thinking-off requests for %s",
    (modelId) => {
      expect(() =>
        prepareAnthropicReasoning(params(modelId, { reasoning: "none" })),
      ).toThrow("Choose Minimal or a higher reasoning level");
    },
  );

  it("preserves unrelated options without mutating the request", () => {
    const input = params("claude-haiku-5-5", {
      providerOptions: {
        other: { enabled: true },
        anthropic: {
          sendReasoning: false,
          thinking: { type: "enabled", budgetTokens: 2048 },
        },
      },
    });
    const original = structuredClone(input);
    expect(prepareAnthropicReasoning(input).providerOptions).toEqual({
      other: { enabled: true },
      anthropic: {
        sendReasoning: false,
        thinking: { type: "adaptive" },
        effort: "medium",
      },
    });
    expect(input).toEqual(original);
  });

  it("keeps an explicitly selected adaptive display mode", () => {
    const input = params("claude-haiku-5-5", {
      providerOptions: {
        anthropic: { thinking: { type: "adaptive", display: "omitted" } },
      },
    });
    expect(
      prepareAnthropicReasoning(input).providerOptions?.anthropic,
    ).toEqual({
      thinking: { type: "adaptive", display: "omitted" },
      effort: "medium",
    });
  });

  it("omits unsupported sampling on modern models even with thinking off", () => {
    expect(
      prepareAnthropicReasoning(
        params("claude-haiku-5-5", { reasoning: "none", temperature: 0.4 }),
      ).temperature,
    ).toBeUndefined();
    expect(
      prepareAnthropicReasoning(
        params("claude-sonnet-4-6", { reasoning: "none", temperature: 0.4 }),
      ).temperature,
    ).toBe(0.4);
  });

  it("recognizes custom adaptive Claude models as reasoning-capable", () => {
    expect(
      resolveModelProfile({
        authType: "apiKey",
        family: "anthropic",
        modelId: "claude-haiku-5-5",
      }).capabilities.reasoning,
    ).toBe(true);
    expect(
      resolveModelProfile({
        authType: "apiKey",
        family: "anthropic",
        modelId: "claude-haiku-5-5",
        hintCapabilities: { reasoning: false },
      }).capabilities.reasoning,
    ).toBe(false);
  });
});

describe.each(["streaming", "non-streaming"])(
  "serialized Anthropic requests (%s)",
  (mode) => {
    it.each(["claude-haiku-5-5", "claude-opus-5-5", "claude-sonnet-5-5"])(
      "does not let the installed SDK send legacy thinking for %s",
      async (modelId) => {
        const fetch = vi.fn(async () =>
          mode === "streaming"
            ? new Response("data: [DONE]\n\n", {
                headers: { "content-type": "text/event-stream" },
              })
            : new Response(
                JSON.stringify({
                  id: "msg_test",
                  type: "message",
                  role: "assistant",
                  model: modelId,
                  content: [{ type: "text", text: "ok" }],
                  stop_reason: "end_turn",
                  stop_sequence: null,
                  usage: { input_tokens: 1, output_tokens: 1 },
                }),
                { headers: { "content-type": "application/json" } },
              ),
        );
        const provider = createAnthropic({ apiKey: "test-key", fetch });
        const prepared = prepareAnthropicReasoning(params(modelId));
        const options = {
          prompt: [{
            role: "user" as const,
            content: [{ type: "text" as const, text: "Hello" }],
          }],
          reasoning: prepared.reasoning,
          providerOptions: prepared.providerOptions as never,
        };
        if (mode === "streaming") {
          const { stream } = await provider(modelId).doStream(options);
          await stream.cancel();
        } else {
          await provider(modelId).doGenerate(options);
        }
        const [, request] = fetch.mock.calls[0] as unknown as [
          unknown,
          RequestInit,
        ];
        const body = JSON.parse(request.body as string);
        expect(body.thinking).toEqual({ type: "adaptive" });
        expect(body.output_config).toEqual({ effort: "medium" });
        expect(body.thinking).not.toHaveProperty("budget_tokens");
      },
    );
  },
);
