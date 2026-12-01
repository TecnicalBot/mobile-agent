import type { ModelRef } from "@/core/types/app-state";

export type AcpHarnessID =
  | "antigravity"
  | "claude"
  | "codex"
  | "gemini"
  | "qwen"
  | "kimi"
  | "copilot"
  | "goose"
  | "cursor"
  | "kiro"
  | "mistral-vibe";

/**
 * The parts of an ACP harness that differ between agents. The transport,
 * transcript presentation, and session lifecycle are shared.
 */
export type AcpHarnessProfile = {
  id: AcpHarnessID;
  /** Display name used in chat titles, errors, and settings. */
  label: string;
  /** model_ref namespace, for example `harness:claude`. */
  providerId: string;
  /** Prefix for model refs, including the trailing slash. */
  modelPrefix: string;
  /** SecureStore key holding the bridge connection. */
  storageKey: string;
  /** Default bridge port when no saved connection exists. */
  defaultPort: number;
  /** Directory under `tools/` that contains the bridge launcher. */
  bridgeDirectory: string;
  /** Hint shown when the host agent is not signed in. */
  signInHint: string;
  /** Documentation shown in the connection form. */
  bridgeHint: string;
  /** Short description for the settings list. */
  description: string;
  /** Whether this adapter can auto-attach the phone MCP bridge. */
  phoneTools: boolean;
};

export function acpModelRef(
  profile: AcpHarnessProfile,
  modelId: string,
): ModelRef {
  return `${profile.modelPrefix}${encodeURIComponent(modelId)}` as ModelRef;
}

/**
 * Messages that mean the host agent is signed out. The word boundaries matter:
 * `Unauthorized` is a bridge-token failure, not an agent login failure.
 */
export const ACP_AUTH_ERROR_PATTERN =
  /\b(auth|authentication|authenticate|auth.?required|sign(?:ed)?[ ._-]?in|log(?:ged)?[ ._-]?in|api.?key|credential|-32000)\b/i;

export const ANTIGRAVITY_PROFILE = {
  id: "antigravity",
  label: "Antigravity",
  providerId: "harness:antigravity",
  modelPrefix: "harness:antigravity/",
  storageKey: "antigravity_harness_connection_v1",
  defaultPort: 7801,
  bridgeDirectory: "antigravity-bridge",
  signInHint:
    "Antigravity is not signed in on the bridge host. Run `agy acp --login` on the computer running the bridge, then tap Refresh.",
  bridgeHint:
    "Sign in once with `agy acp --login`, then start the bridge:",
  description: "Google Antigravity over an ACP bridge",
  phoneTools: true,
} as const satisfies AcpHarnessProfile;

export const CLAUDE_PROFILE = {
  id: "claude",
  label: "Claude",
  providerId: "harness:claude",
  modelPrefix: "harness:claude/",
  storageKey: "claude_harness_connection_v1",
  defaultPort: 7802,
  bridgeDirectory: "claude-bridge",
  signInHint:
    "Claude is not signed in on the bridge host. Run `claude auth login` for a Claude subscription (or set ANTHROPIC_API_KEY) on the computer running the bridge, then tap Refresh.",
  bridgeHint:
    "Sign in with `claude auth login` to use a Claude subscription, or set `ANTHROPIC_API_KEY`, then start the bridge:",
  description: "Claude Code over an ACP bridge",
  phoneTools: true,
} as const satisfies AcpHarnessProfile;

export const CODEX_PROFILE = {
  id: "codex",
  label: "Codex",
  providerId: "harness:codex",
  modelPrefix: "harness:codex/",
  storageKey: "codex_harness_connection_v1",
  defaultPort: 7803,
  bridgeDirectory: "codex-bridge",
  signInHint:
    "Codex is not signed in on the bridge host. Run `codex login` (or set CODEX_API_KEY or OPENAI_API_KEY) on the computer running the bridge, then tap Refresh.",
  bridgeHint:
    "Sign in with `codex login` (or set `CODEX_API_KEY`/`OPENAI_API_KEY`), then start the bridge:",
  description: "OpenAI Codex over an ACP bridge",
  phoneTools: true,
} as const satisfies AcpHarnessProfile;

export const GEMINI_PROFILE = {
  id: "gemini",
  label: "Gemini CLI",
  providerId: "harness:gemini",
  modelPrefix: "harness:gemini/",
  storageKey: "gemini_harness_connection_v1",
  defaultPort: 7804,
  bridgeDirectory: "gemini-bridge",
  signInHint:
    "Gemini CLI is not signed in on the bridge host. Run `gemini` and complete the Google sign-in on the computer running the bridge, then tap Refresh.",
  bridgeHint: "Sign in by running `gemini` once, then start the bridge:",
  description: "Google Gemini CLI over an ACP bridge",
  phoneTools: true,
} as const satisfies AcpHarnessProfile;

