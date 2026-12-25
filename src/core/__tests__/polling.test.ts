import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { startPolling } from "@/core/polling";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("startPolling", () => {
  it("loads immediately and waits between completed requests", async () => {
    const load = vi.fn().mockResolvedValue("ready");
    const onValue = vi.fn();
    const stop = startPolling({ load, onValue, intervalMs: 2000 });

    expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(onValue).toHaveBeenCalledWith("ready");
    await vi.advanceTimersByTimeAsync(1999);
    expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(load).toHaveBeenCalledTimes(2);
    stop();
    await vi.advanceTimersByTimeAsync(10000);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("does not overlap slow requests", async () => {
    const pending = Promise.withResolvers<string>();
    const load = vi.fn().mockReturnValue(pending.promise);
    const onValue = vi.fn();
    const stop = startPolling({ load, onValue, intervalMs: 2000 });

    await vi.advanceTimersByTimeAsync(10000);
    expect(load).toHaveBeenCalledTimes(1);
    pending.resolve("ready");
    await vi.advanceTimersByTimeAsync(0);
    expect(onValue).toHaveBeenCalledWith("ready");
    await vi.advanceTimersByTimeAsync(1999);
    expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(load).toHaveBeenCalledTimes(2);
    stop();
  });

  it("ignores results that arrive after cleanup", async () => {
    const pending = Promise.withResolvers<string>();
    const load = vi.fn().mockReturnValue(pending.promise);
    const onValue = vi.fn();
    const stop = startPolling({ load, onValue, intervalMs: 2000 });

    stop();
    stop();
    pending.resolve("stale");
    await vi.advanceTimersByTimeAsync(10000);
    expect(onValue).not.toHaveBeenCalled();
    expect(load).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("recovers from rejected requests", async () => {
    const load = vi.fn()
      .mockRejectedValueOnce(new Error("Native status unavailable"))
      .mockResolvedValue("ready");
    const onValue = vi.fn();
    const stop = startPolling({ load, onValue, intervalMs: 2000 });

    await vi.advanceTimersByTimeAsync(0);
    expect(onValue).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2000);
    expect(onValue).toHaveBeenCalledWith("ready");
    stop();
  });
});
