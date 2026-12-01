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
    metadata: null,
    status: "completed",
    error: null,
    sequence,
    createdAt,
    updatedAt: createdAt,
  };
}
