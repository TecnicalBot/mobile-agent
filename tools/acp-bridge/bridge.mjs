#!/usr/bin/env node
/* global Buffer */
/**
 * Portable HTTP/SSE bridge for an ACP agent that speaks newline-delimited
 * JSON-RPC over stdio.
 *
 * The bridge keeps the agent process alive and exposes it over ordinary HTTP so
 * phones, tablets, and remote clients can talk to it without sharing a terminal.
 *
 *   POST /rpc     -> write one JSON-RPC message to the agent
 *   GET  /events  -> SSE stream of every JSON-RPC message from the agent
 *   POST /files   -> stream a large attachment into the session directory
 *   GET  /health  -> bridge and agent metadata
 *   POST /pair/request -> create a one-time pairing code (authenticated)
 *   POST /pair/redeem  -> exchange a pairing code for the stable token
 *
 * No required npm dependencies. Run this file directly for any harness:
 *
 *   node bridge.mjs --harness codex --host 0.0.0.0 --port 7803 --pair
 *   node bridge.mjs --harness claude --host 0.0.0.0 --port 7802 --pair
 *   node bridge.mjs --harness all --lan --pair
 *
 * The repo also has a thin launcher for every harness under
 * `tools/<harness>-bridge/`. The single file is the portable download.
 *
 * The token is required whenever the bridge listens on a non-loopback address.
 */

import { spawn, spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import {
  accessSync,
  chmodSync,
  constants as fsConstants,
  createWriteStream,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { mkdir, unlink } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir, hostname, networkInterfaces } from "node:os";
import { basename, delimiter, dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

export const BRIDGE_VERSION = "1.6.1";
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "::1", "localhost"]);
const MAX_UPLOAD_BYTES = 200 * 1024 * 1024;
const PAIRING_TTL_MS = 5 * 60 * 1000;
const PAIRING_TYPE = "mobile-agent-acp-pair";

/**
 * One token file is shared by every harness bridge. Restarting a bridge (or
 * switching between harnesses) reuses the same token instead of forcing the
 * app to reconnect.
 */
export function defaultTokenFile() {
  if (process.env.MOBILE_AGENT_BRIDGE_TOKEN_FILE)
    return process.env.MOBILE_AGENT_BRIDGE_TOKEN_FILE;
  const root =
    process.platform === "win32"
      ? process.env.APPDATA || homedir()
      : process.env.XDG_CONFIG_HOME || join(homedir(), ".config");
  return join(root, "mobile-agent", "bridge-token");
}

