import { describe, expect, it } from "vitest";

import type {
  MessageMetadata,
  ReasoningBlock,
  TodoListItem,
  ToolExecutionRecord,
} from "@/core/types/app-state";

import { carryActiveSteps, detachActiveSteps } from "./steer-split";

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

function reasoning(
  id: string,
  overrides: Partial<ReasoningBlock> = {},
): ReasoningBlock {
  return {
    id,
    text: "thinking",
    startedAt: "2026-01-01T00:00:00.000Z",
    completedAt: "2026-01-01T00:00:02.000Z",
    traceOrder: 0,
    ...overrides,
  };
}

function todo(
  id: string,
  overrides: Partial<TodoListItem> = {},
): TodoListItem {
  return {
    id,
    title: "Investigate",
    status: "in_progress",
    createdAt: "2026-01-01T00:00:00.000Z",
    completedAt: null,
    ...overrides,
  };
}

describe("detachActiveSteps", () => {
  it("leaves in-flight tool rows and their anchors off the frozen segment", () => {
    const metadata: MessageMetadata = {
      toolExecutions: [
        tool("done"),
        tool("running", { status: "running", outputSummary: null }),
      ],
      toolRunAnchors: [
        { executionId: "done", textOffset: 0 },
        { executionId: "running", textOffset: 10 },
      ],
      termuxRunAnchors: [{ executionId: "running", textOffset: 12 }],
    };

    const { frozen, carriedToolIds } = detachActiveSteps(metadata);

    expect(frozen?.toolExecutions?.map((record) => record.id)).toEqual([
      "done",
    ]);
    expect(frozen?.toolRunAnchors).toEqual([
      { executionId: "done", textOffset: 0 },
    ]);
    expect(frozen?.termuxRunAnchors).toBeUndefined();
    expect([...carriedToolIds]).toEqual(["running"]);
  });

  it("keeps an unfinished reasoning block with the continuation", () => {
    const metadata: MessageMetadata = {
      reasoning: [
        reasoning("finished"),
        reasoning("streaming", { completedAt: null, text: "partial" }),
      ],
    };

    const { frozen, carriedReasoningIds } = detachActiveSteps(metadata);

    expect(frozen?.reasoning?.map((block) => block.id)).toEqual(["finished"]);
    expect([...carriedReasoningIds]).toEqual(["streaming"]);
  });

  it("moves the live todo list off the frozen segment", () => {
    const metadata: MessageMetadata = {
      agentName: "OpenCode",
      todoList: [todo("a"), todo("b", { status: "completed" })],
    };

    const { frozen } = detachActiveSteps(metadata);

    expect(frozen?.todoList).toBeUndefined();
    expect(frozen?.agentName).toBe("OpenCode");
  });

  it("does not mutate the metadata it was given", () => {
    const metadata: MessageMetadata = {
      toolExecutions: [tool("running", { status: "running" })],
      todoList: [todo("a")],
    };

    detachActiveSteps(metadata);

    expect(metadata.toolExecutions).toHaveLength(1);
    expect(metadata.todoList).toHaveLength(1);
  });

  it("handles a run with no metadata", () => {
    expect(detachActiveSteps(null)).toEqual({
      carriedReasoningIds: new Set<string>(),
      carriedToolIds: new Set<string>(),
      frozen: null,
    });
  });
});

describe("carryActiveSteps", () => {
  it("drops steps already frozen onto the finished segment", () => {
    const frozen = [tool("a"), tool("b")];
    const live = [tool("a"), tool("b"), tool("c")];

    expect(carryActiveSteps(live, frozen, new Set())).toEqual([tool("c")]);
  });

  it("keeps a step that was still running when the split landed", () => {
    // The frozen segment pruned it, so the continuation must own it even
    // though it also existed before the split.
    const live = [tool("running", { status: "completed" })];
    const frozen = [tool("other")];

    expect(
      carryActiveSteps(live, frozen, new Set(["running"])),
    ).toEqual(live);
  });

  it("keeps a step the host updated while the split awaited its writes", () => {
    const frozen = [tool("a", { status: "running", outputSummary: null })];
    const live = [tool("a", { status: "completed", outputSummary: "ok" })];

    expect(carryActiveSteps(live, frozen, new Set())).toEqual(live);
  });

  it("keeps uncorrelated records without an id", () => {
    const live = [tool("x", { id: undefined })];
    const frozen = [tool("a")];

    expect(carryActiveSteps(live, frozen, new Set())).toEqual(live);
  });

  it("handles a split that had no frozen metadata", () => {
    const live = [tool("a")];

    expect(carryActiveSteps(live, undefined, new Set())).toEqual(live);
  });
});
