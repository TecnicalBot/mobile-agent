import type { ToolExecutionRecord } from "@/core/types/app-state";
import { persistInlineImage } from "@/core/services/tool-media";
import { summarizeValue } from "@/modules/tools/built-in/shared";
import {
  buildToolPreview,
  type ToolPreviewContentPart,
} from "@/modules/tools/tool-preview";

export type HarnessToolExecutionInput = {
  id?: string;
  toolName: string;
  status: ToolExecutionRecord["status"];
  traceOrder?: number;
  input?: unknown;
  content?: readonly ToolPreviewContentPart[] | null;
  error?: string | null;
  createdAt: string;
  /** Only set for harnesses whose `file://` content lives on this phone. */
  allowFileImages?: boolean;
};

/**
 * Normalize a remote tool call into the same trace record the direct runtime
 * persists. Harness adapters only map their protocol into this shape; titles,
 * truncation, text previews, and safe image handling stay shared.
 */
export function presentHarnessToolExecution(
  input: HarnessToolExecutionInput,
): ToolExecutionRecord {
  // Harness image results arrive inline as base64. Message metadata is written
  // on every poll and kept in memory by every snapshot, so the bytes go to the
  // media directory and the trace only references the file.
  const content = (input.content ?? []).map((item) =>
    item.type === "file" ? { ...item, uri: persistInlineImage(item.uri) } : item,
  );
  return {
    ...(input.id ? { id: input.id } : {}),
    toolName: input.toolName,
    ...(input.traceOrder !== undefined ? { traceOrder: input.traceOrder } : {}),
    status: input.status,
    // Remote harness content can be an entire file or command log. Persisting
    // that verbatim in message metadata made heavy sessions grow without bound
    // (each poll rewrote the JSON and every snapshot kept a copy in JS). Bound
    // the summaries exactly like direct tools; the expanded trace still shows
    // up to TOOL_PREVIEW_TEXT_LIMIT via `preview.text`.
    inputSummary: input.input === undefined ? "" : summarizeValue(input.input),
    outputSummary:
      input.content === undefined || input.content === null
        ? null
        : summarizeValue(
            content
              .map((item) =>
                item.type === "text"
                  ? item.text
                  : `[file] ${item.name?.trim() || item.mime}`,
              )
              .join("\n"),
          ),
    error: input.error ?? null,
    createdAt: input.createdAt,
    preview: buildToolPreview({
      fallbackTitle: input.toolName,
      input: input.input,
      content,
      allowFileImages: input.allowFileImages,
    }),
  };
}
