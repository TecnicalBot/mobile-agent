# Mobile Agent Plugins

Plugins are self-contained JavaScript files imported from Settings > Plugins.
They execute as trusted code inside the app, so only install code you trust.

Each file starts with a one-line JSON manifest:

```js
// @mobile-agent-plugin {"name":"example","version":"1.0.0"}
```

The file assigns a plugin definition to `module.exports`. Its `setup(api,
options)` function returns any combination of:

- `tool`: AI SDK tools described with JSON Schema. Set `mutating: true` to use
  the app's tool approval flow. Each tool supports:
  - `output`: where the result goes — `"model"` (default), `"user"` (result
    rendered for the user, model only gets a stub), `"both"`, or `"silent"`.
  - `timeoutMs`: max execution time in ms (default 120000).
  - `api.ai.generate(...)` is disabled inside tools unless the plugin's
    options set `allowAiInTools: true`.
- `action`: manually-runnable capabilities, same shape as tools
  (`description`, `title?`, `inputSchema?`, `mutating?`, `output?`,
  `timeoutMs?`, `run(args, context)`). Surfaced in Settings > Plugins and as
  chips above the chat composer. Inside actions, `api.ai.generate(...)` is
  always available.
- `system`: prompt segments, or a function returning prompt segments.
- `event`: handlers for `run:start`, `message:delta`, `tool:after`,
  `run:complete`, and `run:failed`.
- `dispose`: cleanup called when plugins reload.

During execution a tool/action can report progress via the second argument to
`execute(args, context)` / `run(args, context)`:

```js
async execute(args, context) {
  context.metadata?.({ title: "Step 2 of 5..." });
  ...
  return {
    title: "Done",
    output: "...",
    attachments: [{ mime: "image/png", uri: "file:///...", filename: "out.png" }],
  };
}
```

`attachments` render as images (for `image/*`) or filename rows in the chat
card / action result.

The host `api` exposes `fetch`, namespaced `storage`, encrypted `secrets`,
`emit`, `log`, and `ai.generate` (one-shot generation with the currently
selected provider/model). `api.fetch` is tied to the active tool/action's
abort signal. Plugins must bundle all dependencies into the single file;
runtime `import` and `require` are not available.

## Secrets

API keys and tokens are entered by the user in Settings > Plugins >
\<plugin> > Secrets, stored encrypted on-device, and never sent to the model.
Reference a secret only by key name:

```js
const token = await api.secrets.get("MY_API_KEY");
```

These key names are discovered automatically (Settings shows a field for each)
and reported to the agent, which directs the user to configure them. Do not
embed literal credentials in plugin code, and never ask the user to paste a
secret into the chat.

Third-party plugins are **not vendored in this repo**. The catalog
(`catalog/plugins.json`) stores only each plugin's public HTTPS URL (same as
skills); the app downloads the `.js` source at install time and keeps the device
copy refreshed via its `sourceUrl`. Do not commit third-party plugin `.js` files
into this repository.

First-party plugins maintained by this project are the exception: they live in
`catalog/plugins/*.js` and are referenced by their raw URL in this repository.
For example, `catalog/plugins/google-forms.js` is published as
`https://raw.githubusercontent.com/TecnicalBot/mobile-agent/refs/heads/main/catalog/plugins/google-forms.js`.

## Common import problems

- **`Not a Mobile Agent plugin: the file must start with a manifest header`** —
  the imported file is a plain script, tool definition, or bundle. Add the
  `// @mobile-agent-plugin {"name":"...","version":"..."}` line as the first
  line of the file, then re-import it.
- **`Plugin must assign an object with setup(api, options)`** — the file must
  use `module.exports = { setup(api, options) { return { ...hooks }; } }`.
  Plugins cannot use `import` or `require()` at runtime.
- **`Plugin setup failed: ...`** — `setup()` threw while loading. Import now
  validates the plugin before saving it, so the error points at the specific
  hook that failed.
- **Plugins are not tools.** A tool is one entry inside a plugin's `tool` hook;
  it cannot be installed by itself. To add a single capability, ask the agent
  to use its `managePlugin` tool, or wrap the code in a plugin file with the
  header above.

The in-app agent can also author plugins directly in chat (create/update/list/
delete tools and actions, including `mutating`, `output`, and `timeoutMs`, plus
optional system instructions) via its `managePlugin` tool — no file upload
needed.

## Complete example

```js
// @mobile-agent-plugin {"name":"example-tools","version":"1.0.0","description":"Example prompt, tool, and lifecycle hooks."}

module.exports = {
  async setup(api, options) {
    return {
      system: [
        typeof options.systemNote === "string"
          ? options.systemNote
          : "The example plugin is active.",
      ],
      tool: {
        repeatText: {
          description: "Repeat text a requested number of times.",
          inputSchema: {
            type: "object",
            properties: {
              text: { type: "string" },
              count: { type: "integer", minimum: 1, maximum: 10 },
            },
            required: ["text", "count"],
            additionalProperties: false,
          },
          async execute(input) {
            return Array(input.count).fill(input.text).join(" ");
          },
        },
      },
      event: {
        "run:complete"(event) {
          api.log("Run completed", event);
        },
      },
    };
  },
};

// Actions are run manually (Settings > Plugins, or chat chips):
//
//   action: {
//     summarizeNotes: {
//       title: "Summarize my notes",
//       description: "Summarize today's notes with the active model.",
//       async run(args, context) {
//         const text = await api.storage.get("lastNotes");
//         return text
//           ? await api.ai.generate({ prompt: `Summarize:\n${text}` })
//           : "No notes stored yet.";
//       },
//     },
//   },
```
