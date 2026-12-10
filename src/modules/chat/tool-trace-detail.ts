import type { ToolExecutionRecord } from "@/core/types/app-state";
import { hasLegacyToolResource } from "./tool-resource";

/**
 * Whether expanding a trace row would show anything at all. Rows that fail
 * this are rendered as plain lines: no chevron, no press target, so the UI
 * never promises detail that does not exist.
 *
 * A running record has no output yet, so the caller decides separately whether
 * it is still expandable (its detail streams in later).
 */
export function toolTraceHasDetail(record: ToolExecutionRecord): boolean {
  if (record.error) {
    return true;
  }

  // Delegation's detail is the link into the child chat, not a tool summary.
  if (record.toolName === "task") {
    return Boolean(record.subagent?.conversationId);
  }

  if (record.termux || record.diff || record.preview || record.outputData !== undefined) {
    return true;
  }

  if (record.outputSummary?.trim()) {
    return true;
  }

  return hasLegacyToolResource(record);
}
