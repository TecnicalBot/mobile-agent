import { Directory, File, Paths } from "expo-file-system";
import type { SQLiteDatabase } from "expo-sqlite";

import {
  isToolMediaUri,
  TOOL_MEDIA_SCHEME,
  toolMediaFileName,
} from "@/modules/tools/tool-media-uri";

const MEDIA_DIRECTORY_SEGMENTS = ["mobile-agent", "tool-media"] as const;

/**
 * Base64 URIs above this stay inline (and fall back to a label in the trace).
 * The limit keeps a single decode from spiking memory; normal screenshots are
 * well under it.
 */
export const MAX_SAVED_IMAGE_URI_CHARS = 8 * 1024 * 1024;

/** A file this new may still belong to a run whose message row is in flight. */
const ORPHAN_GRACE_MS = 24 * 60 * 60 * 1000;

const MEDIA_REFERENCE_PATTERN = /media:\/\/[A-Za-z0-9._-]+/g;

const INLINE_IMAGE_PATTERN = /^data:(image\/[a-z0-9.+-]+);base64,/i;

const MIME_EXTENSIONS: Record<string, string> = {
  "image/avif": "avif",
  "image/bmp": "bmp",
  "image/gif": "gif",
  "image/heic": "heic",
  "image/heif": "heif",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/svg+xml": "svg",
  "image/webp": "webp",
};

function mediaDirectory(): Directory {
  return new Directory(Paths.document, ...MEDIA_DIRECTORY_SEGMENTS);
}

/** The directory holding tool result images. */
export function toolMediaDirectory(): Directory {
  return mediaDirectory();
}

function extensionFor(mimeType: string): string {
  return MIME_EXTENSIONS[mimeType] ?? "jpg";
}

/**
 * FNV-1a over the image bytes: the same image arriving on every harness poll
 * must reuse one file, and the name has to be stable without awaiting a hash.
 */
function mediaName(base64: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < base64.length; index += 1) {
    hash ^= base64.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${hash.toString(16)}-${base64.length.toString(36)}`;
}

/**
 * Move an inline base64 image out of message metadata and into the app's media
 * directory. Returns a `media://` reference, or the original URI when it is not
 * an inline image or could not be written.
 */
export function persistInlineImage(uri: string): string {
  if (uri.length > MAX_SAVED_IMAGE_URI_CHARS) return uri;
  const match = INLINE_IMAGE_PATTERN.exec(uri);
  if (!match) return uri;
  const base64 = uri.slice(match[0].length);
  if (!base64) return uri;

  try {
    const directory = mediaDirectory();
    if (!directory.exists) {
      directory.create({ idempotent: true, intermediates: true });
    }
    const name = `${mediaName(base64)}.${extensionFor(match[1]!.toLowerCase())}`;
    const file = new File(directory, name);
    if (!file.exists) {
      file.write(base64, { encoding: "base64" });
    }
    return `${TOOL_MEDIA_SCHEME}${name}`;
  } catch (error) {
    console.warn("tool-media: could not persist inline image", error);
    return uri;
  }
}

/** Renderable, device-local URI for a `media://` reference. */
export function resolveToolMediaUri(uri: string): string {
  if (!isToolMediaUri(uri)) return uri;
  const name = toolMediaFileName(uri);
  if (
    !name ||
    name === "." ||
    name === ".." ||
    name.includes("/") ||
    name.includes("\\")
  ) {
    return uri;
  }
  return new File(mediaDirectory(), name).uri;
}

type PreviewImageMetadata = {
  toolExecutions?: {
    preview?: { uri?: string; images?: { uri: string }[] };
  }[];
};

/**
 * Rewrite inline preview images already stored in a message's metadata. Used by
 * the database migration that moved tool images from SQLite to the media
 * directory; returns whether anything changed.
 */
export function migrateInlinePreviewImages(metadata: unknown): boolean {
  if (!metadata || typeof metadata !== "object") return false;
  const { toolExecutions } = metadata as PreviewImageMetadata;
  if (!Array.isArray(toolExecutions)) return false;

  let changed = false;
  for (const execution of toolExecutions) {
    const preview = execution?.preview;
    if (!preview) continue;

    if (typeof preview.uri === "string") {
      const next = persistInlineImage(preview.uri);
      if (next !== preview.uri) {
        preview.uri = next;
        changed = true;
      }
    }

    if (Array.isArray(preview.images)) {
      for (const image of preview.images) {
        if (!image || typeof image.uri !== "string") continue;
        const next = persistInlineImage(image.uri);
        if (next !== image.uri) {
          image.uri = next;
          changed = true;
        }
      }
    }
  }

  return changed;
}

/**
 * Delete tool media that no message references any more. Deleting a chat only
 * removes its rows, so without this sweep the images stay on disk forever.
 * Files written in the last day are kept: a run may not have persisted its
 * message row yet.
 */
export async function pruneOrphanedToolMedia(
  db: SQLiteDatabase,
  options?: { now?: number },
): Promise<number> {
  const rows = await db.getAllAsync<{ metadata_json: string | null }>(
    `SELECT metadata_json FROM messages WHERE metadata_json LIKE '%media://%'
     UNION ALL
     SELECT metadata_json FROM pending_inputs WHERE metadata_json LIKE '%media://%'`,
  );

  const referenced = new Set<string>();
  for (const row of rows) {
    if (!row.metadata_json) continue;
    for (const match of row.metadata_json.matchAll(MEDIA_REFERENCE_PATTERN)) {
      referenced.add(match[0].slice(TOOL_MEDIA_SCHEME.length));
    }
  }

  const directory = mediaDirectory();
  if (!directory.exists) return 0;

  const cutoff = (options?.now ?? Date.now()) - ORPHAN_GRACE_MS;
  let removed = 0;
  for (const entry of directory.list()) {
    if (!(entry instanceof File)) continue;
    if (referenced.has(entry.name)) continue;
    if ((entry.modificationTime ?? 0) > cutoff) continue;
    try {
      entry.delete();
      removed += 1;
    } catch (error) {
      console.warn("tool-media: could not remove orphan", error);
    }
  }
  return removed;
}
