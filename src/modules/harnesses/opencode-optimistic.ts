import type { SessionMessageInfo } from "@opencode/client";

import type { StoredMessage } from "@/core/types/app-state";

/** A prompt that was handed to the harness but is not in a snapshot yet. */
export type OptimisticOpenCodePrompt = {
  sessionID: string;
  /** Id used until the harness returns the real user-message id. */
  provisionalID: string;
  /** Real id once `session.prompt` resolves, when the host exposes one. */
  userID: string | null;
  /** Last message the user could see before sending. */
  previousMessageID: string | null;
  content: string;
  /** Workspace attachments sent with this prompt, kept for the bubble. */
  selectedFileIds?: string[];
  createdAt: number;
  submittedAt: number;
};

/**
 * A brand-new chat has no session id until `session.create` returns, but the
 * bubble must already be visible. The placeholder never reaches the host; it is
 * replaced with the real id before the prompt is sent.
 */
export const OPENCODE_PENDING_SESSION_PREFIX = "opencode-pending:";

export function isPendingOptimisticSession(sessionID: string): boolean {
  return sessionID.startsWith(OPENCODE_PENDING_SESSION_PREFIX);
}

function isMatchingUserMessage(
  message: SessionMessageInfo,
  prompt: OptimisticOpenCodePrompt,
): boolean {
  if (message.type !== "user") {
    return false;
  }
  if (prompt.userID && message.id === prompt.userID) {
    return true;
  }
  const target = prompt.content.trim();
  // Without readable content there is nothing to compare, so only the real id
  // may retire the optimistic row.
  return target ? message.text.trim() === target : false;
}

/**
 * OpenCode snapshots are a sliding window and the id returned by
 * `session.prompt` is not always the stored user-message id. Prefer the real
 * id, then the row that arrived after the last message the user saw, and
 * finally the newest user row when there is no anchor (a brand-new session).
 */
export function optimisticPromptPresentInSnapshot(
  messages: SessionMessageInfo[],
  prompt: OptimisticOpenCodePrompt,
): boolean {
  if (prompt.userID) {
    const byID = messages.find(
      (message) => message.type === "user" && message.id === prompt.userID,
    );
    if (byID) {
      return true;
    }
  }

  if (prompt.previousMessageID) {
    const previousIndex = messages.findIndex(
      (message) => message.id === prompt.previousMessageID,
    );
    if (previousIndex >= 0) {
      return messages
        .slice(previousIndex + 1)
        .some((message) => isMatchingUserMessage(message, prompt));
    }
  }

  const lastUser = [...messages]
    .reverse()
    .find((message) => message.type === "user");
  return lastUser ? isMatchingUserMessage(lastUser, prompt) : false;
}

// Patched rows are cached so a snapshot poll keeps the same object identity for
// an unchanged user row; chat cells are memoized on that identity.
const PROMPT_ATTACHMENT_CACHE_LIMIT = 200;
const attachmentRowCache = new Map<string, StoredMessage>();

/**
 * Not every harness version echoes prompt metadata back on the stored user
 * row. Those rows would then be missing the workspace files the user attached,
 * so the model mentions "the image above" while the chat shows nothing. Fill
 * the ids in from the phone's own record of what it sent.
 */
export function withPromptAttachments(
  messages: StoredMessage[],
  attachments: ReadonlyMap<string, readonly string[]>,
): StoredMessage[] {
  if (attachments.size === 0) {
    return messages;
  }

  let changed = false;
  const next = messages.map((message) => {
    if (
      message.role !== "user" ||
      (message.metadata?.selectedFileIds?.length ?? 0) > 0
    ) {
      return message;
    }
    const ids = attachments.get(message.id);
    if (!ids || ids.length === 0) {
      return message;
    }

    const key = `${message.id}\u0000${ids.join(",")}`;
    const cached = attachmentRowCache.get(key);
    if (cached) {
      changed = true;
      return cached;
    }

    const patched: StoredMessage = {
      ...message,
      metadata: { ...message.metadata, selectedFileIds: [...ids] },
    };
    if (attachmentRowCache.size >= PROMPT_ATTACHMENT_CACHE_LIMIT) {
      const oldest = attachmentRowCache.keys().next().value;
      if (oldest !== undefined) {
        attachmentRowCache.delete(oldest);
      }
    }
    attachmentRowCache.set(key, patched);
    changed = true;
    return patched;
  });

  return changed ? next : messages;
}

export function presentOptimisticOpenCodePrompt(
  prompt: OptimisticOpenCodePrompt,
  sequence: number,
): StoredMessage {
  const createdAt = new Date(prompt.createdAt).toISOString();
  return {
    id: prompt.userID ?? prompt.provisionalID,
    conversationId: prompt.sessionID,
    role: "user",
    content: prompt.content,
    // Attachment annotations are part of the final prompt text sent to the
    // harness, so the bubble matches the remote user row once it arrives.
    metadata:
      prompt.selectedFileIds && prompt.selectedFileIds.length > 0
        ? { selectedFileIds: prompt.selectedFileIds }
        : null,
    status: "completed",
    error: null,
    sequence,
    createdAt,
    updatedAt: createdAt,
  };
}