function readTokenFile(path) {
  try {
    return readFileSync(path, "utf8").trim() || null;
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw new Error(
      `Could not read the bridge token file at ${path}: ${error.message}`,
    );
  }
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function createTokenFile(path) {
  const token = randomBytes(32).toString("hex");
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  try {
    writeFileSync(path, `${token}\n`, { flag: "wx", mode: 0o600 });
    try {
      chmodSync(path, 0o600);
    } catch {
      // Windows does not use POSIX permissions.
    }
    return { token, created: true };
  } catch (error) {
    if (error.code === "EEXIST") {
      // Another process is creating the file. It writes the token immediately
      // after opening it, so retry briefly before treating the file as stale:
      // reading it in that window would otherwise overwrite a live token and
      // leave concurrently started bridges with different credentials.
      let existing = readTokenFile(path);
      for (let attempt = 0; !existing && attempt < 50; attempt += 1) {
        sleepSync(20);
        existing = readTokenFile(path);
      }
      if (existing) return { token: existing, created: false };
      // A previous run left an empty token file. Fill it instead of failing.
      writeFileSync(path, `${token}\n`, { mode: 0o600 });
      try {
        chmodSync(path, 0o600);
      } catch {
        // Windows does not use POSIX permissions.
      }
      return { token, created: true };
    }
    throw new Error(
      `Could not create the bridge token file at ${path}: ${error.message}`,
    );
  }
}

/**
 * Resolve the token without surprising existing loopback users:
 * - `--token` always wins and is never persisted.
 * - an explicit `--token-file` is read or created.
 * - the shared default file is reused when it exists.
 * - outside loopback, the shared file is created automatically.
 * - `requireToken` forces a token even on a loopback bind (used by tunnels).
 */
export function resolveBridgeToken({ host, token, tokenFile, requireToken = false }) {
  if (token.trim()) return { token, source: "flag", created: false };

  const path = (tokenFile || defaultTokenFile()).replace(
    /^~(?=$|\/|\\)/,
    homedir(),
  );
  const existing = readTokenFile(path);
  if (existing) return { token: existing, source: path, created: false };

  if (!tokenFile && !requireToken && LOOPBACK_HOSTS.has(host))
    return { token: "", source: null, created: false };

  const created = createTokenFile(path);
  return { token: created.token, source: path, created: created.created };
}

/**
 * @typedef {object} BridgeProfile
 * @property {string} id Stable harness id used by the mobile app.
 * @property {string} label Display name used in logs, docs, and usage text.
 * @property {string} service Value reported by `/health` and `/events`.
 * @property {number} defaultPort Default TCP port.
 * @property {string} envPrefix Prefix for environment-variable configuration.
 * @property {string} commandFlag CLI flag for the agent executable.
 * @property {string} commandEnv Environment variable for the agent executable.
 * @property {string} defaultCommand Default agent executable.
 * @property {string[]} [fallbackCommands] Alternate executable names to try.
 * @property {string[]} defaultArgs Arguments always passed to the agent.
 * @property {string} argFlag CLI flag for repeated extra agent arguments.
 * @property {boolean} supportsAddDir Whether the agent accepts `--add-dir`.
 * @property {boolean} supportsSkipPermissions Whether the agent accepts its
 *   own auto-approval flag.
 * @property {string} signInHint One-line setup hint for `--help`.
 * @property {string} installHint One-line install hint when the CLI is missing.
 * @property {string[]} acceptedTokenHeaders Extra non-standard token headers.
 */

/** @type {BridgeProfile} */
export const ANTIGRAVITY_PROFILE = {
  id: "antigravity",
  label: "Antigravity",
  service: "antigravity-bridge",
  defaultPort: 7801,
  envPrefix: "ANTIGRAVITY_BRIDGE",
  commandFlag: "--agy",
  commandEnv: "ANTIGRAVITY_AGY",
  defaultCommand: "agy",
  defaultArgs: ["acp"],
  argFlag: "--agy-arg",
  supportsAddDir: true,
  supportsSkipPermissions: true,
  signInHint: "Sign in once with `agy acp --login`.",
  installHint:
    "Install the Antigravity CLI (agy), then run `agy acp --login`.",
  acceptedTokenHeaders: ["x-antigravity-token"],
};

/** @type {BridgeProfile} */
export const CLAUDE_PROFILE = {
  id: "claude",
  label: "Claude",
  service: "claude-bridge",
  defaultPort: 7802,
  envPrefix: "CLAUDE_BRIDGE",
  commandFlag: "--claude-agent-acp",
  commandEnv: "CLAUDE_AGENT_ACP",
  defaultCommand: "claude-agent-acp",
  defaultArgs: [],
  argFlag: "--agent-arg",
  supportsAddDir: false,
  supportsSkipPermissions: false,
  signInHint:
    "Sign in once with `claude auth login` (subscription) or set ANTHROPIC_API_KEY.",
  installHint:
    "Install it with `npm install -g @agentclientprotocol/claude-agent-acp`.",
  acceptedTokenHeaders: ["x-claude-token", "x-agent-token"],
};

/** @type {BridgeProfile} */
export const CODEX_PROFILE = {
  id: "codex",
  label: "Codex",
  service: "codex-bridge",
  defaultPort: 7803,
  envPrefix: "CODEX_BRIDGE",
  commandFlag: "--codex",
  commandEnv: "CODEX_ACP",
  defaultCommand: "codex-acp",
  defaultArgs: [],
  argFlag: "--codex-arg",
  supportsAddDir: false,
  supportsSkipPermissions: false,
  signInHint:
    "Sign in once with `codex login`, or set CODEX_API_KEY/OPENAI_API_KEY.",
  installHint:
    "Install the Codex ACP adapter with `npm install -g @agentclientprotocol/codex-acp`.",
  acceptedTokenHeaders: ["x-codex-token", "x-agent-token"],
};

/** @type {BridgeProfile} */
export const GEMINI_PROFILE = {
  id: "gemini",
  label: "Gemini CLI",
  service: "gemini-bridge",
  defaultPort: 7804,
  envPrefix: "GEMINI_BRIDGE",
  commandFlag: "--gemini",
  commandEnv: "GEMINI_CLI",
  defaultCommand: "gemini",
  defaultArgs: ["--acp"],
  argFlag: "--gemini-arg",
  supportsAddDir: false,
  supportsSkipPermissions: false,
  signInHint: "Sign in once by running `gemini`.",
  installHint:
    "Install Gemini CLI, then run `gemini --acp` once to verify it starts.",
  acceptedTokenHeaders: ["x-gemini-token", "x-agent-token"],
};

/** @type {BridgeProfile} */
export const QWEN_PROFILE = {
  id: "qwen",
  label: "Qwen Code",
  service: "qwen-bridge",
  defaultPort: 7805,
  envPrefix: "QWEN_BRIDGE",
  commandFlag: "--qwen",
  commandEnv: "QWEN_CODE",
  defaultCommand: "qwen",
  defaultArgs: ["--acp"],
  argFlag: "--qwen-arg",
  supportsAddDir: false,
  supportsSkipPermissions: false,
  signInHint: "Sign in once by running `qwen`.",
  installHint:
    "Install Qwen Code, then run `qwen --acp` once to verify it starts.",
  acceptedTokenHeaders: ["x-qwen-token", "x-agent-token"],
};

/** @type {BridgeProfile} */
export const KIMI_PROFILE = {
  id: "kimi",
  label: "Kimi Code",
  service: "kimi-bridge",
  defaultPort: 7806,
  envPrefix: "KIMI_BRIDGE",
  commandFlag: "--kimi",
  commandEnv: "KIMI_CODE",
  defaultCommand: "kimi",
  defaultArgs: ["acp"],
  argFlag: "--kimi-arg",
  supportsAddDir: false,
  supportsSkipPermissions: false,
  signInHint: "Sign in once with `kimi login`.",
  installHint:
    "Install Kimi Code CLI, then run `kimi acp` once to verify it starts.",
  acceptedTokenHeaders: ["x-kimi-token", "x-agent-token"],
};

/** @type {BridgeProfile} */
export const COPILOT_PROFILE = {
  id: "copilot",
  label: "GitHub Copilot",
  service: "copilot-bridge",
  defaultPort: 7807,
  envPrefix: "COPILOT_BRIDGE",
  commandFlag: "--copilot",
  commandEnv: "COPILOT_CLI",
  defaultCommand: "copilot",
  defaultArgs: ["--acp", "--stdio"],
  argFlag: "--copilot-arg",
  supportsAddDir: false,
  supportsSkipPermissions: false,
  signInHint: "Sign in once by running `copilot`.",
  installHint:
    "Install GitHub Copilot CLI, then run `copilot --acp --stdio` once to verify it starts.",
  acceptedTokenHeaders: ["x-copilot-token", "x-agent-token"],
};

/** @type {BridgeProfile} */
export const GOOSE_PROFILE = {
  id: "goose",
  label: "Goose",
  service: "goose-bridge",
  defaultPort: 7808,
  envPrefix: "GOOSE_BRIDGE",
  commandFlag: "--goose",
  commandEnv: "GOOSE_CLI",
  defaultCommand: "goose",
  defaultArgs: ["acp"],
  argFlag: "--goose-arg",
  supportsAddDir: false,
  supportsSkipPermissions: false,
  signInHint: "Configure Goose once with `goose configure`.",
  installHint:
    "Install Goose, then run `goose acp` once to verify it starts.",
  acceptedTokenHeaders: ["x-goose-token", "x-agent-token"],
};

/** @type {BridgeProfile} */
export const CURSOR_PROFILE = {
  id: "cursor",
  label: "Cursor",
  service: "cursor-bridge",
  defaultPort: 7809,
  envPrefix: "CURSOR_BRIDGE",
  commandFlag: "--cursor",
  commandEnv: "CURSOR_AGENT",
  defaultCommand: "agent",
  fallbackCommands: ["cursor-agent"],
  defaultArgs: ["acp"],
  argFlag: "--cursor-arg",
  supportsAddDir: false,
  supportsSkipPermissions: false,
  signInHint: "Sign in once with `agent login`, or set CURSOR_API_KEY.",
  installHint:
    "Install the Cursor CLI (`agent` or `cursor-agent`), then run `agent acp` once to verify it starts.",
  acceptedTokenHeaders: ["x-cursor-token", "x-agent-token"],
};

/** @type {BridgeProfile} */
export const KIRO_PROFILE = {
  id: "kiro",
  label: "Kiro",
  service: "kiro-bridge",
  defaultPort: 7810,
  envPrefix: "KIRO_BRIDGE",
  commandFlag: "--kiro",
  commandEnv: "KIRO_CLI",
  defaultCommand: "kiro-cli",
  defaultArgs: ["acp"],
  argFlag: "--kiro-arg",
  supportsAddDir: false,
  supportsSkipPermissions: false,
  signInHint: "Sign in once with `kiro-cli login`.",
  installHint:
    "Install Kiro CLI, then run `kiro-cli acp` once to verify it starts.",
  acceptedTokenHeaders: ["x-kiro-token", "x-agent-token"],
};

/** @type {BridgeProfile} */
export const MISTRAL_VIBE_PROFILE = {
  id: "mistral-vibe",
  label: "Mistral Vibe",
  service: "mistral-vibe-bridge",
  defaultPort: 7811,
  envPrefix: "MISTRAL_VIBE_BRIDGE",
  commandFlag: "--vibe",
  commandEnv: "VIBE_ACP",
  defaultCommand: "vibe-acp",
  defaultArgs: [],
  argFlag: "--vibe-arg",
  supportsAddDir: false,
  supportsSkipPermissions: false,
  signInHint: "Set MISTRAL_API_KEY or sign in once by running `vibe`.",
  installHint:
    "Install Mistral Vibe with `uv tool install mistral-vibe`, then run `vibe-acp` once to verify it starts.",
  acceptedTokenHeaders: ["x-vibe-token", "x-agent-token"],
};

/** Subtle styling only when a terminal is attached; piped output stays plain. */
function ink(code, text) {
  if (!process.stdout.isTTY || process.env.NO_COLOR) return text;
  return `\x1b[${code}m${text}\x1b[0m`;
}
const dim = (text) => ink("2", text);
const bold = (text) => ink("1", text);
const green = (text) => ink("32", text);
const yellow = (text) => ink("33", text);

function shortPath(path) {
  const home = homedir();
  return path === home || path.startsWith(`${home}/`)
    ? `~${path.slice(home.length)}`
    : path;
}

function usage(profile) {
  const commandName = basename(profile.defaultCommand);
  const skipLine = profile.supportsSkipPermissions
    ? `\n  --dangerously-skip-permissions\n                         Pass ${profile.label}'s auto-approval flag.`
    : "";
  const addDirLine = profile.supportsAddDir
    ? `\n  --add-dir <path>       Extra workspace root passed to ${commandName}. Repeatable.`
    : "";
  return `${profile.label} ACP bridge ${BRIDGE_VERSION}

Usage:
  node bridge.mjs [options]

Options:
  --host <address>       Bind address (default: 0.0.0.0, LAN)
  --lan                  Shortcut for --host 0.0.0.0
  --remote               Expose through a Cloudflare quick tunnel (HTTPS).
                         Binds to 127.0.0.1 unless --host or --lan is given.
                         Requires cloudflared on PATH.
  --port <number>        Bind port (default: ${profile.defaultPort})
  --token-file <path>    Stable bridge token. Read on restart, created on
                         first use. Default: ${defaultTokenFile()}
                         Also ${profile.envPrefix}_TOKEN_FILE.
  ${profile.commandFlag} <path>
                         ${profile.label} agent binary (default: ${profile.defaultCommand})
  --agent <path>         Alias for ${profile.commandFlag}.
  --cwd <path>           Default session working directory (default: process cwd)
${addDirLine}
  ${profile.argFlag} <value>
                         Extra argument passed to the agent. Repeatable.
${skipLine}
  --pair                 Print a 5-minute one-time pairing QR at startup (default).
  --no-pair              Do not print a pairing QR.
  --help                 Show this help.

Advanced:
  --token <secret>       One-off token override. Not saved. Prefer --token-file.
                         Also ${profile.envPrefix}_TOKEN.

Setup:
  ${profile.signInHint}

Token:
  You only need one token for every harness bridge. Omit --token and
  --token-file to use the shared default above. The first bridge creates
  the file; every restart and every other harness reuses it automatically.
  Add --no-pair to print the token value for manual setup.

Examples:
  node bridge.mjs --pair
  node bridge.mjs --remote
  node bridge.mjs --host 127.0.0.1
  node bridge.mjs --host 0.0.0.0 --port ${profile.defaultPort} --token-file ~/.config/mobile-agent/bridge-token
  node bridge.mjs ${profile.commandFlag} /usr/local/bin/${commandName} --cwd ~/code/project
`;
}

function parseArgs(profile, argv) {
  const env = (name) => process.env[`${profile.envPrefix}_${name}`];
  const options = {
    host: env("HOST") || "0.0.0.0",
    port: Number(env("PORT") || profile.defaultPort),
    token: env("TOKEN") || "",
    tokenFile: env("TOKEN_FILE") || "",
    agent:
      process.env[profile.commandEnv] || env("AGENT") || resolveDefaultCommand(profile),
    cwd: env("CWD") || process.cwd(),
    addDirs: [],
    agentArgs: [],
    skipPermissions: false,
    pair: true,
    remote: false,
    hostExplicit: Boolean(env("HOST")),
    quiet: false,
    tokenSource: null,
    tokenCreated: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = () => {
      const value = argv[index + 1];
      if (value === undefined) throw new Error(`${arg} requires a value.`);
      index += 1;
      return value;
    };

    switch (arg) {
      case "--host":
        options.host = next();
        options.hostExplicit = true;
        break;
      case "--lan":
        options.host = "0.0.0.0";
        options.hostExplicit = true;
        break;
      case "--remote":
        options.remote = true;
        break;
      case "--port":
        options.port = Number(next());
        break;
      case "--token":
        options.token = next();
        break;
      case "--token-file":
        options.tokenFile = next();
        break;
      case "--agent":
        options.agent = next();
        break;
      case "--cwd":
        options.cwd = next();
        break;
      case "--add-dir":
        if (!profile.supportsAddDir)
          throw new Error(`${profile.label} does not accept --add-dir.`);
        options.addDirs.push(next());
        break;
      case "--dangerously-skip-permissions":
        if (!profile.supportsSkipPermissions)
          throw new Error(
            `${profile.label} does not accept --dangerously-skip-permissions.`,
          );
        options.skipPermissions = true;
        break;
      case "--pair":
        options.pair = true;
        break;
      case "--no-pair":
        options.pair = false;
        break;
      case "--quiet":
        options.quiet = true;
        break;
      case "--help":
      case "-h":
        process.stdout.write(usage(profile));
        process.exit(0);
        break;
      default:
        if (arg === profile.commandFlag) {
          options.agent = next();
          break;
        }
        if (arg === profile.argFlag) {
          options.agentArgs.push(next());
          break;
        }
        throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (!Number.isInteger(options.port) || options.port < 1 || options.port > 65535) {
    throw new Error("--port must be an integer between 1 and 65535.");
  }

  if (options.remote && !options.hostExplicit) options.host = "127.0.0.1";

  const resolvedToken = resolveBridgeToken({
    ...options,
    requireToken: options.remote,
  });
  options.token = resolvedToken.token;
  options.tokenSource = resolvedToken.source;
  options.tokenCreated = resolvedToken.created;

  if (
    (options.remote || !LOOPBACK_HOSTS.has(options.host)) &&
    !options.token.trim()
  ) {
    throw new Error(
      `Refusing to listen without a token (use --token, --token-file, or ${profile.envPrefix}_TOKEN).`,
    );
  }

  options.cwd = resolve(options.cwd.replace(/^~(?=$|\/|\\)/, homedir()));
  options.addDirs = options.addDirs.map((value) =>
    resolve(value.replace(/^~(?=$|\/|\\)/, homedir())),
  );
  return options;
}

/**
 * Locate an executable without running it. Returns the path, or null when the
 * command is missing or not executable.
 */
function findExecutable(command) {
  if (!command) return null;
  const extensions =
    process.platform === "win32"
      ? (process.env.PATHEXT || ".EXE;.CMD;.BAT;.COM").split(";")
      : [""];
  const candidates =
    command.includes("/") || command.includes("\\")
      ? [command]
      : (process.env.PATH || "")
          .split(delimiter)
          .filter(Boolean)
          .flatMap((directory) =>
            extensions.map((extension) => join(directory, command + extension)),
          );
  for (const candidate of candidates) {
    try {
      accessSync(candidate, fsConstants.X_OK);
      return candidate;
    } catch {
      // Keep looking.
    }
  }
  return null;
}

/**
 * Prefer the first installed executable. Some harnesses ship under different
 * names depending on the install method (Cursor uses `agent` or
 * `cursor-agent`), so the bridge should not require the user to know which one
 * landed on PATH.
 */
function resolveDefaultCommand(profile) {
  const candidates = [
    profile.defaultCommand,
    ...(profile.fallbackCommands ?? []),
  ];
  for (const candidate of candidates) {
    if (findExecutable(candidate)) return candidate;
  }
  return profile.defaultCommand;
}

function readAgentVersion(binary) {
  try {
    const result = spawnSync(binary, ["--version"], {
      encoding: "utf8",
      timeout: 2500,
    });
    if (result.status !== 0) return null;
    return (result.stdout || result.stderr || "").trim().split(/\s+/).at(-1) || null;
  } catch {
    return null;
  }
}

function isAuthorized(request, url, token, profile) {
  if (!token) return true;
  const header = request.headers.authorization;
  if (header === `Bearer ${token}`) return true;
  if (request.headers["x-acp-token"] === token) return true;
  for (const name of profile.acceptedTokenHeaders) {
    if (request.headers[name] === token) return true;
  }
  // EventSource cannot set headers. Our app uses fetch, but allowing a query
  // token keeps other SSE clients usable over the same bridge.
  return url.searchParams.get("token") === token;
}

function ipv4Parts(address) {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(address);
  if (!match) return null;
  const parts = match.slice(1).map(Number);
  return parts.every((part) => part >= 0 && part <= 255) ? parts : null;
}

function isLocalNetworkAddress(address) {
  const parts = ipv4Parts(address);
  if (!parts) return false;
  const [first, second] = parts;
  return (
    first === 10 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168) ||
    (first === 100 && second >= 64 && second <= 127)
  );
}

/** Pick an address a phone on the same LAN or tailnet can actually reach. */
function lanAddress() {
  const candidates = [];
  for (const [name, addresses] of Object.entries(networkInterfaces())) {
    for (const item of addresses || []) {
      const family = String(item.family);
      if (family !== "IPv4" && family !== "4") continue;
      if (item.internal || !item.address) continue;
      candidates.push({ name, address: item.address });
    }
  }
  const preferred = candidates.filter((item) =>
    isLocalNetworkAddress(item.address),
  );
  const pool = preferred.length > 0 ? preferred : candidates;
  pool.sort((left, right) => {
    const rank = (item) => {
      if (/^(wlan|ap|swlan|eth|en\d|enp|eno)/i.test(item.name)) return 0;
      if (/^(tun|ppp|wg|utun|tailscale)/i.test(item.name)) return 2;
      if (/^(docker|veth|br-|virbr|vmnet)/i.test(item.name)) return 3;
      return 1;
    };
    return rank(left) - rank(right);
  });
  return pool[0]?.address || "127.0.0.1";
}

function pairingBridgeUrl(host, port) {
  const address =
    host === "0.0.0.0" || host === "::" ? lanAddress() : host.replace(/^\[|\]$/g, "");
  const formatted = address.includes(":") ? `[${address}]` : address;
  return `http://${formatted}:${port}`;
}

function localBridgeUrl(host, port) {
  if (host === "::1") return `http://[::1]:${port}`;
  if (host === "localhost") return `http://localhost:${port}`;
  if (host === "0.0.0.0" || host === "::")
    return `http://127.0.0.1:${port}`;
  const formatted = host.includes(":") ? `[${host.replace(/^\[|\]$/g, "")}]` : host;
  return `http://${formatted}:${port}`;
}

const CLOUDFLARED_URL = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i;

function cloudflaredBinary() {
  return process.env.CLOUDFLARED || "cloudflared";
}

/**
 * Open a Cloudflare quick tunnel to a local bridge. The tunnel URL is public,
 * but every bridge route except single-use pairing redemption still requires
 * the shared token, so an unexpected visitor cannot read sessions.
 */
function startTunnel(port, host = "127.0.0.1") {
  const command = cloudflaredBinary();
  if (!findExecutable(command)) {
    return Promise.reject(
      new Error(
        "cloudflared is not installed. Download it from https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/ and run again.",
      ),
    );
  }
  const target = localBridgeUrl(host, port);
  const child = spawn(command, ["tunnel", "--url", target, "--no-autoupdate"], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  return new Promise((resolvePromise, rejectPromise) => {
    let done = false;
    let output = "";
    const finish = (error, url) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (error) {
        try {
          child.kill("SIGTERM");
        } catch {
          // Already gone.
        }
        rejectPromise(error);
        return;
      }
      resolvePromise({
        url,
        process: child,
        stop() {
          try {
            child.kill("SIGTERM");
          } catch {
            // Already gone.
          }
        },
      });
    };
    const timer = setTimeout(
      () => finish(new Error("Timed out waiting for the Cloudflare tunnel.")),
      45_000,
    );
    timer.unref?.();
    const collect = (chunk) => {
      output = `${output}${chunk.toString()}`.slice(-16_384);
      const match = CLOUDFLARED_URL.exec(output);
      if (match) finish(null, match[0]);
    };
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    child.on("error", (error) => finish(error));
    child.on("exit", (code, signal) =>
      finish(
        new Error(
          `cloudflared exited (${signal ? `signal ${signal}` : `code ${code}`}) before the tunnel was ready.`,
        ),
      ),
    );
  });
}

function pairingPayload(entries, opencode = null) {
  const now = Date.now();
  // Keep the QR compact: the app reads only `expiresAt`, `name`, `bridges`,
  // and `opencode`. `issuedAt` would add modules without being used, and the
  // terminal QR grows quickly with every byte.
  return {
    v: 1,
    type: PAIRING_TYPE,
    name: hostname(),
    expiresAt: Math.min(
      now + PAIRING_TTL_MS,
      ...entries.map((entry) => entry.expiresAt),
      ...(opencode ? [opencode.expiresAt ?? now + PAIRING_TTL_MS] : []),
    ),
    bridges: entries.map(({ id, url, code }) => ({ id, url, code })),
    ...(opencode
      ? { opencode: { url: opencode.url, code: opencode.code } }
      : {}),
  };
}

/**
 * A paste-able equivalent of the QR. The bridge stores the full payload behind
 * a short, single-use code so the link stays clean (and the codes never appear
 * in a URL, browser history, proxy, or access log).
 */
function pairingLinkUrl(baseUrl, code) {
  return `${baseUrl.replace(/\/$/, "")}/connect/${code}`;
}

const OPENCODE_LINK =
  /(https?:\/\/[^\s]+?)\/auth\/connect\/([A-Za-z0-9_-]+)/g;
const OPENCODE_PAIRING_TTL_MS = 5 * 60 * 1000;

/**
 * OpenCode already owns the one-time-code flow its app redeems. Reuse
 * `opencode pair` instead of re-implementing the server password and
 * `POST /api/pair`, so OpenCode's own service, port, and pairing code stay
 * authoritative. The command exits after printing the links.
 */
function pairOpenCode(tunnels, options) {
  const command = process.env.OPENCODE_BIN || "opencode";
  if (!findExecutable(command)) {
    return Promise.resolve(null);
  }
  return new Promise((resolvePromise) => {
    let output = "";
    let settled = false;
    const child = spawn(command, ["pair"], {
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" },
    });
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) {
        resolvePromise({ error });
        return;
      }
      OPENCODE_LINK.lastIndex = 0;
      const links = [];
      let match;
      while ((match = OPENCODE_LINK.exec(output))) {
        try {
          const parsed = new URL(match[1]);
          links.push({ url: match[1], code: match[2], port: parsed.port });
        } catch {
          // Ignore a malformed line; another link may still be usable.
        }
      }
      const seen = new Set();
      const unique = links.filter(({ url, code }) => {
        const key = `${url}|${code}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      if (unique.length === 0) {
        resolvePromise({
          error: new Error(
            "`opencode pair` did not print a pairing link. Start OpenCode with `opencode service start` and try again.",
          ),
        });
        return;
      }

      const code = unique[0].code;
      const port = unique.find((link) => link.port)?.port;
      const lan = lanAddress();
      const preferred =
        unique.find((link) => new URL(link.url).hostname === lan) ||
        unique.find((link) => {
          const host = new URL(link.url).hostname;
          return (
            !LOOPBACK_HOSTS.has(host) &&
            !host.startsWith("127.") &&
            !host.startsWith("[::")
          );
        }) ||
        unique[0];

      const finishWith = (url) =>
        resolvePromise({
          id: "opencode",
          url,
          code,
          expiresAt: Date.now() + OPENCODE_PAIRING_TTL_MS,
        });

      if (options.remote && port) {
        startTunnel(Number(port), "127.0.0.1")
          .then((tunnel) => {
            tunnels.push(tunnel);
            tunnel.process.on("exit", (exitCode, signal) => {
              if (options.isShuttingDown()) return;
              console.error(
                `  ${yellow("!")} OpenCode tunnel stopped (${signal ? `signal ${signal}` : `code ${exitCode}`}).`,
              );
            });
            finishWith(tunnel.url);
          })
          .catch((tunnelError) => {
            resolvePromise({ error: tunnelError });
          });
        return;
      }

      finishWith(preferred.url);
    };
    const timer = setTimeout(() => {
      try {
        child.kill("SIGTERM");
      } catch {
        // Already gone.
      }
      finish(new Error("Timed out waiting for `opencode pair`."));
    }, 60_000);
    timer.unref?.();
    child.stdout.on("data", (chunk) => {
      output += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      output += chunk.toString();
    });
    child.on("error", (error) => finish(error));
    child.on("exit", (exitCode) => {
      if (settled) return;
      if (exitCode === 0) finish(null);
      else
        finish(
          new Error(
            `\`opencode pair\` exited with code ${exitCode}. Start OpenCode with \`opencode service start\` and try again.`,
          ),
        );
    });
  });
}

