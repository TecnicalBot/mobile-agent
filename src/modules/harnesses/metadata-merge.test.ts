import { describe, expect, it } from "vitest";

import type {
  MessageMetadata,
  ToolExecutionRecord,
} from "@/core/types/app-state";

import { mergeHarnessMetadata } from "./metadata-merge";

function tool(
  id: string,
  overrides: Partial<ToolExecutionRecord> = {},
): ToolExecutionRecord {
  return {
    id,
    toolName: "read",
    status: "completed",
    inputSummary: "{}",
    outputSummary: "done",
    error: null,
    createdAt: "2026-01-01T00:00:01.000Z",
    traceOrder: 1,
    ...overrides,
  };
}

describe("mergeHarnessMetadata", () => {
  it("keeps tool traces the remote snapshot no longer includes", () => {
    const local: MessageMetadata = {
      toolExecutions: [tool("a"), tool("b")],
      toolRunAnchors: [
        { executionId: "a", textOffset: 0 },
        { executionId: "b", textOffset: 12 },
      ],
    };
    const remote: MessageMetadata = { toolExecutions: [tool("a")] };

    const merged = mergeHarnessMetadata(local, remote);

    expect(merged?.toolExecutions?.map((record) => record.id)).toEqual([
      "a",
      "b",
    ]);
    expect(merged?.toolRunAnchors).toHaveLength(2);
  });

  it("lets the remote update win while keeping pruned preview detail", () => {
    const local: MessageMetadata = {
      toolExecutions: [
        tool("a", {
          status: "running",
          outputSummary: "partial output",
          preview: { title: "read", text: "full output", uri: "media://a.png" },
        }),
      ],
    };
    const remote: MessageMetadata = {
      toolExecutions: [
        tool("a", {
          status: "completed",
          outputSummary: null,
          preview: { title: "read" },
        }),
      ],
    };

    const merged = mergeHarnessMetadata(local, remote);
    const record = merged?.toolExecutions?.[0];

    expect(record?.status).toBe("completed");
    expect(record?.outputSummary).toBe("partial output");
    expect(record?.preview?.text).toBe("full output");
    expect(record?.preview?.uri).toBe("media://a.png");
  });

  it("keeps reasoning blocks the host pruned or truncated", () => {
    const local: MessageMetadata = {
      reasoning: [
        {
          id: "r1",
          text: "the complete thought",
          startedAt: "2026-01-01T00:00:00.000Z",
          completedAt: "2026-01-01T00:00:02.000Z",
          traceOrder: 0,
        },
      ],
    };
    const remote: MessageMetadata = {
      reasoning: [
        {
          id: "r1",
          text: "the",
          startedAt: "2026-01-01T00:00:00.000Z",
          completedAt: null,
          traceOrder: 0,
        },
      ],
    };

    const merged = mergeHarnessMetadata(local, remote);

    expect(merged?.reasoning?.[0]?.text).toBe("the complete thought");
    expect(merged?.reasoning?.[0]?.completedAt).toBeNull();
  });

  it("uses the remote copy when the phone has nothing to preserve", () => {
    const remote: MessageMetadata = {
      toolExecutions: [tool("a")],
      agentName: "OpenCode",
    };

    expect(mergeHarnessMetadata(null, remote)).toBe(remote);
    expect(mergeHarnessMetadata({ agentName: "OpenCode" }, remote)).toBe(remote);
    expect(mergeHarnessMetadata(remote, null)).toBe(remote);
  });

  it("keeps local-only tool records in trace order", () => {
    const merged = mergeHarnessMetadata(
      {
        toolExecutions: [
          tool("early", { traceOrder: 1 }),
          tool("late", { traceOrder: 3 }),
        ],
      },
      { toolExecutions: [tool("middle", { traceOrder: 2 })] },
    );

    expect(merged?.toolExecutions?.map((record) => record.id)).toEqual([
      "early",
      "middle",
      "late",
    ]);
  });
});
