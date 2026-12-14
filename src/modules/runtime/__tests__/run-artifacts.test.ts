import { describe, expect, it, vi } from "vitest";

import type { AgentRun, ResolvedModel } from "@/core/types/app-state";

import { buildModelPromptArtifact } from "../run-artifacts";

vi.mock("expo-crypto", () => ({
  randomUUID: () => "00000000-0000-4000-8000-000000000000",
}));

const model = {
  label: "Test Model",
  modelId: "test-model",
  providerId: "test",
  providerLabel: "Test",
  supportsAudioInput: true,
  supportsImageGeneration: false,
  supportsImageInput: true,
  supportsTools: true,
  supportsVideoInput: true,
} as unknown as ResolvedModel;

const run = {
  conversationId: "conv-1",
  fileContextSource: "workspace",
  id: "run-1",
  startedAt: "2026-01-01T00:00:00.000Z",
} as AgentRun;

describe("buildModelPromptArtifact", () => {
  it("describes binary attachments instead of serializing every byte", () => {
    const artifact = buildModelPromptArtifact({
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: "look at this" },
            {
              type: "file",
              data: new Uint8Array(4 * 1024 * 1024),
              filename: "photo.jpg",
              mediaType: "image/jpeg",
            },
          ],
        },
      ],
      model,
      run,
    });

    expect(artifact.content).toContain("look at this");
    expect(artifact.content).toContain("photo.jpg");
    expect(artifact.content).toContain("binary data omitted: 4194304 bytes");
    // A serialized typed array is ~14x its size; the artifact must stay tiny.
    expect(artifact.content.length).toBeLessThan(20_000);
  });

  it("truncates oversized text instead of copying it whole", () => {
    const artifact = buildModelPromptArtifact({
      messages: [{ role: "user", content: "x".repeat(50_000) }],
      model,
      run,
    });

    expect(artifact.content.length).toBeLessThan(30_000);
    expect(artifact.content).toContain("[truncated 30000 characters]");
  });

  it("keeps ordinary text messages intact", () => {
    const artifact = buildModelPromptArtifact({
      messages: [
        { role: "system", content: "You are helpful." },
        { role: "user", content: "Hello" },
      ],
      model,
      run,
    });

    expect(artifact.content).toContain("You are helpful.");
    expect(artifact.content).toContain("Hello");
    expect(artifact.content).not.toContain("truncated");
  });
});
