import { useEffect, useMemo, useState } from "react";
import { useSQLiteContext } from "expo-sqlite";

import { useChat } from "@/hooks/use-chat";
import { useConfig } from "@/hooks/use-config";
import { useModelsDevCatalog } from "@/hooks/use-models-dev-catalog";
import { findModelsDevModel } from "@/modules/config/models-dev-catalog";
import { enrichUsage, type DisplayUsage } from "@/modules/chat/usage";
import { getCompactionHistory } from "@/modules/chat/compaction-info";
import type {
  ContextCompactionRecord,
  ModelUsageSnapshot,
  ResolvedModel,
  StoredMessage,
} from "@/core/types/app-state";

function getOllamaContextWindow(model: ResolvedModel): number | null {
  if (model.providerFamily !== "ollama") return null;
  const ollamaOpts = model.options?.ollama;
  if (ollamaOpts && typeof ollamaOpts === "object" && "contextWindow" in ollamaOpts) {
    const ctx = (ollamaOpts as { contextWindow?: unknown }).contextWindow;
    if (typeof ctx === "number" && ctx > 0) return ctx;
  }
  return null;
}

function sumNullableNumbers(values: Array<number | null>) {
  let sawValue = false;
  let total = 0;

  for (const value of values) {
    if (typeof value === "number" && Number.isFinite(value)) {
      sawValue = true;
      total += value;
    }
  }

  return sawValue ? total : null;
}

