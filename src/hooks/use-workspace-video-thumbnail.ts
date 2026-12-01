import { getThumbnailAsync } from "expo-video-thumbnails";
import { useEffect, useState } from "react";

import { createThumbnailQueue } from "@/modules/files/thumbnail-queue";

const enqueue = createThumbnailQueue(2);

/**
 * Thumbnails are written to the cache directory, so remember the generated URI
 * for the session and share one in-flight job per video between recycled rows.
 */
const cache = new Map<string, string>();
const inflight = new Map<string, Promise<string | null>>();

/**
 * Generate (or reuse) a still frame for a workspace video. Mirrors
 * `useWorkspaceThumbnail` for images: one bounded background decode at a time,
 * cancellation when a recycled row scrolls away, and no re-decode once the
 * frame is cached.
 */
export function useWorkspaceVideoThumbnail(uri: string, updatedAt?: string) {
  const key = `${uri}:${updatedAt ?? ""}`;
  const [thumbnailUri, setThumbnailUri] = useState<string | null>(
    () => cache.get(key) ?? null,
  );

  useEffect(() => {
    const cached = cache.get(key);

    if (cached !== undefined) {
      setThumbnailUri(cached || null);
      return;
    }

    setThumbnailUri(null);
    const controller = new AbortController();
    let job = inflight.get(key);

    if (!job) {
      job = enqueue(async () => {
        try {
          const thumbnail = await getThumbnailAsync(uri, {
            quality: 0.7,
            time: 1000,
          });
          cache.set(key, thumbnail.uri);
          return thumbnail.uri;
        } catch {
          // Remember the failure so a recycled row does not keep retrying an
          // unsupported codec; the tile falls back to its play placeholder.
          cache.set(key, "");
          return null;
        } finally {
          inflight.delete(key);
        }
      }, controller.signal);
      inflight.set(key, job);
    }

    void job.then((next) => {
      if (!controller.signal.aborted) setThumbnailUri(next);
    });

    return () => {
      controller.abort();
    };
  }, [key, uri]);

  return thumbnailUri;
}
