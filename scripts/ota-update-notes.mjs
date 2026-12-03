#!/usr/bin/env node

import { readFile, writeFile } from "node:fs/promises";

import { diffReleaseNotes } from "./merge-release-notes.mjs";

/**
 * Writes the release-note delta for one OTA update.
 *
 * Usage:
 *   node scripts/ota-update-notes.mjs <previous-notes> <current-notes> <output>
 *
 * Pass `-` for the previous notes when there is no base commit (for example a
 * manual workflow run): the whole current changelog is then treated as new.
 */
async function readOptional(path) {
  if (!path || path === "-") return "";
  try {
    return await readFile(path, "utf8");
  } catch {
    // The file may not exist in the base commit yet.
    return "";
  }
}

const [previousPath, currentPath, outputPath] = process.argv.slice(2);

if (!currentPath || !outputPath) {
  console.error(
    "Usage: node scripts/ota-update-notes.mjs <previous-notes|-> <current-notes> <output>",
  );
  process.exitCode = 1;
} else {
  const [previous, current] = await Promise.all([
    readOptional(previousPath),
    readOptional(currentPath),
  ]);
  await writeFile(outputPath, diffReleaseNotes(previous, current), "utf8");
}