function issuePairingCode(store) {
  const now = Date.now();
  for (const [code, expiresAt] of store) {
    if (expiresAt <= now) store.delete(code);
  }
  // Single-use, five-minute, and rate-limited: 96 bits is plenty and keeps
  // the QR payload short (16 base64url characters instead of 24).
  const code = randomBytes(12).toString("base64url");
  const expiresAt = now + PAIRING_TTL_MS;
  store.set(code, expiresAt);
  return { code, expiresAt };
}

function redeemPairingCode(store, code) {
  if (typeof code !== "string" || !code) return null;
  const expiresAt = store.get(code);
  if (!expiresAt) return null;
  store.delete(code);
  return Date.now() <= expiresAt ? expiresAt : null;
}

function issuePairingLink(store, payload) {
  const now = Date.now();
  for (const [code, entry] of store) {
    if (entry.expiresAt <= now) store.delete(code);
  }
  const code = randomBytes(12).toString("base64url");
  const expiresAt = now + PAIRING_TTL_MS;
  store.set(code, { expiresAt, payload });
  return { code, expiresAt };
}

function redeemPairingLink(store, code) {
  if (typeof code !== "string" || !code) return null;
  const entry = store.get(code);
  if (!entry) return null;
  store.delete(code);
  return Date.now() <= entry.expiresAt ? entry : null;
}

