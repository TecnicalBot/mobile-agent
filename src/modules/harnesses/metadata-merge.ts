import type {
  MessageMetadata,
  ReasoningBlock,
  ToolExecutionRecord,
} from "@/core/types/app-state";

type Anchor = { executionId: string; textOffset: number };

function lengthOf(value: unknown): number {
  return typeof value === "string" ? value.length : 0;
}

function mergePreview(
  local: ToolExecutionRecord["preview"],
  remote: ToolExecutionRecord["preview"],
): ToolExecutionRecord["preview"] {
  if (!local) return remote;
  if (!remote) return local;

  // Hosts prune tool payloads once they leave the active window. Keep the
  // details the phone already has instead of overwriting them with blanks.
  return {
    ...local,
    ...remote,
    title: remote.title || local.title,
    text: (remote.text?.length ?? 0) >= (local.text?.length ?? 0)
      ? remote.text ?? local.text
      : local.text,
    uri: remote.uri ?? local.uri,
    mimeType: remote.mimeType ?? local.mimeType,
    truncated: remote.truncated ?? local.truncated,
    images:
      remote.images && remote.images.length >= (local.images?.length ?? 0)
        ? remote.images
        : local.images,
  };
}

function mergeToolRecord(
  local: ToolExecutionRecord,
  remote: ToolExecutionRecord,
): ToolExecutionRecord {
  return {
    ...local,
    ...remote,
    inputSummary:
      remote.inputSummary || local.inputSummary,
    outputSummary:
      lengthOf(remote.outputSummary) >= lengthOf(local.outputSummary)
        ? remote.outputSummary
        : local.outputSummary,
    error: remote.error ?? local.error,
    diff: remote.diff ?? local.diff,
    diffStat: remote.diffStat ?? local.diffStat,
    outputData: remote.outputData ?? local.outputData,
    termux: remote.termux ?? local.termux,
    mediaResult: remote.mediaResult ?? local.mediaResult,
    subagent: remote.subagent ?? local.subagent,
    announcement: remote.announcement ?? local.announcement,
    preview: mergePreview(local.preview, remote.preview),
  };
}

/**
 * Merge the tool/reasoning detail a phone row already has into a freshly
 * presented harness row. OpenCode and ACP both ingest snapshots with a sliding
 * window; a host that drops or prunes an older part must not erase the trace
 * the phone already persisted. The remote copy still wins for anything it
 * reports (status, output, new steps).
 */
export function mergeHarnessMetadata(
  local: MessageMetadata | null | undefined,
  remote: MessageMetadata | null | undefined,
): MessageMetadata | null {
  if (!local) return remote ?? null;
  if (!remote) return local;

  const localTools = local.toolExecutions ?? [];
  const localReasoning = local.reasoning ?? [];
  if (
    localTools.length === 0 &&
    localReasoning.length === 0 &&
    (local.toolRunAnchors?.length ?? 0) === 0 &&
    (local.termuxRunAnchors?.length ?? 0) === 0
  ) {
    return remote;
  }

  const localToolsByID = new Map(
    localTools.flatMap((record) =>
      record.id ? ([[record.id, record]] as const) : [],
    ),
  );
  const remoteToolIDs = new Set<string>();
  const mergedTools: ToolExecutionRecord[] = [];
  for (const record of remote.toolExecutions ?? []) {
    const localRecord = record.id ? localToolsByID.get(record.id) : undefined;
    mergedTools.push(localRecord ? mergeToolRecord(localRecord, record) : record);
    if (record.id) remoteToolIDs.add(record.id);
  }
  for (const record of localTools) {
    // A record without an id cannot be correlated, but it is still history.
    if (!record.id || !remoteToolIDs.has(record.id)) mergedTools.push(record);
  }
  mergedTools.sort((left, right) => {
    const leftOrder = left.traceOrder ?? Number.POSITIVE_INFINITY;
    const rightOrder = right.traceOrder ?? Number.POSITIVE_INFINITY;
    return leftOrder - rightOrder ||
      Date.parse(left.createdAt) - Date.parse(right.createdAt);
  });

  const localReasoningByID = new Map(
    localReasoning.map((block) => [block.id, block] as const),
  );
  const remoteReasoningIDs = new Set<string>();
  const mergedReasoning: ReasoningBlock[] = [];
  for (const block of remote.reasoning ?? []) {
    const localBlock = localReasoningByID.get(block.id);
    mergedReasoning.push(
      localBlock && localBlock.text.length > block.text.length
        ? { ...block, text: localBlock.text }
        : block,
    );
    remoteReasoningIDs.add(block.id);
  }
  for (const block of localReasoning) {
    if (!remoteReasoningIDs.has(block.id)) mergedReasoning.push(block);
  }
  mergedReasoning.sort(
    (left, right) =>
      (left.traceOrder ?? Number.POSITIVE_INFINITY) -
        (right.traceOrder ?? Number.POSITIVE_INFINITY) ||
      Date.parse(left.startedAt) - Date.parse(right.startedAt),
  );

  const mergeAnchors = (left: Anchor[] | undefined, right: Anchor[] | undefined) => {
    const byID = new Map<string, Anchor>();
    for (const anchor of left ?? []) byID.set(anchor.executionId, anchor);
    for (const anchor of right ?? []) byID.set(anchor.executionId, anchor);
    return [...byID.values()];
  };

  return {
    ...remote,
    ...(mergedTools.length > 0 ? { toolExecutions: mergedTools } : {}),
    ...(mergedReasoning.length > 0 ? { reasoning: mergedReasoning } : {}),
    ...((local.toolRunAnchors?.length ?? 0) > 0 ||
    (remote.toolRunAnchors?.length ?? 0) > 0
      ? {
          toolRunAnchors: mergeAnchors(
            local.toolRunAnchors,
            remote.toolRunAnchors,
          ),
        }
      : {}),
    ...((local.termuxRunAnchors?.length ?? 0) > 0 ||
    (remote.termuxRunAnchors?.length ?? 0) > 0
      ? {
          termuxRunAnchors: mergeAnchors(
            local.termuxRunAnchors,
            remote.termuxRunAnchors,
          ),
        }
      : {}),
  };
}
