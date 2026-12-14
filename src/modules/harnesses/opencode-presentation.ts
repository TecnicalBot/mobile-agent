import type {
  AgentInfo,
  FormInfo,
  ModelInfo,
  SessionInfo,
  SessionMessageInfo,
} from "@opencode/client";
import type {
  AgentConfig,
  Conversation,
  ModelRef,
  ResolvedModel,
  StoredMessage,
  ToolExecutionRecord,
  GeneratedVideoAttachment,
  PendingQuestionnaire,
  PendingQuestionnaireAnswer,
} from "@/core/types/app-state";
import {
  openCodeErrorMessage,
  openCodeLastConversationMessage,
} from "@/modules/harnesses/opencode-recovery";
import { presentHarnessToolExecution } from "@/modules/harnesses/tool-execution";

export const OPENCODE_PROVIDER_ID = "harness:opencode";

/** UI metadata only; OpenCode still owns prompts, tools, and permissions. */
export function presentOpenCodeAgent(agent: AgentInfo): AgentConfig {
  return {
    id: agent.id,
    name: agent.name,
    description: agent.description ?? null,
    mode: agent.mode,
    enabled: true,
    hidden: agent.hidden,
    modelProviderId: agent.model?.providerID ?? null,
    modelModelId: agent.model?.id ?? null,
    prompt: null,
    temperature: null,
    sourceMarkdown: null,
    toolPermissions: {},
    docs: [],
    createdAt: "",
    updatedAt: "",
  };
}
export const openCodeModelRef = (
  model: Pick<ModelInfo, "id" | "providerID">,
): ModelRef =>
  `harness:opencode/${encodeURIComponent(model.providerID)}/${encodeURIComponent(model.id)}`;

/** Presentation only. Harness refs are intercepted before the direct model runtime. */
export function presentOpenCodeModel(model: ModelInfo): ResolvedModel {
  // Older harnesses did not report capabilities. Treat the model as text-only
  // instead of enabling attachment UI the harness cannot consume.
  const capabilities = model.capabilities ?? {
    tools: false,
    input: [] as string[],
    output: [] as string[],
  };
  const inputs = new Set(capabilities.input);
  const supportsInput = (kind: string) =>
    inputs.has(kind) ||
    [...inputs].some((value) => value.startsWith(`${kind}/`));
  const supportsTools = capabilities.tools;
  const supportsImageInput = supportsInput("image");
  const supportsAudioInput = supportsInput("audio");
  const supportsVideoInput = supportsInput("video");
  return {
    ref: openCodeModelRef(model),
    providerId: OPENCODE_PROVIDER_ID,
    providerFamily: "openai-compatible",
    providerAuthType: "none",
    providerLabel: "OpenCode (Harness)",
    modelId: model.id,
    label: model.name,
    outputType: "text",
    isDefault: false,
    isFree: model.cost.every((cost) => cost.input === 0 && cost.output === 0),
    source: "suggested",
    active: model.enabled,
    capabilities: {
      tools: supportsTools,
      reasoning: false,
      imageInput: supportsImageInput,
      audioInput: supportsAudioInput,
      videoInput: supportsVideoInput,
      imageGeneration: false,
    },
    supportsTools,
    supportsImageInput,
    supportsAudioInput,
    supportsVideoInput,
    supportsImageGeneration: false,
    supportsReasoning: false,
    transport: "openaiCompatible",
    options: null,
    contextWindow: model.limit.context,
  };
}

export function presentOpenCodeConversation(
  session: SessionInfo,
): Conversation {
  return {
    id: session.id,
    title: session.title || "OpenCode chat",
    providerId: OPENCODE_PROVIDER_ID,
    modelId: session.model?.id ?? null,
    reasoningEffort: "medium",
    agentId: session.agent ?? null,
    agentMode: session.agent === "plan" ? "plan" : "build",
    selectedFileIds: [],
    selectedMcpServerIds: [],
    selectedSkillIds: [],
    externalFolderSession: null,
    parentConversationId: null,
    rootConversationId: null,
    relationshipToParent: null,
    pinnedAt: null,
    archivedAt: null,
    createdAt: new Date(session.time.created).toISOString(),
    updatedAt: new Date(session.time.updated).toISOString(),
  };
}

/** Stable local ID for a remote message, including rows the chat UI omits. */
export function openCodeStoredMessageID(message: SessionMessageInfo): string {
  return typeof message.metadata?.mobileAgentMessageId === "string"
    ? message.metadata.mobileAgentMessageId
    : message.id;
}