function isPairingPayload(value) {
  return (
    value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    value.v === 1 &&
    value.type === PAIRING_TYPE &&
    Array.isArray(value.bridges) &&
    value.bridges.length > 0
  );
}

// ── Terminal pairing QR ─────────────────────────────────────────────────────
// Byte-mode QR encoder (ISO/IEC 18004, error-correction level L), adapted from
// Project Nayuki's MIT-licensed generator by way of OpenCode's util/qr. It is
// inline so pairing always works without asking anyone to install a QR package.

const QR_ECC_PER_BLOCK = [
  7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28,
  28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
  30, 30,
];
const QR_BLOCKS = [
  1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12,
  12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25,
];
const QR_MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

function qrEncode(text) {
  const bytes = new TextEncoder().encode(text);
  const version = Array.from({ length: 40 }, (_, index) => index + 1).find(
    (candidate) =>
      4 + (candidate < 10 ? 8 : 16) + bytes.length * 8 <=
      qrDataCapacity(candidate) * 8,
  );
  if (!version)
    throw new RangeError(`Text is too long for a QR code: ${bytes.length} bytes`);

  const size = version * 4 + 17;
  const modules = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => false),
  );
  const reserved = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => false),
  );
  qrDrawFunctionPatterns(version, size, (x, y, dark) => {
    modules[y][x] = dark;
    reserved[y][x] = true;
  });
  qrDrawCodewords(
    modules,
    reserved,
    qrAddErrorCorrection(qrDataCodewords(bytes, version), version),
  );

  const candidates = QR_MASKS.map((mask, index) => {
    const masked = modules.map((row, y) =>
      row.map((dark, x) => dark !== (!reserved[y][x] && mask(x, y))),
    );
    qrDrawFormat(index, size, (x, y, dark) => {
      masked[y][x] = dark;
    });
    return masked;
  });
  const scores = candidates.map(qrPenalty);
  return candidates[scores.indexOf(Math.min(...scores))];
}

function qrDataCodewords(bytes, version) {
  const capacity = qrDataCapacity(version);
  const bits = [];
  const append = (value, length) => {
    for (let index = length - 1; index >= 0; index -= 1)
      bits.push((value >>> index) & 1);
  };
  append(0b0100, 4);
  append(bytes.length, version < 10 ? 8 : 16);
  for (const byte of bytes) append(byte, 8);
  append(0, Math.min(4, capacity * 8 - bits.length));
  append(0, (8 - (bits.length % 8)) % 8);
  const data = Array.from({ length: bits.length / 8 }, (_, index) =>
    bits.slice(index * 8, index * 8 + 8).reduce((byte, bit) => (byte << 1) | bit, 0),
  );
  return [
    ...data,
    ...Array.from({ length: capacity - data.length }, (_, index) =>
      index % 2 === 0 ? 0xec : 0x11,
    ),
  ];
}

function qrAddErrorCorrection(data, version) {
  const blocks = QR_BLOCKS[version - 1];
  const ecc = QR_ECC_PER_BLOCK[version - 1];
  const raw = Math.floor(qrRawModules(version) / 8);
  const short = blocks - (raw % blocks);
  const shortLength = Math.floor(raw / blocks) - ecc;
  const divisor = qrReedSolomonDivisor(ecc);
  const split = Array.from({ length: blocks }, (_, index) => {
    const start = index * shortLength + Math.max(0, index - short);
    return data.slice(start, start + shortLength + (index < short ? 0 : 1));
  });
  const interleave = (rows, length) =>
    Array.from({ length }, (_, index) =>
      rows.flatMap((row) => (index < row.length ? [row[index]] : [])),
    ).flat();
  return [
    ...interleave(split, shortLength + 1),
    ...interleave(
      split.map((block) => qrReedSolomonRemainder(block, divisor)),
      ecc,
    ),
  ];
}

function qrDrawFunctionPatterns(version, size, set) {
  for (let index = 0; index < size; index += 1) {
    set(6, index, index % 2 === 0);
    set(index, 6, index % 2 === 0);
  }
  for (const [cx, cy] of [
    [3, 3],
    [size - 4, 3],
    [3, size - 4],
  ]) {
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        const x = cx + dx;
        const y = cy + dy;
        const distance = Math.max(Math.abs(dx), Math.abs(dy));
        if (x >= 0 && x < size && y >= 0 && y < size)
          set(x, y, distance !== 2 && distance !== 4);
      }
    }
  }

  const positions = qrAlignmentPositions(version, size);
  const last = positions.length - 1;
  positions.forEach((cx, i) =>
    positions.forEach((cy, j) => {
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0))
        return;
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1)
          set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }),
  );

  qrDrawFormat(0, size, set);
  if (version < 7) return;
  const bits = qrBch(version, 12, 0x1f25);
  for (let index = 0; index < 18; index += 1) {
    const a = size - 11 + (index % 3);
    const b = Math.floor(index / 3);
    const dark = ((bits >>> index) & 1) === 1;
    set(a, b, dark);
    set(b, a, dark);
  }
}

function qrAlignmentPositions(version, size) {
  if (version === 1) return [];
  const count = Math.floor(version / 7) + 2;
  const step =
    version === 32
      ? 26
      : Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2;
  return [
    6,
    ...Array.from(
      { length: count - 1 },
      (_, index) => size - 7 - (count - 2 - index) * step,
    ),
  ];
}

function qrDrawFormat(mask, size, set) {
  const bits = qrBch((1 << 3) | mask, 10, 0x537) ^ 0x5412;
  const bit = (index) => ((bits >>> index) & 1) === 1;
  for (let index = 0; index <= 5; index += 1) set(8, index, bit(index));
  set(8, 7, bit(6));
  set(8, 8, bit(7));
  set(7, 8, bit(8));
  for (let index = 9; index < 15; index += 1) set(14 - index, 8, bit(index));
  for (let index = 0; index < 8; index += 1) set(size - 1 - index, 8, bit(index));
  for (let index = 8; index < 15; index += 1)
    set(8, size - 15 + index, bit(index));
  set(8, size - 8, true);
}

function qrBch(data, degree, generator) {
  let remainder = data;
  for (let index = 0; index < degree; index += 1)
    remainder = (remainder << 1) ^ ((remainder >>> (degree - 1)) * generator);
  return (data << degree) | remainder;
}

function qrDrawCodewords(modules, reserved, codewords) {
  const size = modules.length;
  let index = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vertical = 0; vertical < size; vertical += 1) {
      for (let column = 0; column < 2; column += 1) {
        const x = right - column;
        const y = ((right + 1) & 2) === 0 ? size - 1 - vertical : vertical;
        if (reserved[y][x] || index >= codewords.length * 8) continue;
        modules[y][x] =
          ((codewords[index >>> 3] >>> (7 - (index & 7))) & 1) === 1;
        index += 1;
      }
    }
  }
}

function qrPenalty(modules) {
  const size = modules.length;
  const columns = modules.map((_, x) => modules.map((row) => row[x]));
  const lines = [...modules, ...columns].reduce(
    (sum, line) => sum + qrLinePenalty(line),
    0,
  );
  const boxes = modules
    .slice(1)
    .flatMap((row, y) =>
      row
        .slice(1)
        .filter(
          (dark, x) =>
            dark === row[x] &&
            dark === modules[y][x] &&
            dark === modules[y][x + 1],
        ),
    ).length;
  const dark = modules.flat().filter(Boolean).length;
  const total = size * size;
  return (
    lines + boxes * 3 + (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10
  );
}

function qrLinePenalty(line) {
  const size = line.length;
  const history = [0, 0, 0, 0, 0, 0, 0];
  const push = (length) => {
    history.pop();
    history.unshift(history[0] === 0 ? length + size : length);
  };
  const finders = () => {
    const n = history[1];
    const core =
      n > 0 &&
      history[2] === n &&
      history[3] === n * 3 &&
      history[4] === n &&
      history[5] === n;
    return (
      (core && history[0] >= n * 4 && history[6] >= n ? 1 : 0) +
      (core && history[6] >= n * 4 && history[0] >= n ? 1 : 0)
    );
  };
  let result = 0;
  let color = false;
  let run = 0;
  for (const dark of line) {
    if (dark === color) {
      run += 1;
      if (run === 5) result += 3;
      if (run > 5) result += 1;
      continue;
    }
    push(run);
    if (!color) result += finders() * 40;
    color = dark;
    run = 1;
  }
  if (color) {
    push(run);
    run = 0;
  }
  push(run + size);
  return result + finders() * 40;
}

function qrReedSolomonDivisor(degree) {
  const result = Array.from({ length: degree }, () => 0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i += 1) {
    for (let j = 0; j < degree; j += 1) {
      result[j] = qrMultiply(result[j], root);
      if (j + 1 < degree) result[j] ^= result[j + 1];
    }
    root = qrMultiply(root, 2);
  }
  return result;
}

function qrReedSolomonRemainder(data, divisor) {
  return data.reduce(
    (remainder, byte) => {
      const factor = byte ^ remainder[0];
      return [...remainder.slice(1), 0].map((value, index) =>
        value ^ qrMultiply(divisor[index], factor),
      );
    },
    divisor.map(() => 0),
  );
}

function qrMultiply(x, y) {
  let z = 0;
  for (let index = 7; index >= 0; index -= 1) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> index) & 1) * x;
  }
  return z;
}

