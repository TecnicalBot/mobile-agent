import type { ModelMessage } from "ai";

import {
  isDocumentWorkspaceFile,
  isTextWorkspaceFile,
  resolveWorkspaceFile,
} from "@/core/services/workspace-file-service";
import type { MessageRole, StoredMessage, WorkspaceFile } from "@/core/types/app-state";
import { mediaEvidenceForMessage } from "@/modules/runtime/conversation-evidence";
import { applyStoredCompaction } from "@/modules/context/stored-compaction";

const IMAGE_MIME_PREFIXES = ["image/"];
const AUDIO_MIME_PREFIXES = ["audio/"];
const VIDEO_MIME_PREFIXES = ["video/"];

function mimeStartsWith(
  mimeType: string | null | undefined,
  prefixes: string[],
) {
  if (!mimeType) {
    return false;
  }

  const lower = mimeType.trim().toLowerCase();
  return prefixes.some((prefix) => lower.startsWith(prefix));
}

export function isImageMimeType(mimeType: string | null | undefined): boolean {
  return mimeStartsWith(mimeType, IMAGE_MIME_PREFIXES);
}

export function isAudioMimeType(mimeType: string | null | undefined): boolean {
  return mimeStartsWith(mimeType, AUDIO_MIME_PREFIXES);
}

export function isVideoMimeType(mimeType: string | null | undefined): boolean {
  return mimeStartsWith(mimeType, VIDEO_MIME_PREFIXES);
}

function isTextFile(file: Pick<WorkspaceFile, "displayName" | "mimeType">) {
  return isTextWorkspaceFile(file) || isDocumentWorkspaceFile(file);
}

export type PartitionedFiles = {
  binaryFiles: WorkspaceFile[];
  imageFiles: WorkspaceFile[];
  textFiles: WorkspaceFile[];
};

export function partitionSelectedFiles(files: WorkspaceFile[]): PartitionedFiles {
  const textFiles: WorkspaceFile[] = [];
  const imageFiles: WorkspaceFile[] = [];
  const binaryFiles: WorkspaceFile[] = [];

  for (const file of files) {
    if (isTextFile(file)) {
      textFiles.push(file);
    } else if (isImageMimeType(file.mimeType)) {
      imageFiles.push(file);
    } else {
      binaryFiles.push(file);
    }
  }

  return { textFiles, imageFiles, binaryFiles };
}

async function buildWorkspaceMediaParts(
  files: WorkspaceFile[],
  budget: { bytes: number; parts: number },
  deferred: WorkspaceFile[],
  fallbackMediaType = "application/octet-stream",
) {
  const parts = [];
  // Serialize reads, and bound retained bytes across the entire conversation.
  // Parallel reads of hundreds of originals can kill Android before fetch starts.
  for (const file of files) {
    const localFile = resolveWorkspaceFile(file.relativePath);

    if (!localFile.exists) {
      throw new Error(`${file.displayName} is no longer available locally.`);
    }

    const size = Math.max(file.size ?? 0, localFile.size ?? 0);
    if (!Number.isFinite(size) || size <= 0 || size > budget.bytes || budget.parts <= 0) {
      deferred.push(file);
      continue;
    }
    budget.bytes -= size;
    budget.parts -= 1;
    parts.push({
      type: "file" as const,
      filename: file.displayName,
      mediaType: file.mimeType ?? fallbackMediaType,
      data: {
        type: "data" as const,
        data: await localFile.bytes(),
      },
    });
  }
  return parts;
}

/**
 * Direct model input is capped: huge audio/video payloads blow up request
 * size and context. Larger files stay usable through the transcribeAudio,
 * analyzeAudio, and getVideoFrame tools instead.
 */
