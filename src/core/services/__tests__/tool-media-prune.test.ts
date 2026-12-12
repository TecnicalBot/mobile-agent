import { File } from "expo-file-system";
import type { SQLiteDatabase } from "expo-sqlite";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  pruneOrphanedToolMedia,
  toolMediaDirectory,
} from "../tool-media";
import { __resetFileSystem, __setFileModificationTime } from "../../../../test/mocks/expo-file-system";

const DAY_MS = 24 * 60 * 60 * 1000;

function createFile(name: string, ageMs: number) {
  const directory = toolMediaDirectory();
  if (!directory.exists) directory.create();
  const file = new File(directory, name);
  file.write("x");
  __setFileModificationTime(file.uri, Date.now() - ageMs);
  return file;
}

function fakeDatabase(metadataRows: (string | null)[]): SQLiteDatabase {
  return {
    getAllAsync: vi.fn(async () =>
      metadataRows.map((metadata_json) => ({ metadata_json })),
    ),
  } as unknown as SQLiteDatabase;
}

describe("pruneOrphanedToolMedia", () => {
  beforeEach(() => {
    __resetFileSystem();
  });

  it("keeps referenced files and deletes old orphans", async () => {
    const referenced = createFile("keep.png", 3 * DAY_MS);
    const orphan = createFile("orphan.png", 3 * DAY_MS);

    const removed = await pruneOrphanedToolMedia(
      fakeDatabase([
        JSON.stringify({
          toolExecutions: [{ preview: { uri: "media://keep.png" } }],
        }),
      ]),
    );

    expect(removed).toBe(1);
    expect(referenced.exists).toBe(true);
    expect(orphan.exists).toBe(false);
  });

  it("keeps recent files that a run may not have persisted yet", async () => {
    const fresh = createFile("fresh.png", 0);

    expect(await pruneOrphanedToolMedia(fakeDatabase([]))).toBe(0);
    expect(fresh.exists).toBe(true);
  });

  it("finds references inside image lists too", async () => {
    const referenced = createFile("list.png", 3 * DAY_MS);

    const removed = await pruneOrphanedToolMedia(
      fakeDatabase([
        JSON.stringify({
          toolExecutions: [
            { preview: { images: [{ uri: "media://list.png" }] } },
          ],
        }),
      ]),
    );

    expect(removed).toBe(0);
    expect(referenced.exists).toBe(true);
  });
});
