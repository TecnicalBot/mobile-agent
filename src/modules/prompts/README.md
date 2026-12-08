# Prompt text files

Agent-facing prose lives here as plain text so it can be searched and edited
without touching TypeScript.

- `text/*.md` — prompt bodies. Use `{{placeholder}}` for runtime values.
- `index.ts` — `renderPrompt()` / `cleanPrompt()` helpers.

Imports are plain strings:

```ts
import workspacePrompt from "@/modules/prompts/text/workspace.md";
```

Metro inlines the file through `scripts/metro-prompt-transformer.js`; Vitest
does the same through the `prompt-text` plugin in `vitest.config.mts`. Add
`.md` or `.txt` here and it works in both without extra configuration.

Keep dynamic structure (tool lists, XML wrappers, conditional sections) in the
TypeScript builder and keep the prose in the text file. Tool schemas and
one-line tool descriptions stay next to their tools because they are part of
the API contract.

`text/workspace.md` is special: `buildWorkspaceSystemPrompt()` filters it
line-by-line so paragraphs about disabled tool families are dropped. Keep each
paragraph on its own line and keep the leading phrases (`To build an interactive
app`, `grep searches`, …) intact, or update the filter in
`src/modules/tools/built-in/prompts.ts` too.

