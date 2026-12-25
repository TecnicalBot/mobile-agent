import type { GenerateModelTextStreamParams } from "@/modules/runtime/drivers/types";

// The SDK's model table does not yet recognize Haiku 5.5 or Opus 5.
// Keep this compatibility list scoped to documented adaptive-thinking models:
// https://platform.claude.com/docs/en/build-with-claude/thinking/reference/configuration
const ADAPTIVE_MODEL_PREFIXES = [
  "claude-sonnet-4-6",
  "claude-opus-4-6",
  "claude-opus-4-7",
  "claude-opus-4-8",
  "claude-haiku-5-5",
  "claude-sonnet-5",
  "claude-opus-5",
  "claude-fable-5",
  "claude-mythos-5",
  "claude-mythos-preview",
];

const ALWAYS_THINKING_MODEL_PREFIXES = [
  "claude-sonnet-5-5",
  "claude-sonnet-5-6",
  "claude-opus-5-5",
  "claude-opus-5-6",
  "claude-fable-5",
  "claude-mythos-5",
  "claude-mythos-preview",
];

function matchesModelPrefix(modelId: string, prefixes: string[]) {
  const id = modelId.toLowerCase().split("/").at(-1) ?? "";
  return prefixes.some((prefix) => id === prefix || id.startsWith(`${prefix}-`));
}

export function isAdaptiveAnthropicModel(modelId: string) {
  return matchesModelPrefix(modelId, ADAPTIVE_MODEL_PREFIXES);
}

export function prepareAnthropicReasoning(
  params: GenerateModelTextStreamParams,
): GenerateModelTextStreamParams {
  const { model, reasoning } = params;
  if (
    !isAdaptiveAnthropicModel(model.modelId) ||
    reasoning === undefined ||
    reasoning === "provider-default"
  ) {
    return params;
  }

  if (
    reasoning === "none" &&
    matchesModelPrefix(model.modelId, ALWAYS_THINKING_MODEL_PREFIXES)
  ) {
    throw new Error(
      `${model.modelId} cannot turn thinking off. Choose Minimal or a higher reasoning level.`,
    );
  }

  const options =
    (params.providerOptions?.anthropic as Record<string, unknown> | undefined) ??
    {};
  const thinking = options.thinking as Record<string, unknown> | undefined;
  const is46 = matchesModelPrefix(model.modelId, [
    "claude-sonnet-4-6",
    "claude-opus-4-6",
  ]);
  const effort =
    reasoning === "none" || reasoning === "minimal"
      ? "low"
      : reasoning === "xhigh" &&
          (is46 || matchesModelPrefix(model.modelId, ["claude-mythos-preview"]))
        ? "max"
        : reasoning;

  return {
    ...params,
    // Modern Claude models reject custom sampling even with thinking off.
    temperature: is46 ? params.temperature : undefined,
    providerOptions: {
      ...params.providerOptions,
      anthropic: {
        ...options,
        thinking:
          reasoning === "none"
            ? { type: "disabled" }
            : {
                type: "adaptive",
                ...(thinking?.type === "adaptive" && thinking.display !== undefined
                  ? { display: thinking.display }
                  : {}),
              },
        effort,
      },
    },
  };
}
