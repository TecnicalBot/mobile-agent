import type {
  MessageMetadata,
  ReasoningBlock,
  ToolExecutionRecord,
} from "@/core/types/app-state";

export type SteerSplitSnapshot = {
  /** Metadata written to the finished pre-steer segment. */
  frozen: MessageMetadata | null;
  /** Tool rows still in flight when the steer landed. */
  carriedToolIds: Set<string>;
  /** Reasoning blocks the model was still writing when the steer landed. */
  carriedReasoningIds: Set<string>;
};

/**
 * A steer splits one streaming assistant row in two. Steps that are still
 * running at the split belong to the continuation, not to the segment that is
 * being finalized: their completion (or failure) arrives after the split and
 * has to stay in the live accumulators. Copying them into the frozen row as
 * "running" made the trace freeze mid-step once the continuation dropped them.
 *
 * The todo list is live state too. Leaving it on the finished segment rendered
 * a stale copy above the steer while the running turn stopped tracking it.
 */
export function detachActiveSteps(
  metadata: MessageMetadata | null,
): SteerSplitSnapshot {
  const carriedToolIds = new Set<string>();
  const carriedReasoningIds = new Set<string>();
  if (!metadata) {
    return { carriedReasoningIds, carriedToolIds, frozen: metadata };
  }

  const frozen: MessageMetadata = { ...metadata };
  delete frozen.todoList;

  if (metadata.toolExecutions) {
    const kept = metadata.toolExecutions.filter((record) => {
      if (record.status !== "running" || !record.id) return true;
      carriedToolIds.add(record.id);
      return false;
    });
    if (kept.length > 0) frozen.toolExecutions = kept;
    else delete frozen.toolExecutions;
  }

  if (metadata.reasoning) {
    const kept = metadata.reasoning.filter((block) => {
      if (block.completedAt !== null) return true;
      carriedReasoningIds.add(block.id);
      return false;
    });
    if (kept.length > 0) frozen.reasoning = kept;
    else delete frozen.reasoning;
  }

  if (carriedToolIds.size > 0) {
    const keepAnchor = (anchor: { executionId: string }) =>
      !carriedToolIds.has(anchor.executionId);
    if (metadata.toolRunAnchors) {
      const kept = metadata.toolRunAnchors.filter(keepAnchor);
      if (kept.length > 0) frozen.toolRunAnchors = kept;
      else delete frozen.toolRunAnchors;
    }
    if (metadata.termuxRunAnchors) {
      const kept = metadata.termuxRunAnchors.filter(keepAnchor);
      if (kept.length > 0) frozen.termuxRunAnchors = kept;
      else delete frozen.termuxRunAnchors;
    }
  }

  return { carriedReasoningIds, carriedToolIds, frozen };
}

function sameStep(left: unknown, right: unknown) {
  return JSON.stringify(left) === JSON.stringify(right);
}

/**
 * Steps that must keep living on the continuation row after the split: rows
 * that were still running, rows created while the split awaited its database
 * writes, and rows the host updated in that window. Everything already frozen
 * onto the finished segment is dropped from the continuation so it renders
 * once, at its original position.
 */
export function carryActiveSteps<
  T extends { id?: string } & (ToolExecutionRecord | ReasoningBlock),
>(
  live: readonly T[],
  frozen: readonly T[] | undefined,
  carried: ReadonlySet<string>,
): T[] {
  const frozenByID = new Map<string, T>();
  for (const item of frozen ?? []) {
    if (item.id) frozenByID.set(item.id, item);
  }
  return live.filter((item) => {
    if (!item.id || carried.has(item.id)) return true;
    const previous = frozenByID.get(item.id);
    return !previous || !sameStep(previous, item);
  });
}
