import { Directory, File, Paths } from "expo-file-system";

const DIAGNOSTICS_DIRECTORY_SEGMENTS = ["mobile-agent", "diagnostics"] as const;
const CRASH_LOG_FILE_NAME = "crash.log";
/** One broken render loop can throw thousands of times; keep the log readable. */
export const INSTALL_CRASH_LOG_BATCH_LIMIT = 40;
const MAX_LOG_BYTES = 1_000_000;

export type CrashEntryKind = "error" | "fatal" | "unhandled-rejection";

export type CrashEntry = {
  at: string;
  kind: CrashEntryKind;
  name: string | null;
  message: string;
  stack: string | null;
};

/** Errors cross the RN bridge as arbitrary values, so describe defensively. */
export function formatCrashEntry(
  error: unknown,
  kind: CrashEntryKind,
  at: string = new Date().toISOString(),
): CrashEntry {
  if (error instanceof Error) {
    return {
      at,
      kind,
      name: error.name || null,
      message: error.message || String(error),
      stack: error.stack ?? null,
    };
  }

  let described: string;
  try {
    described =
      typeof error === "string" ? error : (JSON.stringify(error) ?? String(error));
  } catch {
    described = String(error);
  }

  return { at, kind, name: null, message: described, stack: null };
}

function getDiagnosticsDirectory(): Directory {
  return new Directory(Paths.document, ...DIAGNOSTICS_DIRECTORY_SEGMENTS);
}

function getCrashLogFile(): File {
  return new File(getDiagnosticsDirectory(), CRASH_LOG_FILE_NAME);
}

let written = 0;

/**
 * Append a crash entry to the diagnostics folder. Release builds have no
 * console, so this file is the only trace a JS crash leaves behind.
 */
export function writeCrashEntry(entry: CrashEntry) {
  if (written >= INSTALL_CRASH_LOG_BATCH_LIMIT) return;
  written += 1;

  const line = `${JSON.stringify(entry)}\n`;
  console.error(`[Crash] ${line.trimEnd()}`);

  try {
    const directory = getDiagnosticsDirectory();
    if (!directory.exists) {
      directory.create({ idempotent: true, intermediates: true });
    }
    const file = getCrashLogFile();
    // Start over when the log from previous launches grew too large.
    if ((file.size ?? 0) > MAX_LOG_BYTES) {
      file.write(line);
      return;
    }
    file.write(line, { append: true });
  } catch (cause) {
    console.error("crash-log: failed to persist entry", cause);
  }
}

/** Raw JSON-lines crash log, newest last. Empty when nothing was recorded. */
export async function readCrashLog(): Promise<string> {
  try {
    const file = getCrashLogFile();
    if (!file.exists) return "";
    return await file.text();
  } catch (cause) {
    console.error("crash-log: failed to read entries", cause);
    return "";
  }
}

/** Where the crash log lives, so a report can point at the file. */
export function crashLogPath(): string {
  return getCrashLogFile().uri;
}

type ReactNativeErrorUtils = {
  getGlobalHandler?: () => ((error: unknown, isFatal?: boolean) => void) | undefined;
  setGlobalHandler?: (
    handler: (error: unknown, isFatal?: boolean) => void,
  ) => void;
};

let installed = false;

/**
 * Record uncaught JS errors and unhandled promise rejections so the next
 * production build can explain a crash instead of only disappearing. Native
 * crashes (OOM, ANR) never reach JS and stay in Play Console / logcat.
 */
export function installCrashLogging() {
  if (installed) return;
  installed = true;

  const target = globalThis as typeof globalThis & {
    ErrorUtils?: ReactNativeErrorUtils;
    addEventListener?: (
      type: string,
      listener: (event: { reason?: unknown; promise?: unknown }) => void,
    ) => void;
  };

  const errorUtils = target.ErrorUtils;
  if (errorUtils?.setGlobalHandler) {
    const previous = errorUtils.getGlobalHandler?.();
    errorUtils.setGlobalHandler((error, isFatal) => {
      writeCrashEntry(formatCrashEntry(error, isFatal ? "fatal" : "error"));
      // Keep the framework's own handler: it shows the dev redbox and lets the
      // release build report the crash natively.
      previous?.(error, isFatal);
    });
  }

  target.addEventListener?.("unhandledrejection", (event) => {
    writeCrashEntry(formatCrashEntry(event?.reason, "unhandled-rejection"));
  });
}