export const MAX_DIRECT_MEDIA_BYTES = 25 * 1024 * 1024;
export const MAX_REQUEST_MEDIA_PARTS = 20;
/**
 * Only the newest turn that carries media is inlined. Re-reading every photo
 * from the chat history on each request was the memory peak that killed the
 * app on a long, media-heavy chat, and it also burned tokens on files the
 * model had already seen. Older attachments stay in the workspace for the file
 * tools.
 */
export const MAX_INLINE_MEDIA_TURNS = 1;

function parseStoredContent(
  message: StoredMessage,
): string | Record<string, unknown>[] {
  if (message.content.startsWith("[")) {
    try {
      const parsed = JSON.parse(message.content);

      if (Array.isArray(parsed)) {
        return parsed as Record<string, unknown>[];
      }
    } catch {}
  }

  return message.content;
}

/**
 * Stored reasoning blocks are plain text captured for the on-device trace.
 * They carry no provider signature or encrypted content, so no provider can
 * replay them as reasoning items: the AI SDK drops unsigned reasoning parts
 * (OpenAI Responses warns "Non-OpenAI reasoning parts are not supported", and
 * Anthropic warns "unsupported reasoning metadata"). Reasoning is display-only
 * here - replaying it would only spam warnings and burn context on every turn.
 */
function buildAssistantContent(
  parsedContent: string | Record<string, unknown>[],
  evidence: string,
) {
  if (!evidence) {
    return parsedContent;
  }

  const content: Record<string, unknown>[] = [];

  if (typeof parsedContent === "string") {
    if (parsedContent.trim()) {
      content.push({
        type: "text",
        text: parsedContent,
      });
    }
  } else {
    content.push(...parsedContent);
  }
  content.push({ type: "text", text: evidence });

  return content;
}