function parseJson<T>(value: string | null): T | null {
  if (!value) return null;
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

type UsageStatsRow = {
  compactions_json: string | null;
  id: string;
  sequence: number;
  status: string;
  usage_json: string | null;
};

/**
 * Usage and compaction metadata for the whole chat, independent of the
 * message window. Only the small JSON fragments are selected so a long chat
 * does not stream every row's content or tool traces just to show totals.
 */
function useConversationUsageHistory(
  conversationId: string | null,
  revision: string,
  enabled: boolean,
) {
  const sqlite = useSQLiteContext();
  const [history, setHistory] = useState<{
    conversationId: string;
    messages: StoredMessage[];
  } | null>(null);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    if (!conversationId) {
      setHistory(null);
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const rows = await sqlite.getAllAsync<UsageStatsRow>(
          `SELECT id, sequence, status,
             json_extract(metadata_json, '$.usage') AS usage_json,
             json_extract(metadata_json, '$.contextCompactions') AS compactions_json
           FROM messages
           WHERE conversation_id = ?
             AND (json_extract(metadata_json, '$.usage') IS NOT NULL
                  OR json_extract(metadata_json, '$.contextCompactions') IS NOT NULL)
           ORDER BY sequence ASC`,
          conversationId,
        );
        if (cancelled) return;
        setHistory({
          conversationId,
          messages: rows.map((row) => {
            const usage = parseJson<ModelUsageSnapshot>(row.usage_json);
            const contextCompactions = parseJson<ContextCompactionRecord[]>(
              row.compactions_json,
            );
            return {
              id: row.id,
              conversationId,
              role: "assistant",
              content: "",
              error: null,
              metadata: {
                ...(usage ? { usage } : {}),
                ...(contextCompactions ? { contextCompactions } : {}),
              },
              sequence: row.sequence,
              status: row.status as StoredMessage["status"],
              createdAt: "",
              updatedAt: "",
            };
          }),
        });
      } catch {
        // JSON1 is part of modern SQLite; if a build lacks it, fall back to
        // the loaded window instead of dropping the stats entirely.
        if (!cancelled) setHistory(null);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [conversationId, enabled, revision, sqlite]);

  return history;
}

export function useChatInfo({ enabled = true }: { enabled?: boolean } = {}) {
  const { currentModel } = useConfig();
  const { currentConversation, messages } = useChat();
  const { data: modelsDevCatalog } = useModelsDevCatalog();
  const conversationId = currentConversation?.id ?? null;

  // Refresh the DB-backed stats when a turn finishes. Tool-trace updates on
  // a streaming row must not trigger another scan.
  const completedSignature = useMemo(
    () =>
      messages
        .filter((message) => message.status === "completed" && message.metadata?.usage)
        .map((message) => message.id)
        .join(","),
    [messages],
  );
  const usageHistory = useConversationUsageHistory(
    conversationId,
    completedSignature,
    enabled,
  );

  const statsMessages =
    usageHistory &&
    usageHistory.conversationId === conversationId &&
    usageHistory.messages.length > 0
      ? usageHistory.messages
      : messages;

  const modelInfo = useMemo(() => {
    const findCatalogModel = (
      usage: Pick<ModelUsageSnapshot, "modelId" | "providerId">,
    ) =>
      modelsDevCatalog
        ? findModelsDevModel(modelsDevCatalog, usage.providerId, usage.modelId)
        : null;
    const currentCatalogModel =
      currentModel !== null
        ? findCatalogModel({
            modelId: currentModel.modelId,
            providerId: currentModel.providerId,
          })
        : null;
    const ollamaContextWindow =
      currentModel !== null ? getOllamaContextWindow(currentModel) : null;

    return {
      currentCatalogModel,
      currentModelInfo: currentModel
        ? {
            contextWindow:
              ollamaContextWindow ??
              currentModel.contextWindow ??
              currentCatalogModel?.contextWindow ??
              null,
            modelId: currentModel.modelId,
            modelLabel: currentModel.label,
            providerId: currentModel.providerId,
            providerLabel: currentModel.providerLabel,
          }
        : null,
      fallbackContextWindow:
        ollamaContextWindow ?? currentModel?.contextWindow ?? null,
      findCatalogModel,
    };
  }, [currentModel, modelsDevCatalog]);

  // The drawer is the only consumer of the aggregate stats. While it is
  // closed, return a stable empty result so the chat screen does not rebuild
  // the stats on every persisted message.
  const disabledInfo = useMemo(
    () => ({
      compactionHistory: [] as ContextCompactionRecord[],
      conversationTotals: null,
      currentModel: modelInfo.currentModelInfo,
      latestTurn: null,
    }),
    [modelInfo.currentModelInfo],
  );

  return useMemo(() => {
    if (!enabled) {
      return disabledInfo;
    }

    const {
      currentModelInfo,
      fallbackContextWindow,
      findCatalogModel,
    } = modelInfo;

    const assistantUsages = statsMessages
      .filter(
        (message) =>
          message.role === "assistant" &&
          message.status === "completed" &&
          message.metadata?.usage,
      )
      .map((message) => message.metadata?.usage)
      .filter((usage): usage is ModelUsageSnapshot => usage !== null && usage !== undefined);
    const latestUsage = assistantUsages.at(-1) ?? null;
    const latestCatalogModel = latestUsage !== null ? findCatalogModel(latestUsage) : null;

    const conversationTotals =
      assistantUsages.length > 0
        ? (() => {
            const enriched = assistantUsages.map((usage) =>
              enrichUsage(usage, findCatalogModel(usage), fallbackContextWindow),
            );
            const modelLabels = new Set(enriched.map((usage) => usage.modelLabel));
            const providerLabels = new Set(
              enriched.map((usage) => usage.providerLabel),
            );
            const partial = enriched.some(
              (usage) => usage.isPartial || usage.totalTokens === null,
            );

            return {
              contextIsEstimated: false,
              contextTokens: null,
              contextUsagePercent: null,
              contextWindow: null,
              costInput: sumNullableNumbers(enriched.map((usage) => usage.costInput)),
              costOutput: sumNullableNumbers(
                enriched.map((usage) => usage.costOutput),
              ),
              costTotal: sumNullableNumbers(enriched.map((usage) => usage.costTotal)),
              hasPaidUsage: enriched.some((usage) => !usage.planCovered),
              inputTokens: sumNullableNumbers(
                enriched.map((usage) => usage.inputTokens),
              ),
              isPartial: partial,
              modelLabel:
                modelLabels.size === 1
                  ? (enriched[0]?.modelLabel ?? "Unknown")
                  : "Multiple models",
              outputTokens: sumNullableNumbers(
                enriched.map((usage) => usage.outputTokens),
              ),
              planCovered: enriched.every((usage) => usage.planCovered),
              providerLabel:
                providerLabels.size === 1
                  ? (enriched[0]?.providerLabel ?? "Unknown")
                  : "Multiple providers",
              remainingContext: null,
              totalTokens: sumNullableNumbers(
                enriched.map((usage) => usage.totalTokens),
              ),
            } satisfies DisplayUsage;
          })()
        : null;

    return {
      compactionHistory: getCompactionHistory(statsMessages),
      conversationTotals,
      currentModel: currentModelInfo,
      latestTurn:
        latestUsage !== null
          ? enrichUsage(latestUsage, latestCatalogModel, fallbackContextWindow)
          : null,
    };
  }, [disabledInfo, enabled, modelInfo, statsMessages]);
}
