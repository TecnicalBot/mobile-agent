/**
 * Large tool results (images, in particular) never belong in SQLite. The
 * harness normalizer writes them next to the other app files and keeps only a
 * short reference in message metadata, so the chat can still render them.
 *
 * The reference is relative on purpose: iOS app containers move between
 * installs and updates, so an absolute `file://` path stored today may be dead
 * after the next update.
 */
export const TOOL_MEDIA_SCHEME = "media://";

export function isToolMediaUri(uri: string): boolean {
  return uri.startsWith(TOOL_MEDIA_SCHEME);
}

/** The file name (inside the tool media directory) a reference points at. */
export function toolMediaFileName(uri: string): string {
  return uri.slice(TOOL_MEDIA_SCHEME.length);
}