function qrRawModules(version) {
  const base = (16 * version + 128) * version + 64;
  if (version < 2) return base;
  const count = Math.floor(version / 7) + 2;
  return (
    base -
    ((25 * count - 10) * count - 55) -
    (version >= 7 ? 36 : 0)
  );
}

function qrDataCapacity(version) {
  return (
    Math.floor(qrRawModules(version) / 8) -
    QR_ECC_PER_BLOCK[version - 1] * QR_BLOCKS[version - 1]
  );
}

function qrAddBorder(modules, border) {
  const width = modules.length + border * 2;
  const blank = () => Array.from({ length: width }, () => false);
  const edge = Array.from({ length: border }, blank);
  const padding = Array.from({ length: border }, () => false);
  return [
    ...edge,
    ...modules.map((row) => [...padding, ...row, ...padding]),
    ...Array.from({ length: border }, blank),
  ];
}

/**
 * Render text as a terminal QR code. Light modules become half blocks and dark
 * modules stay on the terminal background, so a dark terminal scans cleanly.
 */
function qrRenderUnicode(text, border = 2) {
  const modules = qrAddBorder(qrEncode(text), border);
  return Array.from({ length: Math.ceil(modules.length / 2) }, (_, line) =>
    modules[line * 2]
      .map((top, x) => {
        const bottom = modules[line * 2 + 1]?.[x] ?? true;
        if (top) return bottom ? " " : "\u2584";
        return bottom ? "\u2580" : "\u2588";
      })
      .join(""),
  ).join("\n");
}

function printPairingQr(payload, indent = "  ") {
  const text = JSON.stringify(payload);
  let art;
  try {
    art = qrRenderUnicode(text, 2);
  } catch {
    console.log(`${indent}Pairing payload: ${text}`);
    return;
  }
  const width = art.split("\n")[0].length + indent.length;
  if (process.stdout.columns && width > process.stdout.columns) {
    console.log(
      `${indent}The QR is wider than this terminal (${width} columns). Widen the window or use --no-pair.`,
    );
  }
  for (const line of art.split("\n")) console.log(`${indent}${line}`);
}

