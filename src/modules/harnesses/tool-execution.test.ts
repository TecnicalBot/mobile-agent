import { describe, expect, it, vi } from "vitest";

import { TOOL_PREVIEW_TEXT_LIMIT } from "@/modules/tools/tool-preview";

import { presentHarnessToolExecution } from "./tool-execution";

const mocks = vi.hoisted(() => ({ writes: 0 }));

vi.mock("expo-file-system", () => ({
  Paths: { document: "file:///document" },
  Directory: class {
    get exists() {
      return true;
    }
    create() {}
  },
  File: class {
    get exists() {
      return false;
    }
    write() {
      mocks.writes += 1;
    }
  },
}));

describe("presentHarnessToolExecution", () => {
  it("bounds the persisted output summary but keeps the preview text", () => {
    const content = "x".repeat(50_000);
    const record = presentHarnessToolExecution({
      id: "tool_1",
      toolName: "read",
      status: "completed",
      input: { filePath: "/repo/big.log" },
      content: [{ type: "text", text: content }],
      createdAt: "2026-01-01T00:00:00.000Z",
    });

    expect(record.outputSummary).toHaveLength(243);
    expect(record.outputSummary?.endsWith("...")).toBe(true);
    expect(record.preview?.text).toHaveLength(TOOL_PREVIEW_TEXT_LIMIT);
    expect(record.preview?.truncated).toBe(true);
  });

  it("bounds oversized tool input summaries", () => {
    const record = presentHarnessToolExecution({
      id: "tool_2",
      toolName: "write",
      status: "completed",
      input: { path: "/repo/out.txt", content: "y".repeat(20_000) },
      content: [{ type: "text", text: "done" }],
      createdAt: "2026-01-01T00:00:00.000Z",
    });

    expect(record.inputSummary.length).toBeLessThanOrEqual(243);
    expect(record.outputSummary).toBe("done");
  });

  it("stores inline images as files instead of metadata blobs", () => {
    mocks.writes = 0;
    const record = presentHarnessToolExecution({
      id: "tool_3",
      toolName: "screenshot",
      status: "completed",
      input: { path: "/repo/shot.png" },
      content: [
        {
          type: "file",
          uri: `data:image/png;base64,${"A".repeat(2048)}`,
          mime: "image/png",
          name: "shot.png",
        },
      ],
      createdAt: "2026-01-01T00:00:00.000Z",
    });

    expect(record.preview?.uri).toMatch(/^media:\/\/[0-9a-f]+-1kw\.png$/);
    expect(mocks.writes).toBe(1);
    expect(record.outputSummary).toBe("[file] shot.png");
  });
});
