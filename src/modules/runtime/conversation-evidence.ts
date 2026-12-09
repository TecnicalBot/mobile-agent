import type { StoredMessage, ToolExecutionRecord, WorkspaceFile } from "@/core/types/app-state";
import { renderPrompt } from "@/modules/prompts";
import attachmentInspectionPrompt from "@/modules/prompts/text/attachment-inspection.md";
import conversationEvidencePrompt from "@/modules/prompts/text/conversation-evidence.md";
import resumeContinuationPrompt from "@/modules/prompts/text/resume-continuation.md";

function parseInput(record: ToolExecutionRecord): Record<string, unknown> {
  try { return JSON.parse(record.inputSummary); } catch { return {}; }
}

export function loadedSkillNames(messages: StoredMessage[]): string[] {
  return [...new Set(messages.filter((m) => m.role === "assistant").flatMap((m) =>
    (m.metadata?.toolExecutions ?? []).flatMap((r) => {
      if (r.status !== "completed" || r.toolName !== "skill") return [];
      const name = parseInput(r).name;
      return typeof name === "string" ? [name] : [];
    }),
  ))];
}

/** Restore evidence, not arbitrary historical tool commands or binary payloads.
 * Exact long results are linked; the context remains bounded per message. */
export function mediaEvidenceForMessage(message: StoredMessage, files: Map<string, WorkspaceFile>): string {
  const entries = (message.metadata?.toolExecutions ?? []).filter((r) =>
    r.status === "completed" && ["getVideoFrame", "transcribeAudio", "analyzeAudio", "previewScene", "previewMix"].includes(r.toolName),
  ).map((r) => {
    const args = parseInput(r);
    const sourceId = r.mediaResult?.sourceFileId ?? args.fileId;
    const source = typeof sourceId === "string" ? files.get(sourceId) : undefined;
    const version = r.mediaResult?.sourceUpdatedAt ?? r.createdAt;
    const changed = source && version && Date.parse(source.updatedAt) > Date.parse(version);
    return {
      tool: r.toolName,
      input: args,
      ...(changed ? { warning: "Source changed since this inspection; do not reuse it as current evidence." } : {}),
      ...(r.mediaResult ? { savedResult: `workspace://${r.mediaResult.resultFileId}` } : {}),
      summary: r.outputSummary,
      ...(r.toolName === "transcribeAudio" && r.preview?.text ? { transcriptExcerpt: r.preview.text.slice(0, 4000) } : {}),
    };
  });
  if (!entries.length) return "";
  // Select whole entries, rather than truncating JSON midway through a record.
  const kept: typeof entries = [];
  let size = 0;
  for (const entry of entries.slice().reverse()) {
    const length = JSON.stringify(entry).length;
    if (size + length > 16000) continue;
    kept.unshift(entry);
    size += length;
  }
  return renderPrompt(conversationEvidencePrompt, {
    evidence: JSON.stringify(kept),
  }).trim();
}

/** Recovery placeholders are not real assistant progress. */
const RECOVERY_PLACEHOLDERS = new Set([
  "Stopped.",
  "Generation interrupted. Send again to retry.",
  "This response took too long and was stopped. Try again.",
  "Stopped after reaching the tool-step safety limit. Ask me to continue.",
  "The requested tool actions completed, but the model did not provide a final response. Please ask me to continue.",
  "The model completed without returning text.",
]);

/** Keep the interrupted reply on resume, but not the placeholder shown when
 * nothing had streamed yet. */
export function resumedAssistantText(content: string): string {
  const trimmed = content.trim();
  return RECOVERY_PLACEHOLDERS.has(trimmed) ||
    trimmed.startsWith("Something went wrong:")
    ? ""
    : content;
}

const RESUME_CONTEXT_CHARS = 16_000;
const RESUME_PREVIEW_CHARS = 6_000;

function resumeToolEntry(record: ToolExecutionRecord) {
  const entry: Record<string, unknown> = {
    tool: record.toolName,
    status: record.status,
    input: parseInput(record),
  };

  if (record.status === "running") {
    entry.note =
      "Interrupted before it finished; its result is unknown. Retry it only if the task still needs it.";
  } else if (record.status === "failed") {
    entry.error = record.error ?? "unknown error";
    entry.note = "This step did not succeed; do not treat it as done.";
  } else if (record.toolName === "skill") {
    entry.note =
      "Instructions are restored in the system prompt; do not load this skill again.";
  } else {
    if (record.outputSummary) {
      entry.result = record.outputSummary;
    }
    // File reads and skill support files are only recoverable through the
    // trace preview; keep enough to avoid reading them again.
    if (record.preview?.text) {
      entry.preview = record.preview.text.slice(0, RESUME_PREVIEW_CHARS);
    }
  }

  return entry;
}

/** Tell a resumed run what the stopped attempt already did, so it continues
 * instead of restarting the task and re-reading everything. */
export function resumeContinuationContext(input: {
  toolExecutions: ToolExecutionRecord[];
}): string {
  const entries = input.toolExecutions.map(resumeToolEntry);
  const kept: string[] = [];
  let size = 0;
  // Keep the most recent entries; older ones are the least relevant to the
  // step the run was stopped on.
  for (const entry of entries.slice().reverse()) {
    const text = JSON.stringify(entry);
    if (size + text.length > RESUME_CONTEXT_CHARS) continue;
    kept.unshift(text);
    size += text.length;
  }

  return renderPrompt(resumeContinuationPrompt, {
    context:
      kept.length > 0
        ? kept.join("\n")
        : "No completed tool results were saved from the stopped attempt. Use the conversation state and your unfinished reply above.",
  }).trim();
}

export function attachmentInspectionContext(files: WorkspaceFile[]): string {
  return renderPrompt(attachmentInspectionPrompt, {
    files: [...new Map(files.map((f) => [f.id, f])).values()]
      .map(
        (f) =>
          `- ${JSON.stringify(f.displayName)} (${f.mimeType ?? "file"}, fileId: ${f.id})`,
      )
      .join("\n"),
  }).trim();
}
