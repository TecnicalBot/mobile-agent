/**
 * Poll immediately, then wait between completed requests. Cleanup ignores any
 * in-flight result and prevents further work; failures are retried next time.
 */
export function startPolling<T>({
  load,
  onValue,
  intervalMs,
}: {
  load: () => Promise<T>;
  onValue: (value: T) => void;
  intervalMs: number;
}): () => void {
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const poll = async () => {
    try {
      const value = await load();
      if (!disposed) onValue(value);
    } catch {
      // A transient native/connection failure should not stop future checks.
    } finally {
      if (!disposed) timer = setTimeout(() => { void poll(); }, intervalMs);
    }
  };

  void poll();
  return () => {
    disposed = true;
    clearTimeout(timer);
  };
}
