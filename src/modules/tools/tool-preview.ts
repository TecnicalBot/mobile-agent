import type { ToolExecutionRecord } from "@/core/types/app-state";
import { isToolMediaUri } from "@/modules/tools/tool-media-uri";

/**
 * Preview text is persisted with every tool record (message metadata), so it
 * is bounded like the other captured content in the chat renderer.
 */
export const TOOL_PREVIEW_TEXT_LIMIT = 20_000;

/**
 * The only tool-output shapes a harness adapter needs to normalize. Direct
 * tools already know their own preview, but every remote harness eventually
 * reports text and/or files for a completed tool call.
 */
export type ToolPreviewContentPart =
  | { type: "text"; text: string }
  | { type: "file"; uri: string; mime: string; name?: string | null };

function previewString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/**
 * A title is a short target label, not a blob of tool content. Skip fields
 * that look like pasted output and bound the ones we do show, matching the
 * renderer's own `toolObjectLabel` filter.
 */
function usableTitle(value: string | null): string | null {
  if (!value || value.length > 200) {
    return null;
  }
  return value.length > 48 ? `${value.slice(0, 48)}…` : value;
}

/** A short, human-readable target for the trace row. */
export function toolPreviewTitle(fallback: string, input: unknown): string {
  if (!input || typeof input !== "object" || Array.isArray(input)) return fallback;
  const record = input as Record<string, unknown>;
  const preferred = /bash|shell|command/i.test(fallback)
    ? ["command", "description"]
    : /grep|glob|search/i.test(fallback)
      ? ["pattern", "query", "path"]
      : [
          "filePath",
          "filepath",
          "path",
          "file",
          "filename",
          "command",
          "pattern",
          "query",
          "url",
          "description",
          "prompt",
          "name",
          "title",
        ];
  for (const key of preferred) {
    const value = usableTitle(previewString(record[key]));
    if (value) return value;
  }
  for (const value of Object.values(record)) {
    const text = usableTitle(previewString(value));
    if (text) return text;
  }
  return fallback;
}

/**
 * Inline base64 images are persisted inside message metadata. A few full-size
 * screenshots can add megabytes to every chat row, so keep small previews
 * inline and let larger ones fall back to the file label.
 */
export const MAX_INLINE_IMAGE_URI_CHARS = 512 * 1024;

/**
 * Even small images add up: one record with a dozen frames would persist
 * several megabytes. Extra images stay as file labels like other binaries.
 */
export const TOOL_PREVIEW_IMAGE_LIMIT = 6;

/**
 * Remote host paths cannot be opened on this device. `allowFileImages` is for
 * local harnesses whose `file://` URIs really do exist on the phone. `media://`
 * is our own tool-media directory, so it is always safe.
 */
function isRenderableImage(uri: string, allowFileImages: boolean): boolean {
  return (
    /^https?:\/\//i.test(uri) ||
    (/^data:image\//i.test(uri) && uri.length <= MAX_INLINE_IMAGE_URI_CHARS) ||
    /^workspace:\/\//i.test(uri) ||
    isToolMediaUri(uri) ||
    (allowFileImages && /^file:\/\//i.test(uri))
  );
}

/**
 * Build the same `preview` shape direct tools persist, from protocol-neutral
 * tool input and content parts. Harness adapters should call this instead of
 * inventing their own preview/title rules.
 */
export function buildToolPreview(input: {
  fallbackTitle: string;
  input?: unknown;
  content?: readonly ToolPreviewContentPart[] | null;
  allowFileImages?: boolean;
}): NonNullable<ToolExecutionRecord["preview"]> {
  const title = toolPreviewTitle(input.fallbackTitle, input.input);
  const preview: NonNullable<ToolExecutionRecord["preview"]> = { title };
  const textParts: string[] = [];
  const images: { uri: string; mimeType: string; title: string }[] = [];
  for (const item of input.content ?? []) {
    if (item.type === "text") {
      textParts.push(item.text);
      continue;
    }
    if (
      item.mime.startsWith("image/") &&
      images.length < TOOL_PREVIEW_IMAGE_LIMIT &&
      isRenderableImage(item.uri, input.allowFileImages ?? false)
    ) {
      images.push({
        uri: item.uri,
        mimeType: item.mime,
        title: item.name?.trim() || title,
      });
      continue;
    }
    // Never surface a host path, but still tell the user a file came back.
    textParts.push(`[file] ${item.name?.trim() || item.mime}`);
  }
  const text = textParts.join("\n");
  if (text.trim()) {
    preview.text = text.slice(0, TOOL_PREVIEW_TEXT_LIMIT);
    preview.truncated = text.length > TOOL_PREVIEW_TEXT_LIMIT;
  }
  if (images.length === 1) {
    preview.uri = images[0].uri;
    preview.mimeType = images[0].mimeType;
  } else if (images.length > 1) {
    preview.images = images.map((image) => ({
      uri: image.uri,
      title: image.title,
    }));
  }
  return preview;
}
