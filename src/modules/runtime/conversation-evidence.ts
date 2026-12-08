import type { StoredMessage, ToolExecutionRecord, WorkspaceFile } from "@/core/types/app-state";
import { renderPrompt } from "@/modules/prompts";
import attachmentInspectionPrompt from "@/modules/prompts/text/attachment-inspection.md";
import conversationEvidencePrompt from "@/modules/prompts/text/conversation-evidence.md";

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
