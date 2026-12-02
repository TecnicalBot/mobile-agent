# ACP harness bridges

A dependency-free HTTP/SSE bridge that exposes host-side Agent Client Protocol
(ACP) harnesses to the Mobile Agent app. One file implements the transport,
token, pairing, and file-upload behavior for every harness. The launchers under
`tools/<harness>-bridge/` are thin imports of this implementation, so they
cannot drift from each other.

The app does not need Termux or a harness install on the phone. Run the bridge
on any machine that has the harness CLI of your choice, then point the app at
it.

## Run with npx

If Node.js 20 or newer is already installed, skip the installer:

```bash
npx mabridge
```

`npx` downloads the published `mabridge` package and starts every harness it
finds. Use the installer below when Node.js is missing, because it can add a
portable Node.js and a persistent `mabridge` command.

## Install

The installer downloads the single-file bridge, adds a portable Node.js when
needed, creates the shared token, installs `mabridge`, and checks which harness
CLIs are available:

```bash
curl -fsSL https://raw.githubusercontent.com/tecnicalbot/mobile-agent/main/tools/install.sh | sh
mabridge
```

`mabridge` starts every installed harness on the LAN, binds to `0.0.0.0`, and
prints a five-minute pairing QR. In the app, open **Settings → Harnesses** and
scan it. One scan configures every bridge in the code. The QR is single-use; the
stable token is created once and reused across restarts.

Useful variants:

```bash
mabridge --no-pair              # print the URLs and token instead
mabridge --only codex           # start one harness
mabridge --codex-port 7813      # change one port
mabridge --cwd ~/code/project   # default working directory
mabridge --update               # refresh bridge.mjs
mabridge --help                 # list every harness and default port
```

## Supported harnesses

| Harness | Default port | Command | Sign in once with |
| --- | ---: | --- | --- |
| Antigravity | `7801` | `agy acp` | `agy acp --login` |
| Claude | `7802` | `claude-agent-acp` | `claude auth login` or `ANTHROPIC_API_KEY` |
| Codex | `7803` | `codex-acp` | `codex login`, `CODEX_API_KEY`, or `OPENAI_API_KEY` |
| Gemini CLI | `7804` | `gemini --acp` | run `gemini` once, or set `GEMINI_API_KEY` |
| Qwen Code | `7805` | `qwen --acp` | run `qwen` once, or configure a provider key |
| Kimi Code | `7806` | `kimi acp` | `kimi login` |
| GitHub Copilot | `7807` | `copilot --acp --stdio` | run `copilot` and sign in with GitHub |
| Goose | `7808` | `goose acp` | `goose configure` |
| Cursor | `7809` | `agent acp` (or `cursor-agent acp`) | `agent login` or `CURSOR_API_KEY` |
| Kiro | `7810` | `kiro-cli acp` | `kiro-cli login` |
| Mistral Vibe | `7811` | `vibe-acp` | run `vibe` once, or set `MISTRAL_API_KEY` |

Install hints are printed by `mabridge --help` and by the installer. The bridge
inherits its environment, so API keys exported in your shell are available to
the harness.

The app does not open a terminal, so it cannot complete an interactive sign-in
on the host. Run the sign-in command in a terminal first, then reconnect in
**Settings → Harnesses**.

## Manual single-file use

Download just the bridge:

```bash
curl -fsSL https://raw.githubusercontent.com/tecnicalbot/mobile-agent/main/tools/acp-bridge/bridge.mjs \
  -o mobile-agent-bridge.mjs

# Every installed harness, with a pairing QR:
node mobile-agent-bridge.mjs --lan --pair

# One harness:
node mobile-agent-bridge.mjs --harness codex --lan --port 7803 --pair
```

The downloaded file contains every profile, the shared token logic, pairing
endpoints, and the upload endpoint. `qrcode-terminal` is optional; without it,
`--pair` prints the payload for the installer-managed command instead of drawing
a QR.

Repo contributors can use the launchers directly:

```bash
node tools/start-bridges.mjs --lan --pair
# or from the repo root:
npm run bridges -- --lan --pair

# One harness:
node tools/codex-bridge/bridge.mjs --port 7803 --pair
```

Deep dives for the original two harnesses live in
[Antigravity](../antigravity-bridge/README.md) and
[Claude](../claude-bridge/README.md).

## Flags

The all-harness runner accepts:

- `--host <address>` / `--lan` — bind address, `0.0.0.0` by default.
- `--only <harness>` — start one profile.
- `--<harness>-port <n>` — override one port.
- `--token-file <path>` — shared stable token file.
- `--cwd <path>` — default session working directory.
- `--pair` / `--no-pair` — control the one-time pairing QR.
- `--help` — list every harness and default port.

A single launcher accepts `--port`, `--token-file`, `--cwd`, `--pair`,
`--agent`, and harness-specific overrides. Run `--help` on the launcher for the
exact list.

## Security

- Every bridge shares one stable token. Without `--token` or `--token-file`, the
  first bridge creates one and prints it; later runs read the same file.
- A non-loopback bind refuses to start without a token.
- Pairing codes are single-use and expire after five minutes. The long-lived
  token is only returned after a code is redeemed, so it never appears in the
  QR.
- The bridge serves plain HTTP. Use it on a trusted LAN, or put it behind HTTPS
  or a private tunnel before exposing it to the internet.
- One process runs per harness. Restarting or crashing one does not stop the
  others.
