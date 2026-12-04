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
export const INIT_PROMPT_TEMPLATE = `Create or update \`AGENTS.md\` for this project folder.

The goal is a compact instruction file that helps future agent sessions avoid mistakes and ramp up quickly. Every line should answer: "Would an agent likely miss this without help?" If not, leave it out.

User-provided focus or constraints (honor these):
$ARGUMENTS

## How to investigate

Use the available file tools to inspect the project. Read the highest-value sources first:
- \`README*\`, root manifests, workspace config, lockfiles
- build, test, lint, formatter, typecheck, and codegen config
- CI workflows and pre-commit / task runner config
- existing instruction files (\`AGENTS.md\`, \`CLAUDE.md\`, \`.cursor/rules/\`, \`.cursorrules\`, \`.github/copilot-instructions.md\`)
- repo-local agent config

If architecture is still unclear after reading config and docs, inspect a small number of representative code files to find the real entrypoints, package boundaries, and execution flow. Prefer reading the files that explain how the system is wired together over random leaf files.

Prefer executable sources of truth over prose. If docs conflict with config or scripts, trust the executable source and only keep what you can verify.

## What to extract

Look for the highest-signal facts for an agent working in this repo:
- exact developer commands, especially non-obvious ones
- how to run a single test, a single package, or a focused verification step
- required command order when it matters, such as \`lint -> typecheck -> test\`
- monorepo or multi-package boundaries, ownership of major directories, and the real app/library entrypoints
- framework or toolchain quirks: generated code, migrations, codegen, build artifacts, special env loading, dev servers, infra deploy flow
- testing quirks: fixtures, integration test prerequisites, snapshot workflows, required services, flaky or expensive suites
- important constraints from existing instruction files worth preserving

Good \`AGENTS.md\` content is usually hard-earned context that took reading multiple files to infer.

## Questions

Only ask the user questions if the repo cannot answer something important. Use the question tool for one short batch at most.

Good questions:
- undocumented team conventions
- branch / PR / release expectations
- missing setup or test prerequisites that are known but not written down

Do not ask about anything the repo already makes clear.

## Writing rules

Include only high-signal, repo-specific guidance such as:
- exact commands and shortcuts the agent would otherwise guess wrong
- architecture notes that are not obvious from filenames
- conventions that differ from language or framework defaults
- setup requirements, environment quirks, and operational gotchas
- references to existing instruction sources that matter

Exclude:
- generic software advice
- long tutorials or exhaustive file trees
- obvious language conventions
- speculative claims or anything you could not verify
- content better stored in another file and referenced from \`AGENTS.md\`

When in doubt, omit.

Prefer short sections and bullets. If the repo is simple, keep the file simple. If the repo is large, summarize the few structural facts that actually change how an agent should work.

Write the finished file to \`AGENTS.md\` at the project root with the file tools available in this chat. Do not create it as a workspace document or paste the whole file into chat. If \`AGENTS.md\` already exists at {{path}}, improve it in place rather than rewriting blindly. Preserve verified useful guidance, delete fluff or stale claims, and reconcile it with the current code.

After writing the file, reply with a short summary of what you added or changed.`;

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