/**
 * Workspace file ids the phone attached to a prompt. OpenCode persists the
 * prompt metadata and returns it on the user row, so the local mirror can keep
 * showing the same attachment cards after a snapshot replaces the optimistic
 * bubble.
 */
export function openCodeAttachmentFileIds(
  message: Extract<SessionMessageInfo, { type: "user" }>,
): string[] {
  const value = message.metadata?.mobileAgentSelectedFileIds;
  if (!Array.isArray(value)) return [];
  return value.filter((id): id is string => typeof id === "string" && id.length > 0);
}

/**
 * Cheap change token for one remote message. OpenCode grows an in-flight
 * message in place and leaves finished rows untouched, so timestamps plus
 * per-part text lengths are enough to detect a rewrite without hashing the
 * whole transcript on every poll. The streaming row is always rebuilt below.
 */
export function openCodeMessageToken(message: SessionMessageInfo): string {
  const head = `${message.type}:${message.time.created}`;
  if (message.type === "user")
    return `${head}:${message.text.length}:${openCodeAttachmentFileIds(message).join(",")}`;
  if (message.type === "system")
    return `${head}:${message.text.length}`;
  if (message.type !== "assistant") return head;
  let token = `${head}:${message.time.streamed ?? ""}:${message.time.completed ?? ""}`;
  for (const part of message.content) {
    if (part.type === "text") token += `|t${part.text.length}`;
    else if (part.type === "reasoning")
      token += `|r${part.text.length}:${part.time?.completed ?? ""}`;
    else {
      const state = part.state;
      token += `|${part.id}:${state.status}`;
      if ("content" in state)
        for (const item of state.content ?? [])
          token += item.type === "text" ? `-${item.text.length}` : "-f";
      if ("error" in state && state.error) token += "!";
    }
  }
  if (message.error) token += "!e";
  return token;
}

/**
 * Token for a whole snapshot. `useOpenCode` uses it to skip publishing a new
 * snapshot when the poll returned exactly the same content as the last one.
 */
export function openCodeSnapshotToken(snapshot: {
  forms: readonly unknown[];
  messages: readonly SessionMessageInfo[];
  permissions: readonly unknown[];
  running: boolean;
  session: SessionInfo;
}): string {
  const session = snapshot.session;
  return [
    session.id,
    session.title,
    session.agent ?? "",
    session.time.created,
    session.time.updated,
    session.model?.id ?? "",
    session.model?.providerID ?? "",
    session.time.archived ?? "",
    session.location?.directory ?? "",
    snapshot.running ? "1" : "0",
    JSON.stringify(snapshot.permissions),
    JSON.stringify(snapshot.forms),
    snapshot.messages.map(openCodeMessageToken).join("\n"),
  ].join("\u0001");
}

type PresentedMessageCache = {
  token: string;
  message: StoredMessage;
  size: number;
};

/** Rough retained size of a presented row, in JS string characters. */
function presentedMessageSize(message: StoredMessage): number {
  const textLength = (value: unknown) =>
    typeof value === "string" ? value.length : 0;

  let size = message.content.length + textLength(message.error);
  for (const record of message.metadata?.toolExecutions ?? []) {
    // Old or partially persisted records can miss optional strings. A crash
    // here would take down the whole chat list, so measure defensively.
    size +=
      textLength(record.inputSummary) +
      textLength(record.outputSummary) +
      textLength(record.error) +
      textLength(record.diff) +
      textLength(record.termux?.command) +
      textLength(record.termux?.output);
    const preview = record.preview;
    if (preview) {
      size += textLength(preview.text) + textLength(preview.uri);
      for (const image of preview.images ?? []) {
        size += textLength(image?.uri) + textLength(image?.title);
      }
    }
  }
  for (const block of message.metadata?.reasoning ?? []) {
    size += textLength(block?.text);
  }
  return size;
}

// Presentation rebuilds `StoredMessage` objects from fresh HTTP payloads. React
// memoized chat cells only keep their rendered output when those objects stay
// identical, so cache the projection per conversation/message and reuse it while
// the remote row is unchanged. Without this every poll re-rendered every row.
const presentedMessageCache = new Map<string, PresentedMessageCache>();
const PRESENTED_MESSAGE_CACHE_LIMIT = 4000;
// A count-only cap still lets a few large transcripts retain hundreds of MB of
// tool previews and base64 images. Evict by retained size as well.
const PRESENTED_MESSAGE_CACHE_BYTES = 16 * 1024 * 1024;
let presentedMessageCacheBytes = 0;

