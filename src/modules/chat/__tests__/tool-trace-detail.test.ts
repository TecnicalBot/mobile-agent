import { describe, expect, it } from "vitest";
import type { ToolExecutionRecord } from "@/core/types/app-state";
import { toolTraceHasDetail } from "../tool-trace-detail";

const record = (
  extra: Partial<ToolExecutionRecord> = {},
): ToolExecutionRecord => ({
  toolName: "shell",
  status: "completed",
  inputSummary: "{}",
  outputSummary: null,
  error: null,
  createdAt: "2026-10-19T10:00:00.000Z",
  ...extra,
});

describe("toolTraceHasDetail", () => {
  it("treats a captured output summary as detail", () => {
    expect(toolTraceHasDetail(record({ outputSummary: "build passed" }))).toBe(true);
  });

  it("ignores an empty or whitespace output summary", () => {
    expect(toolTraceHasDetail(record({ outputSummary: "   " }))).toBe(false);
  });

  it("keeps a running call without output closed (it streams later)", () => {
    expect(toolTraceHasDetail(record({ status: "running" }))).toBe(false);
  });

  it("treats errors, diffs, previews and structured results as detail", () => {
    expect(toolTraceHasDetail(record({ error: "boom" }))).toBe(true);
    expect(toolTraceHasDetail(record({ diff: "+a\n-b" }))).toBe(true);
    expect(
      toolTraceHasDetail(record({ preview: { title: "Searched the web" } })),
    ).toBe(true);
    expect(toolTraceHasDetail(record({ outputData: 0 }))).toBe(true);
  });

  it("only expands a delegated task once it has a child chat", () => {
    expect(toolTraceHasDetail(record({ toolName: "task" }))).toBe(false);
    expect(
      toolTraceHasDetail(
        record({
          toolName: "task",
          subagent: { agentName: "general", conversationId: "c1", description: "" },
        }),
      ),
    ).toBe(true);
  });

  it("falls back to the legacy workspace resource for old records", () => {
    expect(
      toolTraceHasDetail(
        record({
          toolName: "read",
          inputSummary: '{"fileId":"file-1"}',
        }),
      ),
    ).toBe(true);
  });
});