/** Start a bridge for one ACP harness. Never returns unless the process exits. */
export function runBridge(profile, argv = process.argv.slice(2)) {
  const options = parseArgs(profile, argv);
  if (!findExecutable(options.agent)) {
    console.error(`[bridge] Could not start ${options.agent}: command not found.`);
    console.error(`[bridge] ${profile.installHint}`);
    process.exit(1);
  }
  if (options.remote && !findExecutable(cloudflaredBinary())) {
    console.error(
      "  cloudflared is not installed. Download it from https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/ and run again.",
    );
    process.exit(1);
  }
  const agentVersion = readAgentVersion(options.agent);
  const startedAt = Date.now();
  const clients = new Set();
  const pairingCodes = new Map();
  const pairingLinks = new Map();
  const pairAttempts = new Map();
  let shuttingDown = false;
  let tunnel = null;

  /**
   * A public tunnel exposes /pair/redeem to the internet. Codes are 144-bit
   * random values, but rate-limit guesses anyway so the endpoint cannot be
   * used as a free oracle or to burn CPU.
   */
  function allowPairAttempt(request) {
    const forwarded =
      request.headers["cf-connecting-ip"] || request.headers["x-forwarded-for"];
    const address = String(
      (Array.isArray(forwarded) ? forwarded[0] : forwarded) ||
        request.socket.remoteAddress ||
        "unknown",
    )
      .split(",")[0]
      .trim();
    const now = Date.now();
    const entry = pairAttempts.get(address);
    if (!entry || entry.resetAt <= now) {
      if (pairAttempts.size > 1024) {
        for (const [key, value] of pairAttempts)
          if (value.resetAt <= now) pairAttempts.delete(key);
      }
      pairAttempts.set(address, { count: 1, resetAt: now + 60_000 });
      return true;
    }
    entry.count += 1;
    return entry.count <= 20;
  }

  const agentArgs = [...profile.defaultArgs];
  if (options.skipPermissions) agentArgs.push("--dangerously-skip-permissions");
  for (const directory of options.addDirs) agentArgs.push("--add-dir", directory);
  agentArgs.push(...options.agentArgs);

  const child = spawn(options.agent, agentArgs, {
    cwd: options.cwd,
    stdio: ["pipe", "pipe", "pipe"],
    env: process.env,
  });

  child.on("error", (error) => {
    console.error(`[bridge] Could not start ${options.agent}: ${error.message}`);
    broadcast("bridge", {
      type: "error",
      message: `Could not start ${options.agent}: ${error.message}`,
    });
    shutdown(1);
  });

  function sendEvent(response, event, data) {
    try {
      response.write(`event: ${event}\n`);
      for (const line of String(data).split("\n")) response.write(`data: ${line}\n`);
      response.write("\n");
    } catch {
      // The client disconnected. Cleanup happens on the close handler.
    }
  }

  function broadcast(event, data) {
    for (const response of clients) sendEvent(response, event, data);
  }

  function log(stream, line) {
    if (!line.trim()) return;
    const name = basename(options.agent);
    console.error(`  ${dim(`${name}:${stream}`)} ${line}`);
    broadcast("log", JSON.stringify({ stream, line }));
  }

  function writeToAgent(message) {
    if (child.stdin.destroyed || !child.stdin.writable) {
      throw new Error(`${profile.label} process is not writable.`);
    }
    child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  const stdout = createInterface({ input: child.stdout, crlfDelay: Infinity });
  stdout.on("line", (line) => {
    if (!line.trim()) return;
    // Forward the exact JSON-RPC envelope. The app owns request correlation.
    broadcast("message", line);
  });

  const stderr = createInterface({ input: child.stderr, crlfDelay: Infinity });
  stderr.on("line", (line) => log("stderr", line));

  child.on("exit", (code, signal) => {
    if (shuttingDown) return;
    const detail = signal ? `signal ${signal}` : `code ${code}`;
    console.error(`[bridge] ${profile.label} exited (${detail}).`);
    broadcast("bridge", {
      type: "exit",
      code,
      signal,
      message: `${profile.label} ACP process exited (${detail}).`,
    });
    for (const response of clients) {
      try {
        response.end();
      } catch {
        // Ignore a socket that is already gone.
      }
    }
    clients.clear();
    setTimeout(() => process.exit(code ?? 1), 50).unref();
  });

  // Prompts can inline up to 20 MiB of attachments, which grows by roughly 4/3
  // after base64 encoding. Leave room for JSON framing and the prompt itself.
  function readJsonBody(request, limit = 40 * 1024 * 1024) {
    return new Promise((resolveBody, reject) => {
      let size = 0;
      const chunks = [];
      request.on("data", (chunk) => {
        size += chunk.length;
        if (size > limit) {
          reject(new Error("Request body is too large."));
          request.destroy();
          return;
        }
        chunks.push(chunk);
      });
      request.on("end", () => {
        try {
          resolveBody(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        } catch {
          reject(new Error("Request body must be valid JSON."));
        }
      });
      request.on("error", reject);
    });
  }

  function sanitizeUploadName(value) {
    const name = basename(String(value || "attachment"))
      .replace(/[\u0000-\u001f\u007f]/g, "")
      .replace(/[^A-Za-z0-9._ -]+/g, "-")
      .slice(0, 160)
      .trim();
    return name && name !== "." && name !== ".." ? name : "attachment";
  }

  function uploadDirectory(value) {
    const requested = String(value || "").trim();
    return resolve(requested || options.cwd);
  }

  /**
   * Stream a raw request body into a session-scoped upload folder. Large files
   * never enter the bridge's JS heap, so phone attachments can be much larger
   * than the ACP prompt body limit.
   */
  async function writeUpload(request, path) {
    let size = 0;
    await pipeline(
      request,
      new Transform({
        transform(chunk, _encoding, callback) {
          size += chunk.length;
          if (size > MAX_UPLOAD_BYTES) {
            callback(new Error("Upload is too large."));
            return;
          }
          callback(null, chunk);
        },
      }),
      createWriteStream(path),
    );
    return size;
  }

  function commonHeaders() {
    return {
      // Without a token the bridge only listens on loopback. Do not advertise
      // CORS to arbitrary web pages in that mode; a token is what makes a
      // cross-origin client safe. Native apps are unaffected by CORS.
      ...(options.token ? { "Access-Control-Allow-Origin": "*" } : {}),
      "Access-Control-Allow-Headers":
        "Authorization, Content-Type, X-Acp-Token, X-Claude-Token, X-Agent-Token, X-Antigravity-Token",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Cache-Control": "no-store",
    };
  }

  const server = createServer(async (request, response) => {
    const url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);

    if (request.method === "OPTIONS") {
      response.writeHead(204, commonHeaders());
      response.end();
      return;
    }

    // The pairing code in the QR is the credential for this route. It is
    // single-use and expires quickly; the long-lived bridge token never appears
    // in the QR.
    if (request.method === "POST" && url.pathname === "/pair/redeem") {
      if (!allowPairAttempt(request)) {
        response.writeHead(429, {
          ...commonHeaders(),
          "Content-Type": "application/json",
          "Retry-After": "60",
        });
        response.end(
          JSON.stringify({ error: "Too many pairing attempts. Try again later." }),
        );
        return;
      }
      let body;
      try {
        body = await readJsonBody(request, 4096);
      } catch (error) {
        response.writeHead(400, {
          ...commonHeaders(),
          "Content-Type": "application/json",
        });
        response.end(JSON.stringify({ error: error.message }));
        return;
      }
      const expiresAt = redeemPairingCode(pairingCodes, body?.code);
      if (!expiresAt) {
        response.writeHead(401, {
          ...commonHeaders(),
          "Content-Type": "application/json",
        });
        response.end(
          JSON.stringify({ error: "Invalid or expired pairing code." }),
        );
        return;
      }
      if (!options.token) {
        response.writeHead(409, {
          ...commonHeaders(),
          "Content-Type": "application/json",
        });
        response.end(
          JSON.stringify({
            error: "This bridge has no token. Start it on LAN or set a token file.",
          }),
        );
        return;
      }
      response.writeHead(200, {
        ...commonHeaders(),
        "Content-Type": "application/json",
      });
      response.end(
        JSON.stringify({
          token: options.token,
          service: profile.service,
          expiresAt,
        }),
      );
      return;
    }

    // Serve the short pairing link at /connect/<code>. Keep the older
    // /pair/manifest/<code> path working so an app build from before the
    // rename can still redeem a link printed by this bridge.
    const pairingLinkPrefix = url.pathname.startsWith("/connect/")
      ? "/connect/"
      : url.pathname.startsWith("/pair/manifest/")
        ? "/pair/manifest/"
        : "";
    if (request.method === "GET" && pairingLinkPrefix) {
      if (!allowPairAttempt(request)) {
        response.writeHead(429, {
          ...commonHeaders(),
          "Content-Type": "application/json",
          "Retry-After": "60",
        });
        response.end(
          JSON.stringify({ error: "Too many pairing attempts. Try again later." }),
        );
        return;
      }
      const code = decodeURIComponent(
        url.pathname.slice(pairingLinkPrefix.length),
      );
      const link = redeemPairingLink(pairingLinks, code);
      if (!link) {
        response.writeHead(401, {
          ...commonHeaders(),
          "Content-Type": "application/json",
        });
        response.end(
          JSON.stringify({ error: "Invalid or expired pairing link." }),
        );
        return;
      }
      response.writeHead(200, {
        ...commonHeaders(),
        "Content-Type": "application/json",
      });
      response.end(JSON.stringify(link.payload));
      return;
    }

    if (!isAuthorized(request, url, options.token, profile)) {
      response.writeHead(401, {
        ...commonHeaders(),
        "Content-Type": "application/json",
      });
      response.end(JSON.stringify({ error: "Unauthorized" }));
      return;
    }

    if (request.method === "POST" && url.pathname === "/pair/publish") {
      if (!options.token) {
        response.writeHead(409, {
          ...commonHeaders(),
          "Content-Type": "application/json",
        });
        response.end(
          JSON.stringify({
            error: "Pairing needs a token. Start the bridge on LAN first.",
          }),
        );
        return;
      }
      let body;
      try {
        body = await readJsonBody(request, 128 * 1024);
      } catch (error) {
        response.writeHead(400, {
          ...commonHeaders(),
          "Content-Type": "application/json",
        });
        response.end(JSON.stringify({ error: error.message }));
        return;
      }
      if (!isPairingPayload(body)) {
        response.writeHead(400, {
          ...commonHeaders(),
          "Content-Type": "application/json",
        });
        response.end(
          JSON.stringify({ error: "Invalid pairing payload." }),
        );
        return;
      }
      const issued = issuePairingLink(pairingLinks, body);
      response.writeHead(200, {
        ...commonHeaders(),
        "Content-Type": "application/json",
      });
      response.end(JSON.stringify(issued));
      return;
    }

    if (request.method === "POST" && url.pathname === "/pair/request") {
      if (!options.token) {
        response.writeHead(409, {
          ...commonHeaders(),
          "Content-Type": "application/json",
        });
        response.end(
          JSON.stringify({
            error: "Pairing needs a token. Start the bridge on LAN first.",
          }),
        );
        return;
      }
      const issued = issuePairingCode(pairingCodes);
      response.writeHead(200, {
        ...commonHeaders(),
        "Content-Type": "application/json",
      });
      response.end(JSON.stringify(issued));
      return;
    }

    if (request.method === "GET" && url.pathname === "/health") {
      response.writeHead(200, {
        ...commonHeaders(),
        "Content-Type": "application/json",
      });
      response.end(
        JSON.stringify({
          ok: !child.killed && child.exitCode === null,
          service: profile.service,
          version: BRIDGE_VERSION,
          pid: process.pid,
          agent: options.agent,
          agentVersion,
          cwd: options.cwd,
          home: homedir(),
          uptimeMs: Date.now() - startedAt,
          sessions: "multiple",
        }),
      );
      return;
    }

    if (request.method === "GET" && url.pathname === "/events") {
      response.writeHead(200, {
        ...commonHeaders(),
        "Content-Type": "text/event-stream; charset=utf-8",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      });
      response.write("retry: 1000\n\n");
      sendEvent(
        response,
        "ready",
        JSON.stringify({
          service: profile.service,
          version: BRIDGE_VERSION,
          agent: options.agent,
          agentVersion,
          cwd: options.cwd,
          home: homedir(),
        }),
      );
      clients.add(response);
      const heartbeat = setInterval(() => {
        try {
          response.write(": keepalive\n\n");
        } catch {
          // Cleanup below.
        }
      }, 15000);
      heartbeat.unref();
      const cleanup = () => {
        clearInterval(heartbeat);
        clients.delete(response);
      };
      request.on("close", cleanup);
      response.on("close", cleanup);
      response.on("error", cleanup);
      return;
    }

    if (request.method === "POST" && url.pathname === "/rpc") {
      let body;
      try {
        body = await readJsonBody(request);
      } catch (error) {
        response.writeHead(400, {
          ...commonHeaders(),
          "Content-Type": "application/json",
        });
        response.end(JSON.stringify({ error: error.message }));
        return;
      }
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        response.writeHead(400, {
          ...commonHeaders(),
          "Content-Type": "application/json",
        });
        response.end(JSON.stringify({ error: "Expected one JSON-RPC object." }));
        return;
      }
      try {
        writeToAgent(body);
      } catch (error) {
        response.writeHead(503, {
          ...commonHeaders(),
          "Content-Type": "application/json",
        });
        response.end(JSON.stringify({ error: error.message }));
        return;
      }
      response.writeHead(202, {
        ...commonHeaders(),
        "Content-Type": "application/json",
      });
      response.end(JSON.stringify({ accepted: true }));
      return;
    }

    if (request.method === "POST" && url.pathname === "/files") {
      const name = sanitizeUploadName(url.searchParams.get("name"));
      const directory = uploadDirectory(url.searchParams.get("directory"));
      const folder = join(directory, ".mobile-agent", "uploads", randomUUID());
      const path = join(folder, name);
      try {
        await mkdir(folder, { recursive: true });
        const size = await writeUpload(request, path);
        response.writeHead(201, {
          ...commonHeaders(),
          "Content-Type": "application/json",
        });
        response.end(JSON.stringify({ path, size, name }));
      } catch (error) {
        await unlink(path).catch(() => {});
        if (response.headersSent) {
          response.destroy();
          return;
        }
        const tooLarge = /too large/i.test(error.message);
        response.writeHead(tooLarge ? 413 : 400, {
          ...commonHeaders(),
          "Content-Type": "application/json",
        });
        response.end(JSON.stringify({ error: error.message }));
      }
      return;
    }

    response.writeHead(404, {
      ...commonHeaders(),
      "Content-Type": "application/json",
    });
    response.end(JSON.stringify({ error: "Not found" }));
  });

  server.on("error", (error) => {
    console.error(`[bridge] HTTP server error: ${error.message}`);
    shutdown(1);
  });

  server.listen(options.port, options.host, async () => {
    if (options.remote) {
      try {
        tunnel = await startTunnel(options.port, options.host);
      } catch (error) {
        console.error(`  ${yellow("!")} ${error.message}`);
        shutdown(1);
        return;
      }
      tunnel.process.on("exit", (code, signal) => {
        if (shuttingDown) return;
        console.error(
          `  ${yellow("!")} Cloudflare tunnel stopped (${signal ? `signal ${signal}` : `code ${code}`}). The bridge is still available locally.`,
        );
      });
    }
    if (options.quiet) return;

    const localOnly = !tunnel && LOOPBACK_HOSTS.has(options.host);
    const url = tunnel
      ? tunnel.url
      : localOnly
        ? localBridgeUrl(options.host, options.port)
        : pairingBridgeUrl(options.host, options.port);
    const lines = [
      "",
      `  ${bold("Mobile Agent")}  ${dim("·")}  ${profile.label} bridge  ${dim("·")}  ${dim(`v${BRIDGE_VERSION}`)}`,
      "",
      `  ${green("✓")} ${url}${localOnly ? dim("  (this machine only)") : ""}`,
      `    ${dim("agent")}  ${basename(options.agent)}${agentVersion ? ` ${agentVersion}` : ""}`,
      `    ${dim("folder")} ${shortPath(options.cwd)}`,
    ];
    if (tunnel)
      lines.push(
        `    ${dim("tunnel")} ${localBridgeUrl(options.host, options.port)}`,
      );
    if (options.tokenSource && options.tokenSource !== "flag")
      lines.push(`    ${dim("token")}  ${shortPath(options.tokenSource)}`);
    else if (options.tokenSource === "flag")
      lines.push(`    ${dim("token")}  from --token`);
    if (!options.pair && options.token)
      lines.push(`    ${dim("value")}  ${options.token}`);
    lines.push("");

    if (options.pair && options.token && (tunnel || !localOnly)) {
      const issued = issuePairingCode(pairingCodes);
      if (tunnel)
        lines.push(
          `  ${yellow("!")} Public HTTPS via Cloudflare. Requests still require the bridge token.`,
          "",
        );
      lines.push("  Scan to pair in the app. The code expires in 5 minutes.", "");
      console.log(lines.join("\n"));
      const payload = pairingPayload([{ id: profile.id, url, ...issued }]);
      const link = issuePairingLink(pairingLinks, payload);
      printPairingQr(payload);
      console.log("");
      console.log(`  ${dim("Pairing link")}`);
      console.log(`  ${pairingLinkUrl(url, link.code)}`);
      console.log("");
      console.log(`  ${dim("Press Ctrl+C to stop.")}`);
      return;
    }

    if (options.pair && localOnly)
      lines.push("  Loopback only: restart with --lan to pair from a phone.");
    else if (options.pair && !options.token)
      lines.push("  Pairing needs a token. Restart with --lan or --token-file.");
    else if (!options.pair)
      lines.push("  Use this URL and token in the app once; restarts reuse them.");

    lines.push(`  ${dim("Press Ctrl+C to stop.")}`);
    console.log(lines.join("\n"));
  });

  function shutdown(exitCode = 0) {
    if (shuttingDown) return;
    shuttingDown = true;
    process.exitCode = exitCode;
    if (!options.quiet) console.log(`  ${dim("Shutting down…")}`);
    if (tunnel) tunnel.stop();
    for (const response of clients) {
      try {
        sendEvent(response, "bridge", JSON.stringify({ type: "shutdown" }));
        response.end();
      } catch {
        // Ignore.
      }
    }
    clients.clear();
    try {
      server.close();
    } catch {
      // Ignore.
    }
    try {
      child.kill("SIGTERM");
    } catch {
      // Ignore.
    }
    setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
        // Ignore.
      }
      process.exit(exitCode);
    }, 1500).unref();
  }

  process.on("SIGINT", () => shutdown(0));
  process.on("SIGTERM", () => shutdown(0));
}

