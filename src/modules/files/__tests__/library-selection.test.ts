import { describe, expect, it } from "vitest";

import type { LibraryFile } from "@/modules/files/library-catalog";
import {
  deletableLibraryFiles,
  pruneSelectedIds,
  selectAllSelectedIds,
  toggleSelectedId,
} from "@/modules/files/library-selection";

function file(id: string, overrides: Partial<LibraryFile> = {}): LibraryFile {
  return {
    id,
    displayName: `${id}.png`,
    originalName: null,
    mimeType: "image/png",
    size: 100,
    relativePath: `${id}/image.png`,
    sourceKind: "created",
    sourceMarkdown: null,
    sourceSpec: null,
    createdAt: "2026-11-21T10:00:00.000Z",
    updatedAt: "2026-11-21T10:00:00.000Z",
    uri: `file:///${id}/image.png`,
    conversationIds: [],
    ...overrides,
  };
}

describe("library selection", () => {
  it("toggles ids without mutating the current selection", () => {
    const selected = new Set(["a"]);

    expect([...toggleSelectedId(selected, "b")]).toEqual(["a", "b"]);
    expect([...toggleSelectedId(selected, "a")]).toEqual([]);
    expect([...selected]).toEqual(["a"]);
  });

  it("prunes selections that are hidden by the current filter", () => {
    const selected = new Set(["a", "b", "c"]);

    expect([...pruneSelectedIds(selected, ["a", "c"])]).toEqual(["a", "c"]);
    expect(pruneSelectedIds(selected, ["a", "b", "c"])).toBe(selected);
  });

  it("selects all visible ids and clears when all are selected", () => {
    const selected = new Set(["a"]);

    expect([...selectAllSelectedIds(selected, ["a", "b"])]).toEqual(["a", "b"]);
    expect([...selectAllSelectedIds(new Set(["a", "b"]), ["a", "b"])]).toEqual(
      [],
    );
    expect([...selectAllSelectedIds(selected, [])]).toEqual([]);
  });

  it("keeps generated images out of bulk delete but not out of selection", () => {
    const workspace = file("workspace");
    const generated = file("generated", { generated: true });

    expect(deletableLibraryFiles([workspace, generated])).toEqual([workspace]);
  });
});
