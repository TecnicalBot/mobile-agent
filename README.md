# Mobile Agent

Mobile Agent is an open-source AI agent built specifically for mobile devices that runs entirely on your phone.

## Demo

[![Mobile Agent demo](https://img.youtube.com/vi/_P_SQ0MW-aU/maxresdefault.jpg)](https://youtu.be/_P_SQ0MW-aU?si=klxA4b7RU3Y2j5iy)

## Features

- Connects with OpenCode, Antigravity, Claude, Codex, Gemini CLI, Qwen Code, Kimi Code, GitHub Copilot, Goose, Cursor, Kiro, and Mistral Vibe.
- Generate/Edit videos without any video generate model.
- On-device models that can run completely offline
- Runs completely on-device
- No external server required
- MCP support
- Skills system
- Persistent memory
- Multi-modal support
- Direct access to phone's internal storage
- Android permission-based access
- Community plugins
- Agent-built apps that install to your home screen (no store, no APK)
- Voice to text support.

## Installation

The application is distributed through GitHub Releases.

1. Download the latest APK from the Releases page.
2. Install the APK on your Android device.
3. Grant the required permissions.
4. Start using Mobile Agent.

## Connect a host harness

OpenCode runs directly. Antigravity, Claude, Codex, Gemini CLI, Qwen Code,
Kimi Code, GitHub Copilot, Goose, Cursor, Kiro, and Mistral Vibe run as
host-side ACP harnesses. On the computer that has one or more of those CLIs
installed, start the bridge:

```bash
npx mabridge
```

`npx` fetches the bridge; no install step is required. With no flags it starts
every installed harness on your LAN and prints a five-minute pairing QR. If
OpenCode is installed, the bridge runs its own `opencode pair` flow and folds
that one-time code into the same QR, so OpenCode needs no separate scan. In the
app, open **Settings → Harnesses** and scan the QR. One scan configures every
harness; the stable bridge token is created once and reused across restarts. A
short **Pairing link** is printed under the QR for devices without a camera. The
bridges keep running in the foreground until you press Ctrl+C.

Use `npx mabridge --no-pair` to print the URLs and token instead, or
`npx mabridge --remote` to expose the bridges through a Cloudflare HTTPS tunnel
when your phone is not on the same network. A tunnel URL is public, but every
request still requires the bridge token. See the
[ACP bridge guide](tools/acp-bridge/README.md) for every harness, flags, manual
setup, and security details. The
[Antigravity](tools/antigravity-bridge/README.md) and
[Claude](tools/claude-bridge/README.md) notes remain available for deeper
walkthroughs.

## Contributing

Contributions are welcome. Feel free to open an issue for bug reports, feature requests, or submit a pull request if you'd like to contribute.

## License

This project is licensed under the MIT License.
