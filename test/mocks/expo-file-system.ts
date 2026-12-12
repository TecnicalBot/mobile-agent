/**
 * In-memory stand-in for `expo-file-system` used by the default Vitest setup.
 *
 * The real package ships native modules and React Native Flow sources that the
 * Node test runner cannot parse, so any module that (transitively) imports it
 * would otherwise fail to load. Tests that need richer behavior still mock the
 * module themselves; this stub only makes imports safe and provides the few
 * members the app calls at module scope.
 */
import { vi } from "vitest";

type Entry =
  | { kind: "file"; content: string; modifiedAt: number }
  | { kind: "directory" };

const entries = new Map<string, Entry>();

function join(parts: (string | { uri: string })[]): string {
  return parts
    .map((part) => (typeof part === "string" ? part : part.uri))
    .join("/")
    .replace(/\/+/g, "/")
    .replace(":/", "://");
}

export class Directory {
  uri: string;

  constructor(...parts: (string | { uri: string })[]) {
    this.uri = join(parts);
  }

  get exists() {
    return entries.get(this.uri)?.kind === "directory";
  }

  get name() {
    return this.uri.split("/").pop() ?? "";
  }

  create() {
    entries.set(this.uri, { kind: "directory" });
  }

  delete() {
    entries.delete(this.uri);
  }

  list(): (File | Directory)[] {
    return [...entries.keys()]
      .filter(
        (key) =>
          key.startsWith(`${this.uri}/`) &&
          !key.slice(this.uri.length + 1).includes("/"),
      )
      .map((key) =>
        entries.get(key)?.kind === "directory"
          ? new Directory(key)
          : new File(key),
      );
  }
}

export class File {
  uri: string;

  constructor(...parts: (string | { uri: string })[]) {
    this.uri = join(parts);
  }

  get exists() {
    return entries.get(this.uri)?.kind === "file";
  }

  get size() {
    const entry = entries.get(this.uri);
    return entry?.kind === "file" ? entry.content.length : 0;
  }

  get name() {
    return this.uri.split("/").pop() ?? "";
  }

  create() {
    if (!entries.has(this.uri)) {
      entries.set(this.uri, { kind: "file", content: "", modifiedAt: Date.now() });
    }
  }

  write(content: string | Uint8Array, options?: { append?: boolean; encoding?: string }) {
    const text =
      typeof content === "string"
        ? content
        : Buffer.from(content).toString("utf8");
    const existing = entries.get(this.uri);
    const previous =
      options?.append && existing?.kind === "file" ? existing.content : "";
    entries.set(this.uri, {
      kind: "file",
      content: `${previous}${text}`,
      modifiedAt: Date.now(),
    });
  }

  get modificationTime() {
    const entry = entries.get(this.uri);
    return entry?.kind === "file" ? entry.modifiedAt : 0;
  }

  text() {
    const entry = entries.get(this.uri);
    return entry?.kind === "file" ? entry.content : "";
  }

  textSync() {
    return this.text();
  }

  delete() {
    entries.delete(this.uri);
  }

  copy(destination: File | Directory) {
    const entry = entries.get(this.uri);
    if (entry) entries.set(destination.uri, { ...entry });
  }

  move(destination: File | Directory) {
    this.copy(destination);
    entries.delete(this.uri);
  }
}

export const Paths = {
  document: "file:///document",
  cache: "file:///cache",
  get availableDiskSpace() {
    return 10_000_000_000;
  },
};

export function __resetFileSystem() {
  entries.clear();
  vi.clearAllTimers();
}

export function __setFileModificationTime(uri: string, time: number) {
  const entry = entries.get(uri);
  if (entry?.kind === "file") entry.modifiedAt = time;
}

export default { Directory, File, Paths };
