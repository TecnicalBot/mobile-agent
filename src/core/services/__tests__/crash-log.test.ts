import { describe, expect, it, vi } from "vitest";

import {
  formatCrashEntry,
  INSTALL_CRASH_LOG_BATCH_LIMIT,
  writeCrashEntry,
} from "../crash-log";

const mocks = vi.hoisted(() => ({
  writes: [] as string[],
  size: 0,
}));

vi.mock("expo-file-system", () => ({
  Paths: { document: "file:///document" },
  Directory: class {
    get exists() {
      return true;
    }
    create() {}
  },
  File: class {
    get size() {
      return mocks.size;
    }
    write(value: string) {
      mocks.writes.push(value);
    }
  },
}));

describe("crash log entries", () => {
  it("describes an Error with its name, message and stack", () => {
    const error = new TypeError("Cannot read properties of undefined");
    const entry = formatCrashEntry(error, "fatal", "2026-12-12T10:00:00.000Z");

    expect(entry).toMatchObject({
      at: "2026-12-12T10:00:00.000Z",
      kind: "fatal",
      name: "TypeError",
      message: "Cannot read properties of undefined",
    });
    expect(entry.stack).toContain("TypeError");
  });

  it("serializes thrown values that are not Errors", () => {
    expect(formatCrashEntry({ code: 42 }, "unhandled-rejection")).toMatchObject({
      name: null,
      message: '{"code":42}',
      stack: null,
    });
    expect(formatCrashEntry("boom", "error").message).toBe("boom");
  });

  it("survives values that cannot be serialized", () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;

    expect(() => formatCrashEntry(circular, "error")).not.toThrow();
    expect(formatCrashEntry(circular, "error").message).toBe("[object Object]");
  });

  it("appends entries and stops after the per-launch cap", () => {
    for (let index = 0; index < INSTALL_CRASH_LOG_BATCH_LIMIT + 5; index += 1) {
      writeCrashEntry(
        formatCrashEntry(new Error(`boom ${index}`), "error"),
      );
    }

    expect(mocks.writes).toHaveLength(INSTALL_CRASH_LOG_BATCH_LIMIT);
    expect(JSON.parse(mocks.writes[0]!)).toMatchObject({
      kind: "error",
      message: "boom 0",
    });
  });
});