function forgetPresentedMessage(key: string) {
  const cached = presentedMessageCache.get(key);
  if (!cached) return;
  presentedMessageCacheBytes -= cached.size;
  presentedMessageCache.delete(key);
}

export function clearPresentedOpenCodeMessages() {
  presentedMessageCache.clear();
  presentedMessageCacheBytes = 0;
}

/**
 * Reuse the previous array when every presented row is unchanged. Chat surfaces
 * depend on the array identity too, not just the row identities.
 */
export function stabilizePresentedMessages(
  previous: StoredMessage[],
  next: StoredMessage[],
): StoredMessage[] {
  if (previous.length !== next.length) return next;
  for (let index = 0; index < next.length; index += 1)
    if (previous[index] !== next[index]) return next;
  return previous;
}

export function presentOpenCodeMessages(
  messages: SessionMessageInfo[],
  sessionID: string,
  running: boolean,
  conversationId = sessionID,
  includeSystem = false,
): StoredMessage[] {
  // OpenCode emits one assistant message per step. A step can be marked
  // completed while the session is still running and the next step has not
  // arrived yet. Treat the latest assistant as streaming for the whole turn so
  // the UI keeps its loader and does not show the "finished" footer in that gap.
  const lastAssistantID = [...messages]
    .reverse()
    .find((message) => message.type === "assistant")?.id;
  // A new prompt can land before the server creates its assistant step. Until
  // that step arrives the previous assistant is still the last one, but it is
  // not streaming anymore: marking it would put the "Thinking" row above the
  // prompt the user just sent.
  const lastConversationMessage = openCodeLastConversationMessage(messages);
  const waitingForAssistant = lastConversationMessage?.type === "user";

  const reuse = (
    sequence: number,
    stored: StoredMessage,
    token: string,
    force: boolean,
  ): StoredMessage => {
    const key = `${conversationId}\u0000${stored.id}\u0000${sequence}\u0000${includeSystem ? "1" : "0"}`;
    const cached = presentedMessageCache.get(key);
    if (!force && cached && cached.token === token) {
      // Refresh insertion order so eviction drops the least recently seen chat.
      presentedMessageCache.delete(key);
      presentedMessageCache.set(key, cached);
      return cached.message;
    }
    forgetPresentedMessage(key);
    const size = presentedMessageSize(stored);
    presentedMessageCache.set(key, { token, message: stored, size });
    presentedMessageCacheBytes += size;
    // Evict least-recently-seen rows until both budgets fit. A single oversized
    // row is still returned to this render and simply not retained.
    while (
      presentedMessageCache.size > 0 &&
      (presentedMessageCache.size > PRESENTED_MESSAGE_CACHE_LIMIT ||
        presentedMessageCacheBytes > PRESENTED_MESSAGE_CACHE_BYTES)
    ) {
      const oldestKey = presentedMessageCache.keys().next().value;
      if (oldestKey === undefined) break;
      forgetPresentedMessage(oldestKey);
    }
    return stored;
  };

  // OpenCode snapshots are a sliding window, so array indexes shift whenever a
  // new message arrives. Derive a stable ordering key from the remote creation
  // time instead; otherwise every row looks changed on each poll.
  const createdAtOffsets = new Map<number, number>();
  const sequenceFor = (created: number) => {
    const offset = createdAtOffsets.get(created) ?? 0;
    createdAtOffsets.set(created, offset + 1);
    return created * 1000 + offset;
  };

  const presented = messages.flatMap((message): StoredMessage[] => {
    const sequence = sequenceFor(message.time.created);
    if (message.type === "system") {
      if (!includeSystem) return [];
      const createdAt = new Date(message.time.created).toISOString();
      return [
        reuse(
          sequence,
          {
            id: openCodeStoredMessageID(message),
            conversationId,
            role: "system",
            content: message.text,
            metadata: null,
            status: "completed",
            error: null,
            sequence,
            createdAt,
            updatedAt: createdAt,
          },
          `system:completed\u0000${openCodeMessageToken(message)}`,
          false,
        ),
      ];
    }
    if (message.type !== "user" && message.type !== "assistant") return [];
    const createdAt = new Date(message.time.created).toISOString();
    // Imported transcripts keep a pointer to the local message so switching
    // back and forth does not duplicate rows or break message references.
    const storedMessageID = openCodeStoredMessageID(message);
    let content = "";
    const tools: ToolExecutionRecord[] = [];
    const generatedVideos: GeneratedVideoAttachment[] = [];
    const toolRunAnchors: { executionId: string; textOffset: number }[] = [];
    const reasoning: NonNullable<
      NonNullable<StoredMessage["metadata"]>["reasoning"]
    > = [];
    // The host echoes prompt metadata back on the user row. The phone sends
    // its workspace file ids there so attachments survive presentation and a
    // later sync; otherwise the model references an image the chat never shows.
    const selectedFileIds =
      message.type === "user" ? openCodeAttachmentFileIds(message) : [];
    if (message.type === "user") content = message.text;
    else
      message.content.forEach((part, index) => {
        if (part.type === "text") content += part.text;
        else if (part.type === "reasoning") {
          const completedAt = part.time?.completed ?? message.time.completed;
          reasoning.push({
            id: `${storedMessageID}:reasoning:${index}`,
            text: part.text,
            textOffset: content.length,
            traceOrder: index,
            startedAt: new Date(part.time?.created ?? message.time.created).toISOString(),
            completedAt: completedAt !== undefined
              ? new Date(completedAt).toISOString()
              : null,
          });
        } else {
          const state = part.state;
          toolRunAnchors.push({
            executionId: part.id,
            textOffset: content.length,
          });
          // Only phone render results refer to this device's workspace. Host
          // paths and arbitrary remote attachments must not become local files.
          const isRenderVideo =
            /^mobile_agent_phone_+renderVideo$/.test(part.name);
          const isEditorPackage =
            /^mobile_agent_phone_+exportEditorPackage$/.test(part.name);
          if (
            state.status === "completed" &&
            (isRenderVideo || isEditorPackage) &&
            "content" in state
          ) {
            for (const item of state.content ?? []) {
              if (item.type !== "text") continue;
              try {
                const output: unknown = JSON.parse(item.text);
                if (!output || typeof output !== "object") continue;
                const result = output as Record<string, unknown>;
                // The editor package keeps the playable MP4 separate from the
                // ZIP, so its video fields are the ones that belong in chat.
                const fileId = isEditorPackage
                  ? result.videoFileId
                  : result.fileId;
                const link = isEditorPackage
                  ? result.videoLink
                  : result.link;
                const mimeType = isEditorPackage
                  ? result.videoMimeType
                  : result.mimeType;
                const displayName = isEditorPackage
                  ? result.videoDisplayName
                  : result.displayName;
                const size = isEditorPackage
                  ? result.videoSize
                  : result.size;
                if (
                  typeof fileId !== "string" ||
                  !fileId ||
                  link !== `workspace://${fileId}` ||
                  mimeType !== "video/mp4" ||
                  typeof displayName !== "string" ||
                  typeof size !== "number" ||
                  !Number.isFinite(size) ||
                  size < 0
                )
                  continue;
                if (
                  !generatedVideos.some((entry) => entry.fileId === fileId)
                )
                  generatedVideos.push({
                    fileId,
                    displayName,
                    mimeType,
                    size,
                    uri: `workspace://${fileId}`,
                  });
              } catch {
                // Ordinary text/error results are not attachments.
              }
            }
          }
          tools.push(
            presentHarnessToolExecution({
              id: part.id,
              toolName: part.name,
              traceOrder: index,
              status:
                state.status === "error"
                  ? "failed"
                  : state.status === "completed"
                    ? "completed"
                    : "running",
              input: "input" in state ? state.input : undefined,
              content: "content" in state ? state.content : undefined,
              error: "error" in state ? JSON.stringify(state.error) : null,
              createdAt,
            }),
          );
        }
      });
    const failure = message.type === "assistant" ? message.error : undefined;
    const failed = Boolean(failure);
    const status: StoredMessage["status"] = failed
      ? "failed"
      : message.type === "assistant" &&
          running &&
          !waitingForAssistant &&
          message.id === lastAssistantID
        ? "streaming"
        : "completed";
    // A step that is still open may still be writing text; a finished step the
    // turn keeps streaming only waits for the next step, so its trailing text
    // must not suppress the loader.
    const textStreaming =
      status === "streaming" &&
      message.type === "assistant" &&
      message.time.completed === undefined;
    // The step that is still being written is the only mutable row, so always
    // rebuild it. Everything else is reused while its token is unchanged.
    return [
      reuse(
        sequence,
        {
          id: storedMessageID,
          conversationId: conversationId,
          role: message.type === "user" ? "user" : "assistant",
          content,
          metadata: {
            agentName: "OpenCode",
            toolExecutions: tools,
            reasoning,
            toolRunAnchors,
            generatedVideos,
            ...(selectedFileIds.length > 0 ? { selectedFileIds } : {}),
            ...(status === "streaming" ? { streamingText: textStreaming } : {}),
          },
          status,
          error: failure ? openCodeErrorMessage(failure) : null,
          sequence,
          createdAt,
          updatedAt: createdAt,
        },
        `${status}\u0000${failed ? "error" : ""}\u0000${openCodeMessageToken(message)}`,
        status === "streaming",
      ),
    ];
  });

  if (running && waitingForAssistant) {
    // Keep the loader attached to the turn the user just submitted. The row is
    // presentation-only: the real assistant step replaces it as soon as the
    // harness reports one.
    const createdAt = new Date(
      lastConversationMessage.time.created + 1,
    ).toISOString();
    const pendingSequence =
      sequenceFor(lastConversationMessage.time.created) + 1;
    presented.push(
      reuse(
        pendingSequence,
        {
          id: `opencode-pending-assistant:${sessionID}:${lastConversationMessage.id}`,
          conversationId,
          role: "assistant",
          content: "",
          metadata: {
            agentName: "OpenCode",
            reasoning: [],
            toolExecutions: [],
            toolRunAnchors: [],
          },
          status: "streaming",
          error: null,
          sequence: pendingSequence,
          createdAt,
          updatedAt: createdAt,
        },
        `pending:${openCodeMessageToken(lastConversationMessage)}:${createdAt}`,
        false,
      ),
    );
  }

  if (presentedMessageCache.size > PRESENTED_MESSAGE_CACHE_LIMIT) {
    let excess = presentedMessageCache.size - PRESENTED_MESSAGE_CACHE_LIMIT;
    for (const key of presentedMessageCache.keys()) {
      presentedMessageCache.delete(key);
      if (--excess <= 0) break;
    }
  }

  return presented;
}

