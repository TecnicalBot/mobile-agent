import initPromptTemplate from "@/modules/prompts/text/init-command.md";

/**
 * `/init` builds or refreshes an `AGENTS.md` for the project folder that the
 * chat has access to. The composer treats the command as conversation state:
 * the transcript keeps the short `/init` line while the model receives the
 * full investigation prompt below.
 */
export const INIT_COMMAND = "/init";

export const INIT_COMMAND_LABEL = "Generate AGENTS.md";

/**
 * Adapted from OpenCode's built-in `initialize.txt` prompt. Keep it focused on
 * facts that a future agent would otherwise get wrong; the model has file
 * tools, so anything it can read does not belong in the file by default.
 */
export const INIT_PROMPT_TEMPLATE = initPromptTemplate.trim();

export type InitCommandInput = {
  /** Text typed after `/init`, used as user-provided focus. */
  focus: string;
};

const INIT_COMMAND_PATTERN = /^\/init(?:\s+([\s\S]*))?$/i;

/**
 * Returns the parsed command for `/init` and `/init <focus>`, or null for any
 * ordinary prompt. Matching is case-insensitive like the other built-in
 * commands, but a leading word such as `/initiate` is not a match.
 */
export function parseInitCommandInput(input: string): InitCommandInput | null {
  const match = INIT_COMMAND_PATTERN.exec(input.trim());

  if (!match) {
    return null;
  }

  return { focus: (match[1] ?? "").trim() };
}

export function isInitCommandInput(input: string): boolean {
  return parseInitCommandInput(input) !== null;
}

export function buildInitPrompt(
  input: {
    focus?: string | null;
    folderName?: string | null;
  } = {},
): string {
  const focus = input.focus?.trim() || "(none)";
  const path = input.folderName?.trim()
    ? `the root of the granted folder "${input.folderName.trim()}"`
    : "the project root";

  return INIT_PROMPT_TEMPLATE.replaceAll("{{path}}", path).replace(
    "$ARGUMENTS",
    () => focus,
  );
}