export const BRIDGE_PROFILES = {
  antigravity: ANTIGRAVITY_PROFILE,
  claude: CLAUDE_PROFILE,
  codex: CODEX_PROFILE,
  gemini: GEMINI_PROFILE,
  qwen: QWEN_PROFILE,
  kimi: KIMI_PROFILE,
  copilot: COPILOT_PROFILE,
  goose: GOOSE_PROFILE,
  cursor: CURSOR_PROFILE,
  kiro: KIRO_PROFILE,
  "mistral-vibe": MISTRAL_VIBE_PROFILE,
};

const HARNESS_NAMES = Object.keys(BRIDGE_PROFILES);

function allBridgesUsage() {
  const portLines = Object.entries(BRIDGE_PROFILES)
    .map(([id, profile]) => {
      const flag = `--${id}-port <n>`;
      return `  ${flag.padEnd(26)}${profile.label} port (default ${profile.defaultPort})`;
    })
    .join("\n");
  return `Mobile Agent ACP bridges ${BRIDGE_VERSION}

Usage:
  npx mabridge [options]                    (published package, no install)
  mabridge [options]                        (command added by the installer)
  node bridge.mjs --harness <${HARNESS_NAMES.join("|")}|all> [options]
  node bridge.mjs [options]                 (same as --harness all)

Single-harness options:
${HARNESS_NAMES.map((id) => `  node bridge.mjs --harness ${id} --help`).join("\n")}

All-harness options:
  --host <address>          Bind address for every bridge (default 0.0.0.0, LAN)
  --lan                     Shortcut for --host 0.0.0.0
  --remote                  Expose every bridge through a Cloudflare quick tunnel
                            (HTTPS). Binds to 127.0.0.1 unless --host/--lan is set.
                            Requires cloudflared on PATH.
${portLines}
  --token-file <path>       Shared stable token file
                            (default ${defaultTokenFile()})
  --cwd <path>              Default session working directory for every bridge
  --only <harness>          Start only one harness (${HARNESS_NAMES.join(", ")})
  --port <n>                Port for the --only harness
  --pair                    Print one 5-minute pairing QR for all started bridges (default)
  --no-pair                 Do not print a pairing QR
  --help                    Show this help

OpenCode is included automatically when its CLI is on PATH: the bridge runs
\`opencode pair\` and folds its one-time code into the same QR and pairing link.

Every harness keeps its own process, so one agent crashing does not stop the
others. Each restart reuses the same stable token file.
`;
}

function parseAllBridgesArgs(argv) {
  const options = {
    host: "0.0.0.0",
    ports: Object.fromEntries(
      Object.entries(BRIDGE_PROFILES).map(([id, profile]) => [
        id,
        profile.defaultPort,
      ]),
    ),
    tokenFile: "",
    cwd: "",
    only: null,
    port: null,
    pair: true,
    remote: false,
    hostExplicit: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = () => {
      const value = argv[index + 1];
      if (value === undefined) throw new Error(`${arg} requires a value.`);
      index += 1;
      return value;
    };

    const portMatch = /^--(.+)-port$/.exec(arg);
    if (portMatch && BRIDGE_PROFILES[portMatch[1]]) {
      options.ports[portMatch[1]] = Number(next());
      continue;
    }

    switch (arg) {
      case "--host":
        options.host = next();
        options.hostExplicit = true;
        break;
      case "--lan":
        options.host = "0.0.0.0";
        options.hostExplicit = true;
        break;
      case "--remote":
        options.remote = true;
        break;
      case "--token-file":
        options.tokenFile = next();
        break;
      case "--cwd":
        options.cwd = next();
        break;
      case "--only":
        options.only = next();
        break;
      case "--port":
        options.port = Number(next());
        break;
      case "--pair":
        options.pair = true;
        break;
      case "--no-pair":
        options.pair = false;
        break;
      case "--help":
      case "-h":
        process.stdout.write(allBridgesUsage());
        process.exit(0);
        break;
      default:
        throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (options.remote && !options.hostExplicit) options.host = "127.0.0.1";
  if (options.only && !BRIDGE_PROFILES[options.only])
    throw new Error(`--only must be one of: ${HARNESS_NAMES.join(", ")}.`);
  if (options.port !== null) {
    if (!Number.isInteger(options.port) || options.port < 1 || options.port > 65535)
      throw new Error("--port must be an integer between 1 and 65535.");
    if (!options.only)
      throw new Error("--port needs --only <harness>. Use --<harness>-port instead.");
    options.ports[options.only] = options.port;
  }
  for (const [id, port] of Object.entries(options.ports)) {
    if (!Number.isInteger(port) || port < 1 || port > 65535)
      throw new Error(`The ${id} port must be between 1 and 65535.`);
  }
  return options;
}

function delay(ms) {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, ms));
}