export function presentOpenCodeQuestionnaire(
  form: FormInfo,
  title: string,
): PendingQuestionnaire {
  return {
    id: form.id,
    conversationId: form.sessionID,
    runId: form.sessionID,
    chatTitle: title,
    items: form.fields
      .filter((field) => !("hidden" in field && field.hidden))
      .map((field) => ({
        id: field.key,
        prompt: field.title || field.key,
        description:
          field.type === "external"
            ? `Complete authorization in OpenCode: ${field.url}`
            : field.description,
        required: "required" in field ? field.required : false,
        multiple: field.type === "multiselect",
        choices:
          field.type === "boolean"
            ? ["Yes", "No"]
            : "options" in field
              ? field.options?.map((option) => option.label)
              : undefined,
        allowFreeform:
          field.type !== "boolean" &&
          field.type !== "external" &&
          (!("options" in field) ||
            !field.options?.length ||
            Boolean(field.custom)),
      })),
  };
}

export function openCodeFormAnswer(
  form: FormInfo,
  answers: PendingQuestionnaireAnswer[],
) {
  const result: Record<string, string | number | boolean | string[]> = {};
  for (const field of form.fields) {
    if (field.type === "external" || field.hidden) continue;
    const value =
      answers.find((answer) => answer.id === field.key)?.value ?? field.default;
    if (value === null || value === undefined || value === "") {
      if (field.required)
        throw new Error(`${field.title || field.key} is required.`);
      continue;
    }
    if (field.type === "boolean")
      result[field.key] = value === "Yes" || value === true;
    else if (field.type === "number" || field.type === "integer") {
      const number = Number(value);
      if (
        !Number.isFinite(number) ||
        (field.type === "integer" && !Number.isInteger(number))
      )
        throw new Error("Enter a valid number.");
      result[field.key] = number;
    } else if (field.type === "multiselect") {
      result[field.key] = (Array.isArray(value) ? value : [String(value)]).map(
        (entry) =>
          field.options.find((option) => option.label === entry)?.value ??
          entry,
      );
    } else
      result[field.key] =
        field.options?.find((option) => option.label === value)?.value ??
        String(value);
  }
  return result;
}