export async function convertStoredMessagesToModelMessages(input: {
  messages: StoredMessage[];
  supportsImageInput: boolean;
  supportsAudioInput: boolean;
  supportsVideoInput: boolean;
  workspaceFilesById: Map<string, WorkspaceFile>;
}) {
  const converted: ModelMessage[] = [];
  const unsupportedAttachments: WorkspaceFile[] = [];
  const memoryLimitedAttachments: WorkspaceFile[] = [];
  // Raw bytes are also copied/base64-encoded by providers. A per-file limit
  // alone does not protect the mobile heap when history contains many files.
  const budget = { bytes: MAX_DIRECT_MEDIA_BYTES, parts: MAX_REQUEST_MEDIA_PARTS };

  const history = applyStoredCompaction(input.messages).filter(
    (item): item is StoredMessage & { role: MessageRole } =>
      item.role === "assistant" ||
      item.role === "system" ||
      item.role === "user",
  );
  const mediaTurns = history.flatMap((message, index) =>
    message.role === "user" &&
    (message.metadata?.selectedFileIds?.length ?? 0) > 0
      ? [index]
      : [],
  );
  // Keep bytes for the newest media turn only. Earlier turns stay in the
  // workspace and are described in one note appended below.
  const inlineMediaFrom =
    mediaTurns.length > MAX_INLINE_MEDIA_TURNS
      ? mediaTurns[mediaTurns.length - MAX_INLINE_MEDIA_TURNS]
      : 0;
  let omittedHistoryAttachments = 0;

  for (const [index, message] of history.entries()) {
    const parsedContent = parseStoredContent(message);

    if (message.role === "assistant") {
      converted.push({
        role: message.role,
        content: buildAssistantContent(
          parsedContent,
          mediaEvidenceForMessage(message, input.workspaceFilesById),
        ),
      } as ModelMessage);
      continue;
    }

    if (message.role === "system") {
      converted.push({
        role: message.role,
        content: parsedContent,
      } as ModelMessage);
      continue;
    }

    const selectedFiles = (message.metadata?.selectedFileIds ?? [])
      .map((fileId) => input.workspaceFilesById.get(fileId))
      .filter((file): file is WorkspaceFile => file !== undefined);
    const { binaryFiles, imageFiles } = partitionSelectedFiles(selectedFiles);
    const audioFiles = binaryFiles.filter((file) =>
      isAudioMimeType(file.mimeType),
    );
    const videoFiles = binaryFiles.filter((file) =>
      isVideoMimeType(file.mimeType),
    );

    const mediaCount =
      imageFiles.length + audioFiles.length + videoFiles.length;
    if (mediaCount > 0 && index < inlineMediaFrom) {
      omittedHistoryAttachments += mediaCount;
      converted.push({
        role: message.role,
        content: parsedContent,
      } as ModelMessage);
      continue;
    }

    if (
      imageFiles.length === 0 &&
      audioFiles.length === 0 &&
      videoFiles.length === 0
    ) {
      converted.push({
        role: message.role,
        content: parsedContent,
      } as ModelMessage);
      continue;
    }

    const parts: Record<string, unknown>[] = [];
    const deferred: WorkspaceFile[] = [];

    if (typeof parsedContent === "string" && parsedContent.trim()) {
      parts.push({
        type: "text",
        text: parsedContent,
      });
    } else if (Array.isArray(parsedContent)) {
      parts.push(...parsedContent);
    }

    if (input.supportsImageInput) {
      parts.push(
        ...(await buildWorkspaceMediaParts(imageFiles, budget, deferred, "image/png")),
      );
    } else {
      unsupportedAttachments.push(...imageFiles);
    }

    const sendable = (files: WorkspaceFile[]) =>
      files.filter((file) => (file.size ?? 0) <= MAX_DIRECT_MEDIA_BYTES);
    const oversized = (files: WorkspaceFile[]) =>
      files.filter((file) => (file.size ?? 0) > MAX_DIRECT_MEDIA_BYTES);

    if (input.supportsAudioInput) {
      parts.push(...(await buildWorkspaceMediaParts(sendable(audioFiles), budget, deferred)));
      unsupportedAttachments.push(...oversized(audioFiles));
    } else {
      unsupportedAttachments.push(...audioFiles);
    }

    if (input.supportsVideoInput) {
      parts.push(...(await buildWorkspaceMediaParts(sendable(videoFiles), budget, deferred)));
      unsupportedAttachments.push(...oversized(videoFiles));
    } else {
      unsupportedAttachments.push(...videoFiles);
    }

    if (deferred.length > 0) {
      unsupportedAttachments.push(...deferred);
      memoryLimitedAttachments.push(...deferred);
      parts.push({
        type: "text",
        text: `${deferred.length} attachment(s) were not included as direct media because of the mobile memory limit. Direct-media omission does not mean they have never been inspected: reuse prior conversation evidence and saved results, and inspect only missing information relevant to the current request.`,
      });
    }

    converted.push({
      role: message.role,
      content:
        parts.length === 1 &&
        parts[0]?.type === "text" &&
        typeof parts[0].text === "string"
          ? parts[0].text
          : parts,
    } as ModelMessage);
  }

  if (omittedHistoryAttachments > 0) {
    appendNoteToLastUserMessage(
      converted,
      `${omittedHistoryAttachments} attachment(s) from earlier turns were not resent as direct media, to keep this request within the phone's memory limit. They still exist in the workspace; reuse prior conversation evidence, and inspect them with the file tools only if the current request needs them.`,
    );
  }

  return {
    messages: converted,
    unsupportedAttachments,
    memoryLimitedAttachments,
  };
}

/** Attach a note to the newest user turn without adding a fake message. */
function appendNoteToLastUserMessage(messages: ModelMessage[], note: string) {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message.role !== "user") continue;

    if (typeof message.content === "string") {
      messages[index] = {
        ...message,
        content: message.content.trim()
          ? `${message.content}\n\n${note}`
          : note,
      } as ModelMessage;
    } else if (Array.isArray(message.content)) {
      messages[index] = {
        ...message,
        content: [...message.content, { type: "text", text: note }],
      } as ModelMessage;
    }
    return;
  }
}