async function waitForBridgeHealth(port, token, host, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${localBridgeUrl(host, port)}/health`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(1500),
      });
      if (response.ok) {
        const health = await response.json().catch(() => null);
        if (health?.ok === true) return true;
      }
    } catch {
      // The child is still starting or its agent is not ready yet.
    }
    await delay(250);
  }
  return false;
}

/**
 * `opencode pair` succeeds once the service mints a code, but the URL it
 * advertises can still be a LAN address or a tunnel that is not reachable yet.
 * Probe the same endpoint the app uses so a dead code never reaches the QR.
 * Any response below 500 proves the server is up; 401/404 still means reachable.
 */
async function waitForOpenCodeHealth(url, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(new URL("/api/info", url), {
        signal: AbortSignal.timeout(1500),
      });
      if (response.status < 500) return true;
    } catch {
      // The tunnel or server may still be coming up.
    }
    await delay(250);
  }
  return false;
}

async function requestBridgePairingCode(port, token, host) {
  const response = await fetch(`${localBridgeUrl(host, port)}/pair/request`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) {
    throw new Error(`pair/request returned HTTP ${response.status}`);
  }
  const body = await response.json();
  if (typeof body?.code !== "string" || !body.code) {
    throw new Error("pair/request did not return a pairing code");
  }
  return body;
}

async function publishPairingLink(port, token, host, payload) {
  const response = await fetch(`${localBridgeUrl(host, port)}/pair/publish`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) {
    throw new Error(`pair/publish returned HTTP ${response.status}`);
  }
  const body = await response.json();
  if (typeof body?.code !== "string" || !body.code) {
    throw new Error("pair/publish did not return a pairing code");
  }
  return body;
}

async function readSharedToken(tokenFile, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const token = readFileSync(tokenFile, "utf8").trim();
      if (token) return token;
    } catch {
      // The first bridge creates the token after it starts.
    }
    await delay(150);
  }
  return "";
}

async function reportAllBridges(
  selected,
  options,
  tokenFile,
  tunnels,
  isShuttingDown,
) {
  const token = await readSharedToken(tokenFile);
  const results = await Promise.all(
    selected.map(async ([id, profile]) => {
      const port = options.ports[id];
      return {
        id,
        profile,
        port,
        url: options.remote ? null : pairingBridgeUrl(options.host, port),
        error: null,
        ready: options.pair
          ? token
            ? await waitForBridgeHealth(port, token, options.host)
            : false
          : true,
      };
    }),
  );

  if (options.remote) {
    await Promise.all(
      results.map(async (result) => {
        if (!result.ready) return;
        try {
          const tunnel = await startTunnel(result.port, options.host);
          result.url = tunnel.url;
          tunnels.push(tunnel);
          tunnel.process.on("exit", (code, signal) => {
            if (isShuttingDown()) return;
            console.error(
              `  ${yellow("!")} ${result.profile.label} tunnel stopped (${signal ? `signal ${signal}` : `code ${code}`}). The bridge is still available locally.`,
            );
          });
        } catch (error) {
          result.ready = false;
          result.error = error.message;
        }
      }),
    );
  }

  const opencode =
    options.pair &&
    !options.only &&
    !(!options.remote && LOOPBACK_HOSTS.has(options.host))
      ? await pairOpenCode(tunnels, {
          remote: options.remote,
          isShuttingDown,
        })
      : null;
  let pairedOpenCode = opencode && !opencode.error ? opencode : null;
  // Match the ACP bridges: only advertise OpenCode once its advertised URL
  // actually answers, so a dead pairing code never ends up in the QR or link.
  if (pairedOpenCode && !(await waitForOpenCodeHealth(pairedOpenCode.url))) {
    opencode.error = new Error(
      `OpenCode did not respond at ${pairedOpenCode.url}. Start OpenCode with \`opencode service start\` and try again.`,
    );
    pairedOpenCode = null;
  }

  const labelWidth = Math.max(
    ...results.map(({ profile }) => profile.label.length),
    pairedOpenCode ? "OpenCode".length : 0,
  );
  const totalBridges = results.length + (pairedOpenCode ? 1 : 0);
  const lines = [
    "",
    `  ${bold("Mobile Agent")}  ${dim("·")}  ${totalBridges} bridge${totalBridges === 1 ? "" : "s"}  ${dim("·")}  ${dim(`v${BRIDGE_VERSION}`)}`,
    "",
  ];
  for (const { profile, url, ready, error } of results) {
    const detail = ready ? url : error || `${url ?? ""} ${dim("(starting)")}`;
    lines.push(
      `  ${ready ? green("✓") : yellow("!")} ${profile.label.padEnd(labelWidth)}  ${
        ready ? detail : dim(detail)
      }`,
    );
  }
  if (pairedOpenCode) {
    lines.push(
      `  ${green("✓")} ${"OpenCode".padEnd(labelWidth)}  ${pairedOpenCode.url}`,
    );
  } else if (opencode?.error) {
    lines.push(
      `  ${yellow("!")} ${"OpenCode".padEnd(labelWidth)}  ${dim(opencode.error.message)}`,
    );
  }
  lines.push("");
  if (options.cwd) {
    const cwd = resolve(options.cwd.replace(/^~(?=$|\/|\\)/, homedir()));
    lines.push(`    ${dim("folder")} ${shortPath(cwd)}`);
  }
  lines.push(
    `    ${dim("token")}  ${!options.pair && token ? token : shortPath(tokenFile)}`,
  );
  lines.push("");

  if (options.pair) {
    if (!options.remote && LOOPBACK_HOSTS.has(options.host)) {
      lines.push("  Loopback only: restart with --lan to pair from a phone.");
    } else {
      const entries = [];
      for (const result of results.filter((item) => item.ready && item.url)) {
        try {
          const issued = await requestBridgePairingCode(
            result.port,
            token,
            options.host,
          );
          entries.push({ id: result.id, url: result.url, ...issued });
        } catch (error) {
          console.warn(
            `  ${yellow("!")} Could not pair ${result.profile.label}: ${error.message}`,
          );
        }
      }
      if (entries.length > 0 || pairedOpenCode) {
        if (options.remote)
          lines.push(
            `  ${yellow("!")} Public HTTPS via Cloudflare. Requests still require the bridge token.`,
            "",
          );
        const total = entries.length + (pairedOpenCode ? 1 : 0);
        lines.push(
          `  Scan to pair ${total === 1 ? "in the app" : `${total} harnesses in the app`}. The code expires in 5 minutes.`,
          "",
        );
        console.log(lines.join("\n"));
        const payload = pairingPayload(entries, pairedOpenCode);
        printPairingQr(payload);
        const coordinator = results.find(
          (result) => result.ready && result.url,
        );
        let linkPrinted = false;
        if (coordinator?.url) {
          try {
            const link = await publishPairingLink(
              coordinator.port,
              token,
              options.host,
              payload,
            );
            console.log("");
            console.log(`  ${dim("Pairing link")}`);
            console.log(
              `  ${pairingLinkUrl(coordinator.url, link.code)}`,
            );
            linkPrinted = true;
          } catch (error) {
            console.warn(
              `  ${yellow("!")} Could not create a pairing link: ${error.message}`,
            );
          }
        }
        // With no bridge to host /connect, fall back to OpenCode's own
        // single-use link so OpenCode is never the one harness without one.
        if (!linkPrinted && pairedOpenCode) {
          console.log("");
          console.log(`  ${dim("Pairing link")}`);
          console.log(
            `  ${pairedOpenCode.url}/auth/connect/${pairedOpenCode.code}`,
          );
        }
        console.log("");
        console.log(`  ${dim("Press Ctrl+C to stop.")}`);
        return;
      }
      lines.push(
        token
          ? "  No bridge is ready yet. Run `mabridge --pair` again once it starts."
          : "  Could not read the shared token file.",
      );
    }
  } else {
    lines.push(
      "  Use these URLs and token in the app once; restarts reuse them.",
    );
  }

  lines.push(`  ${dim("Press Ctrl+C to stop.")}`);
  console.log(lines.join("\n"));
}

/** Start every harness bridge in its own child process. */
export function runAllBridges(argv = process.argv.slice(2)) {
  const options = parseAllBridgesArgs(argv);
  const selected = Object.entries(BRIDGE_PROFILES).filter(
    ([id]) => !options.only || id === options.only,
  );
  const started = [];
  for (const [id, profile] of selected) {
    const command =
      process.env[profile.commandEnv] ||
      process.env[`${profile.envPrefix}_AGENT`] ||
      resolveDefaultCommand(profile);
    if (!findExecutable(command)) {
      if (options.only) {
        console.error(
          `  ${profile.label} is not installed. ${profile.installHint}`,
        );
        process.exit(1);
      }
      continue;
    }
    started.push([id, profile]);
  }
  const opencodeCommand = process.env.OPENCODE_BIN || "opencode";
  const hasOpenCode = !options.only && Boolean(findExecutable(opencodeCommand));
  if (started.length === 0 && !hasOpenCode) {
    console.error("");
    console.error("  No harness CLI found on PATH.");
    console.error(
      "  Install one, then run `mabridge` again. `mabridge --help` lists every harness.",
    );
    console.error("");
    process.exit(1);
  }
  if (options.remote && !findExecutable(cloudflaredBinary())) {
    console.error("");
    console.error(
      "  cloudflared is not installed. Download it from https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/ and run again.",
    );
    console.error("");
    process.exit(1);
  }
  const tokenFile = (options.tokenFile || defaultTokenFile()).replace(
    /^~(?=$|\/|\\)/,
    homedir(),
  );
  const script = fileURLToPath(import.meta.url);
  const children = new Map();
  const tunnels = [];
  let shuttingDown = false;
  // OpenCode runs in its own service, so an OpenCode-only run has no child
  // process to keep this one alive. Hold the event loop until Ctrl+C so the
  // terminal does not exit right after printing the QR.
  let keepAlive = null;

  function finish(id, code) {
    if (!children.has(id)) return;
    children.delete(id);
    const label = BRIDGE_PROFILES[id]?.label ?? id;
    if (shuttingDown) {
      if (children.size === 0) process.exit(0);
      return;
    }
    if (children.size > 0) {
      console.error(
        `  ${yellow("!")} ${label} stopped. ${[...children.keys()]
          .map((childID) => BRIDGE_PROFILES[childID]?.label ?? childID)
          .join(", ")} still running.`,
      );
      return;
    }
    process.exit(code ?? 1);
  }

  for (const [id, profile] of started) {
    const port = options.ports[id];
    const args = [
      script,
      "--harness",
      id,
      "--host",
      options.host,
      "--port",
      String(port),
      "--token-file",
      tokenFile,
      "--quiet",
      "--no-pair",
    ];
    if (options.cwd) args.push("--cwd", options.cwd);
    const child = spawn(process.execPath, args, {
      cwd: process.cwd(),
      env: process.env,
      stdio: "inherit",
    });
    children.set(id, child);
    child.on("error", (error) => {
      console.error(`  ${yellow("!")} Could not start ${profile.label}: ${error.message}`);
      finish(id, 1);
    });
    child.on("exit", (code, signal) => {
      if (!shuttingDown)
        console.error(
          `  ${yellow("!")} ${profile.label} exited (${signal ? `signal ${signal}` : `code ${code}`}).`,
        );
      finish(id, code);
    });
  }

  const startingCount = started.length + (hasOpenCode ? 1 : 0);
  console.log(
    `  ${dim(
      options.remote
        ? `Opening secure tunnels for ${startingCount} bridge${startingCount === 1 ? "" : "s"}…`
        : `Starting ${startingCount} bridge${startingCount === 1 ? "" : "s"}…`,
    )}`,
  );
  void reportAllBridges(started, options, tokenFile, tunnels, () => shuttingDown)
    .catch((error) => {
      console.error(`  ${yellow("!")} ${error.message}`);
      shutdown("SIGTERM");
    });

  if (started.length === 0 && hasOpenCode) {
    keepAlive = setInterval(() => {}, 60_000);
  }

  function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`  ${dim("Stopping…")}`);
    if (keepAlive) clearInterval(keepAlive);
    for (const tunnel of tunnels) tunnel.stop();
    if (children.size === 0) process.exit(0);
    for (const child of children.values()) {
      try {
        child.kill(signal);
      } catch {
        // The process may have already exited.
      }
    }
    const timer = setTimeout(() => {
      for (const child of children.values()) {
        try {
          child.kill("SIGKILL");
        } catch {
          // The process may have already exited.
        }
      }
      process.exit(0);
    }, 3000);
    timer.unref();
  }

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

function directHarnessArgv(argv) {
  let harness = null;
  const rest = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg !== "--harness") {
      rest.push(arg);
      continue;
    }
    harness = argv[index + 1];
    if (harness === undefined)
      throw new Error(
        `--harness requires ${HARNESS_NAMES.join(", ")}, or all.`,
      );
    index += 1;
  }
  return { harness, rest };
}

function runDirect(argv) {
  const { harness, rest } = directHarnessArgv(argv);
  if (!harness || harness === "all") {
    runAllBridges(rest);
    return;
  }
  const profile = BRIDGE_PROFILES[harness];
  if (!profile) {
    console.error(
      `Unknown harness "${harness}". Use ${HARNESS_NAMES.join(", ")}, or "all".`,
    );
    process.exit(1);
  }
  runBridge(profile, rest);
}

function isMainModule() {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === fileURLToPath(import.meta.url);
  } catch {
    return pathToFileURL(resolve(entry)).href === import.meta.url;
  }
}

if (isMainModule()) runDirect(process.argv.slice(2));
