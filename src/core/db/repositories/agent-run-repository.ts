import * as Crypto from "expo-crypto";
import { and, desc, eq, inArray, notInArray } from "drizzle-orm";

import { agentRuns } from "@/core/db/schema";
import { nowIso } from "@/core/db/repositories/shared";
import { ACTIVE_AGENT_RUN_STATUSES } from "@/modules/runtime/run-manager";
import type { AgentRunStatus } from "@/core/types/app-state";
import type {
  AgentRunRepository,
  AppDatabase,
} from "@/core/db/repositories/types";

const ACTIVE_RUN_STATUSES: AgentRunStatus[] = ACTIVE_AGENT_RUN_STATUSES;

export function createAgentRunRepository(db: AppDatabase): AgentRunRepository {
  return {
    async create(input) {
      const id = input.id ?? Crypto.randomUUID();
      const timestamp = input.updatedAt ?? nowIso();

      await db.insert(agentRuns).values({
        id,
        conversationId: input.conversationId,
        status: input.status,
        userMessageId: input.userMessageId,
        assistantMessageId: input.assistantMessageId,
        providerId: input.providerId,
        modelId: input.modelId,
        input: input.input,
        fileContextSource: input.fileContextSource ?? null,
        selectedFileIds: input.selectedFileIds ?? [],
        externalFolderSession: input.externalFolderSession ?? null,
        startedAt: input.startedAt ?? timestamp,
        updatedAt: timestamp,
        completedAt: input.completedAt ?? null,
        lastError: input.lastError ?? null,
        resumeCount: input.resumeCount ?? 0,
        retryCount: input.retryCount ?? 0,
        maxRetries: input.maxRetries ?? 3,
        lastRetryAt: input.lastRetryAt ?? null,
        agentId: input.agentId ?? null,
        agentMode: input.agentMode ?? "build",
        autoApprove: input.autoApprove ?? false,
      });

      const row = (
        await db.select().from(agentRuns).where(eq(agentRuns.id, id)).limit(1)
      )[0];

      if (!row) {
        throw new Error("Failed to create agent run");
      }

      return row;
    },
    async getById(id) {
      return (
        (
          await db.select().from(agentRuns).where(eq(agentRuns.id, id)).limit(1)
        )[0] ?? null
      );
    },
    async getActiveByConversation(conversationId) {
      return (
        (
          await db
            .select()
            .from(agentRuns)
            .where(
              and(
                eq(agentRuns.conversationId, conversationId),
                inArray(agentRuns.status, ACTIVE_RUN_STATUSES),
              ),
            )
            .orderBy(desc(agentRuns.updatedAt))
            .limit(1)
        )[0] ?? null
      );
    },
    async list() {
      return db.select().from(agentRuns).orderBy(desc(agentRuns.updatedAt));
    },
    async listRecent(limit) {
      const [recent, active] = await Promise.all([
        db
          .select()
          .from(agentRuns)
          .orderBy(desc(agentRuns.updatedAt))
          .limit(limit),
        // Active runs must never fall out of the state window just because a
        // long history pushed them past the limit.
        db
          .select()
          .from(agentRuns)
          .where(inArray(agentRuns.status, ACTIVE_RUN_STATUSES)),
      ]);
      const byId = new Map<string, (typeof recent)[number]>();
      for (const run of recent) byId.set(run.id, run);
      for (const run of active) byId.set(run.id, run);
      return [...byId.values()].sort((left, right) =>
        right.updatedAt.localeCompare(left.updatedAt),
      );
    },
    async pruneCompleted(keep) {
      const retained = await db
        .select({ id: agentRuns.id })
        .from(agentRuns)
        .where(notInArray(agentRuns.status, ACTIVE_RUN_STATUSES))
        .orderBy(desc(agentRuns.updatedAt))
        .limit(keep);
      const keepIds = retained.map((run) => run.id);
      await db
        .delete(agentRuns)
        .where(
          and(
            notInArray(agentRuns.status, ACTIVE_RUN_STATUSES),
            keepIds.length > 0 ? notInArray(agentRuns.id, keepIds) : undefined,
          ),
        );
    },
    async update(id, input) {
      const current = (
        await db.select().from(agentRuns).where(eq(agentRuns.id, id)).limit(1)
      )[0];

      if (!current) {
        return;
      }

      await db
        .update(agentRuns)
        .set({
          status: input.status ?? current.status,
          assistantMessageId: input.assistantMessageId ?? current.assistantMessageId,
          providerId: input.providerId ?? current.providerId,
          modelId: input.modelId ?? current.modelId,
          input: input.input ?? current.input,
          fileContextSource:
            input.fileContextSource !== undefined
              ? input.fileContextSource
              : current.fileContextSource,
          selectedFileIds: input.selectedFileIds ?? current.selectedFileIds,
          externalFolderSession:
            input.externalFolderSession !== undefined
              ? input.externalFolderSession
              : current.externalFolderSession,
          startedAt: input.startedAt ?? current.startedAt,
          updatedAt: input.updatedAt ?? nowIso(),
          completedAt:
            input.completedAt !== undefined
              ? input.completedAt
              : current.completedAt,
          lastError:
            input.lastError !== undefined ? input.lastError : current.lastError,
          resumeCount: input.resumeCount ?? current.resumeCount,
          retryCount: input.retryCount ?? current.retryCount,
          maxRetries: input.maxRetries ?? current.maxRetries,
          lastRetryAt:
            input.lastRetryAt !== undefined
              ? input.lastRetryAt
              : current.lastRetryAt,
          agentId:
            input.agentId !== undefined ? input.agentId : current.agentId,
          agentMode: input.agentMode ?? current.agentMode,
          autoApprove: input.autoApprove ?? current.autoApprove,
        })
        .where(eq(agentRuns.id, id));
    },
  };
}
