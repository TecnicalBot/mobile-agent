import { describe, expect, it } from "vitest";

import {
  ACP_DEFAULT_MODEL_ID,
  acpModelSelection,
  acpModels,
} from "@/modules/harnesses/acp-presentation";

describe("ACP model catalog", () => {
  it("prefers the agent's advertised models", () => {
    expect(
      acpModels({
        models: {
          availableModels: [
            { modelId: "model-a", name: "Model A" },
            { modelId: "model-b", name: "Model B" },
          ],
          currentModelId: "model-a",
        },
      }),
    ).toEqual([
      { modelId: "model-a", name: "Model A" },
      { modelId: "model-b", name: "Model B" },
    ]);
  });

  it("reads models from a config option", () => {
    expect(
      acpModels({
        configOptions: [
          {
            id: "model",
            name: "Model",
            category: "model",
            type: "select",
            currentValue: "model-a",
            options: [
              { value: "model-a", name: "Model A" },
              { value: "model-b", name: "Model B" },
            ],
          },
        ],
      }),
    ).toEqual([
      { modelId: "model-a", name: "Model A" },
      { modelId: "model-b", name: "Model B" },
    ]);
  });

  it("exposes a current model that has no alternatives", () => {
    expect(
      acpModels({
        models: { availableModels: [], currentModelId: "agent-default" },
      }),
    ).toEqual([{ modelId: "agent-default", name: "agent-default" }]);
  });

  it("adds a selectable default when the agent has no model picker", () => {
    const models = acpModels({});

    expect(models).toHaveLength(1);
    expect(models[0]).toMatchObject({
      modelId: ACP_DEFAULT_MODEL_ID,
      name: "Agent default",
    });
  });

  it("keeps model and thinking selections separate", () => {
    expect(
      acpModelSelection(
        { modelId: "model-a-high", name: "Model A High" },
        [
          {
            id: "model",
            name: "Model",
            category: "model",
            type: "select",
            currentValue: "model-a",
            options: [
              { value: "model-a", name: "Model A" },
              { value: "model-b", name: "Model B" },
            ],
          },
          {
            id: "thought_level",
            name: "Thinking",
            category: "thought_level",
            type: "select",
            currentValue: "low",
            options: [
              { value: "low", name: "Low" },
              { value: "high", name: "High" },
            ],
          },
        ],
      ),
    ).toEqual({ modelValue: "model-a", thoughtValue: "high" });
  });
});
