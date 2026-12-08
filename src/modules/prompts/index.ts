/**
 * Prompt text files live in `src/modules/prompts/text` and are imported as
 * strings (Metro transformer in `scripts/metro-prompt-transformer.js`, Vitest
 * loader in `vitest.config.mts`).
 *
 * Use `{{placeholder}}` for values that code fills in at runtime. Keep control
 * flow, tool lists, and other dynamic structure in TypeScript; keep the prose
 * in the text files.
 */
export function renderPrompt(
  template: string,
  values: Record<string, string | number | null | undefined>,
) {
  return template.replace(
    /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g,
    (_match, key: string) => {
      const value = values[key];
      return value === null || value === undefined ? "" : String(value);
    },
  );
}

/** Trim a prompt file and collapse the blank lines left by empty sections. */
export function cleanPrompt(text: string) {
  return text.replace(/\n{3,}/g, "\n\n").trim();
}
