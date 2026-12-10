import type { LibraryFile } from "./library-catalog";

/** Toggle one file in a selection without mutating the current set. */
export function toggleSelectedId(
  selected: ReadonlySet<string>,
  id: string,
): Set<string> {
  const next = new Set(selected);
  if (next.has(id)) {
    next.delete(id);
  } else {
    next.add(id);
  }
  return next;
}

/**
 * Keep only selections that are still visible after a filter/search change.
 * Returns the original set when nothing changed so callers can skip a render.
 */
export function pruneSelectedIds(
  selected: ReadonlySet<string>,
  visibleIds: readonly string[],
): ReadonlySet<string> {
  const visible = new Set(visibleIds);
  let changed = false;
  const next = new Set<string>();
  for (const id of selected) {
    if (visible.has(id)) {
      next.add(id);
    } else {
      changed = true;
    }
  }
  return changed ? next : selected;
}

/** Select everything visible, or clear when everything is already selected. */
export function selectAllSelectedIds(
  selected: ReadonlySet<string>,
  ids: readonly string[],
): Set<string> {
  if (ids.length === 0) {
    return new Set();
  }
  const allSelected = ids.every((id) => selected.has(id));
  return allSelected ? new Set() : new Set(ids);
}

/**
 * Generated images predate workspace storage and have no database row, so the
 * delete path cannot remove them. They remain downloadable.
 */
export function deletableLibraryFiles(
  files: readonly LibraryFile[],
): LibraryFile[] {
  return files.filter((file) => !file.generated);
}
