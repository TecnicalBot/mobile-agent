/**
 * Keeps a run alive while a tool is doing work it cannot report byte progress
 * for (native clip transcoding, writing a large preview document, compositing
 * frames). The run's inactivity timer is per-event; a tool that spends minutes
 * inside one `await` would otherwise abort the whole turn.
 *
 * The returned function stops the heartbeat and is safe to call twice.
 */
export const ACTIVITY_HEARTBEAT_MS = 15_000;

export function startActivityHeartbeat(
  onActivity: (() => void) | undefined,
  intervalMs: number = ACTIVITY_HEARTBEAT_MS,
): () => void {
  if (!onActivity) {
    return () => {};
  }

  const timer = setInterval(onActivity, intervalMs);

  return () => {
    clearInterval(timer);
  };
}
