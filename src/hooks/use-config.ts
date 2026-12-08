import { useCallback, useMemo, useRef } from "react";

import {
  useChatSession,
  useConfig as useDirectConfig,
} from "@/providers/app-state";
import { useHarness } from "@/providers/harness-state";
import type { ModelRef, ResolvedModel } from "@/core/types/app-state";

function labelDirectSource(model: ResolvedModel): ResolvedModel {
  return /opencode/i.test(model.providerLabel)
    ? { ...model, providerLabel: `${model.providerLabel} (API)` }
    : model;
}

export type UnifiedModelSelectionDeps = {
  attachConversation: (conversationId: string, ref: ModelRef) => Promise<unknown>;
  deactivate: () => void;
  detachConversation: () => Promise<string | null>;
  getCurrentConversation: () => { id: string } | null;
  getLinkedConversationId: () => string | null;
  harnessActive: boolean;
  selectConversation: (conversationId: string) => Promise<unknown>;
  selectDirectModel: (ref: ModelRef) => Promise<unknown>;
  selectHarnessModel: (ref: ModelRef) => Promise<unknown>;
  setConversationModel: (
    conversationId: string,
    ref: ModelRef,
  ) => Promise<unknown>;
};

/**
 * Route a model selection to the harness or the direct provider, moving the
 * conversation between them when needed. Kept as a pure function so the
 * routing rules can be tested without rendering the hook.
 */
export async function selectUnifiedModel(
  ref: ModelRef,
  deps: UnifiedModelSelectionDeps,
) {
  if (ref.startsWith("harness:")) {
    if (deps.harnessActive) {
      await deps.selectHarnessModel(ref);
      return;
    }
    const conversation = deps.getCurrentConversation();
    if (conversation) {
      await deps.attachConversation(conversation.id, ref);
      return;
    }
    await deps.selectHarnessModel(ref);
    return;
  }

  if (deps.harnessActive) {
    let conversationId: string | null = deps.getLinkedConversationId();
    try {
      conversationId = (await deps.detachConversation()) ?? conversationId;
    } catch (error) {
      console.error("Could not copy the harness transcript locally", error);
    }
    deps.deactivate();
    if (conversationId) {
      await deps.selectConversation(conversationId);
      // Record the direct model on the chat itself. Otherwise the chat still
      // points at its harness model, and reopening it later would silently
      // attach it back to the harness.
      await deps.setConversationModel(conversationId, ref);
    }
  }
  await deps.selectDirectModel(ref);
}

/**
 * Merges direct-provider config with the harness state.
 *
 * The result is memoized so memoized consumers (notably `ChatInput`) keep
 * stable prop identities across streaming renders. `useChatSession()` is used
 * instead of `useChat()` so this hook does not subscribe to message updates.
 */
export function useConfig() {
  const direct = useDirectConfig();
  const chat = useChatSession();
  const harness = useHarness();
  const {
    active: harnessActive,
    attachConversation,
    availableModels: harnessModels,
    currentModel: harnessModel,
    deactivate,
    detachConversation,
    selectModel: selectHarnessModel,
  } = harness;
  const {
    currentConversation,
    selectConversation,
    setConversationModel,
  } = chat;
  const {
    activeModels: directModels,
    currentModel: directModel,
    selectModel: selectDirectModel,
  } = direct;

  // `selectModel` is only called from event handlers. Reading the selected
  // conversation through refs keeps the callback (and the returned config
  // object) stable while the chat snapshot changes.
  const currentConversationRef = useRef(currentConversation);
  currentConversationRef.current = currentConversation;
  const linkedConversationIdRef = useRef(harness.linkedConversationId);
  linkedConversationIdRef.current = harness.linkedConversationId;

  const activeModels = useMemo(
    () => [...directModels.map(labelDirectSource), ...harnessModels],
    [directModels, harnessModels],
  );

  const currentModel = useMemo(
    () =>
      harnessActive
        ? harnessModel
        : directModel
          ? labelDirectSource(directModel)
          : null,
    [directModel, harnessActive, harnessModel],
  );

  const selectModel = useCallback(
    (ref: ModelRef) =>
      selectUnifiedModel(ref, {
        attachConversation,
        deactivate,
        detachConversation,
        getCurrentConversation: () => currentConversationRef.current,
        getLinkedConversationId: () => linkedConversationIdRef.current,
        harnessActive,
        selectConversation,
        selectDirectModel,
        selectHarnessModel,
        setConversationModel,
      }),
    [
      attachConversation,
      deactivate,
      detachConversation,
      harnessActive,
      selectConversation,
      selectDirectModel,
      selectHarnessModel,
      setConversationModel,
    ],
  );

  return useMemo(
    () => ({
      ...direct,
      activeModels,
      currentModel,
      currentModelSupportsImageGeneration:
        currentModel?.supportsImageGeneration ?? false,
      currentModelSupportsImageInput: currentModel?.supportsImageInput ?? false,
      currentModelSupportsAudioInput: currentModel?.supportsAudioInput ?? false,
      currentModelSupportsVideoInput: currentModel?.supportsVideoInput ?? false,
      currentModelSupportsTools: currentModel?.supportsTools ?? false,
      selectModel,
    }),
    [activeModels, currentModel, direct, selectModel],
  );
}
