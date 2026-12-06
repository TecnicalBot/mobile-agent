import type { MessageRepository } from "@/core/db/repositories/types";
import type { StoredMessage } from "@/core/types/app-state";

/**
 * Loads the newest page of a chat plus a one-row lookahead to know whether
 * older history exists. Fetching `pageSize + 1` avoids a separate COUNT on
 * every chat open.
 */
export async function loadMessageWindow(
  repository: Pick<MessageRepository, "listRecentByConversation">,
  conversationId: string,
  pageSize: number,
): Promise<{ hasMore: boolean; messages: StoredMessage[] }> {
  const rows = await repository.listRecentByConversation(
    conversationId,
    pageSize + 1,
  );
  const hasMore = rows.length > pageSize;
  return {
    hasMore,
    messages: hasMore ? rows.slice(rows.length - pageSize) : rows,
  };
}

/**
 * Loads the page immediately before `beforeSequence`. Same one-row lookahead
 * as `loadMessageWindow` so the caller knows whether more history remains.
 */
export async function loadOlderMessagePage(
  repository: Pick<MessageRepository, "listByConversationBefore">,
  conversationId: string,
  beforeSequence: number,
  pageSize: number,
): Promise<{ hasMore: boolean; messages: StoredMessage[] }> {
  const rows = await repository.listByConversationBefore(
    conversationId,
    beforeSequence,
    pageSize + 1,
  );
  const hasMore = rows.length > pageSize;
  return {
    hasMore,
    messages: hasMore ? rows.slice(rows.length - pageSize) : rows,
  };
}