export const QWEN_PROFILE = {
  id: "qwen",
  label: "Qwen Code",
  providerId: "harness:qwen",
  modelPrefix: "harness:qwen/",
  storageKey: "qwen_harness_connection_v1",
  defaultPort: 7805,
  bridgeDirectory: "qwen-bridge",
  signInHint:
    "Qwen Code is not signed in on the bridge host. Run `qwen` and complete sign-in (or set an API key) on the computer running the bridge, then tap Refresh.",
  bridgeHint:
    "Sign in by running `qwen` once (or set an API key), then start the bridge:",
  description: "Qwen Code over an ACP bridge",
  phoneTools: true,
} as const satisfies AcpHarnessProfile;

export const KIMI_PROFILE = {
  id: "kimi",
  label: "Kimi Code",
  providerId: "harness:kimi",
  modelPrefix: "harness:kimi/",
  storageKey: "kimi_harness_connection_v1",
  defaultPort: 7806,
  bridgeDirectory: "kimi-bridge",
  signInHint:
    "Kimi Code is not signed in on the bridge host. Run `kimi login` on the computer running the bridge, then tap Refresh.",
  bridgeHint: "Sign in with `kimi login`, then start the bridge:",
  description: "Kimi Code over an ACP bridge",
  phoneTools: true,
} as const satisfies AcpHarnessProfile;

export const COPILOT_PROFILE = {
  id: "copilot",
  label: "GitHub Copilot",
  providerId: "harness:copilot",
  modelPrefix: "harness:copilot/",
  storageKey: "copilot_harness_connection_v1",
  defaultPort: 7807,
  bridgeDirectory: "copilot-bridge",
  signInHint:
    "GitHub Copilot is not signed in on the bridge host. Run `copilot` and sign in with GitHub on the computer running the bridge, then tap Refresh.",
  bridgeHint: "Sign in with the `copilot` CLI once, then start the bridge:",
  description: "GitHub Copilot CLI over an ACP bridge",
  phoneTools: true,
} as const satisfies AcpHarnessProfile;

export const GOOSE_PROFILE = {
  id: "goose",
  label: "Goose",
  providerId: "harness:goose",
  modelPrefix: "harness:goose/",
  storageKey: "goose_harness_connection_v1",
  defaultPort: 7808,
  bridgeDirectory: "goose-bridge",
  signInHint:
    "Goose is not configured on the bridge host. Run `goose configure` to choose a provider and model, then tap Refresh.",
  bridgeHint: "Configure Goose with `goose configure`, then start the bridge:",
  description: "Block's Goose over an ACP bridge",
  phoneTools: true,
} as const satisfies AcpHarnessProfile;

export const CURSOR_PROFILE = {
  id: "cursor",
  label: "Cursor",
  providerId: "harness:cursor",
  modelPrefix: "harness:cursor/",
  storageKey: "cursor_harness_connection_v1",
  defaultPort: 7809,
  bridgeDirectory: "cursor-bridge",
  signInHint:
    "Cursor is not signed in on the bridge host. Run `agent login` (or set CURSOR_API_KEY) on the computer running the bridge, then tap Refresh.",
  bridgeHint:
    "Sign in with `agent login` (or set `CURSOR_API_KEY`), then start the bridge:",
  description: "Cursor CLI over an ACP bridge",
  phoneTools: true,
} as const satisfies AcpHarnessProfile;

export const KIRO_PROFILE = {
  id: "kiro",
  label: "Kiro",
  providerId: "harness:kiro",
  modelPrefix: "harness:kiro/",
  storageKey: "kiro_harness_connection_v1",
  defaultPort: 7810,
  bridgeDirectory: "kiro-bridge",
  signInHint:
    "Kiro is not signed in on the bridge host. Run `kiro-cli login` on the computer running the bridge, then tap Refresh.",
  bridgeHint: "Sign in with `kiro-cli login`, then start the bridge:",
  description: "Kiro CLI over an ACP bridge",
  phoneTools: true,
} as const satisfies AcpHarnessProfile;

export const MISTRAL_VIBE_PROFILE = {
  id: "mistral-vibe",
  label: "Mistral Vibe",
  providerId: "harness:mistral-vibe",
  modelPrefix: "harness:mistral-vibe/",
  storageKey: "mistral_vibe_harness_connection_v1",
  defaultPort: 7811,
  bridgeDirectory: "mistral-vibe-bridge",
  signInHint:
    "Mistral Vibe is not configured on the bridge host. Set MISTRAL_API_KEY or run `vibe` once to sign in, then tap Refresh.",
  bridgeHint:
    "Set `MISTRAL_API_KEY` (or sign in with `vibe`), then start the bridge:",
  description: "Mistral Vibe over an ACP bridge",
  phoneTools: true,
} as const satisfies AcpHarnessProfile;

export const ACP_PROFILES = [
  ANTIGRAVITY_PROFILE,
  CLAUDE_PROFILE,
  CODEX_PROFILE,
  GEMINI_PROFILE,
  QWEN_PROFILE,
  KIMI_PROFILE,
  COPILOT_PROFILE,
  GOOSE_PROFILE,
  CURSOR_PROFILE,
  KIRO_PROFILE,
  MISTRAL_VIBE_PROFILE,
] as const;
