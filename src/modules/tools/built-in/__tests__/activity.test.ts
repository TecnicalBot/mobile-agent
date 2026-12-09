import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ACTIVITY_HEARTBEAT_MS,
  startActivityHeartbeat,
} from "@/modules/tools/built-in/activity";

describe("startActivityHeartbeat", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reports activity on an interval until stopped", () => {
    vi.useFakeTimers();
    const onActivity = vi.fn();

    const stop = startActivityHeartbeat(onActivity);
    vi.advanceTimersByTime(ACTIVITY_HEARTBEAT_MS - 1);
    expect(onActivity).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onActivity).toHaveBeenCalledTimes(1);

    stop();
    vi.advanceTimersByTime(ACTIVITY_HEARTBEAT_MS * 2);
    expect(onActivity).toHaveBeenCalledTimes(1);
  });

  it("is a no-op without a callback and tolerates a second stop", () => {
    vi.useFakeTimers();
    const onActivity = vi.fn();

    const stopMissing = startActivityHeartbeat(undefined);
    expect(() => stopMissing()).not.toThrow();

    const stop = startActivityHeartbeat(onActivity);
    stop();
    expect(() => stop()).not.toThrow();
    vi.advanceTimersByTime(ACTIVITY_HEARTBEAT_MS);
    expect(onActivity).not.toHaveBeenCalled();
  });
});
