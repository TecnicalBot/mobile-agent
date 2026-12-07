import { fetch as expoFetch } from "expo/fetch";

import { normalizeAcpUrl } from "./acp-client";
import { ACP_PROFILES, type AcpHarnessID } from "./acp-profile";

export const ACP_PAIRING_TYPE = "mobile-agent-acp-pair";

/**
 * A QR that carries every configured bridge is still small enough to scan
 * comfortably. Keep a hard ceiling so an untrusted payload cannot grow without
 * bound, and fail the manifest test if the profile list outgrows it.
 */
export const MAX_PAIRING_BRIDGES = 16;

export type AcpPairingEntry = {
  id: AcpHarnessID;
  url: string;
  code: string;
};

/**
 * OpenCode keeps its own one-time-code flow (`opencode pair`). The bridge folds
 * that code into the same payload so one scan or link configures it too.
 */
export type AcpPairingOpenCode = {
  url: string;
  code: string;
};

export type AcpPairingPayload = {
  v: 1;
  type: typeof ACP_PAIRING_TYPE;
  name?: string;
  issuedAt?: number;
  expiresAt?: number;
  bridges: AcpPairingEntry[];
  opencode?: AcpPairingOpenCode;
};

const HARNESS_IDS = new Set<AcpHarnessID>(
  ACP_PROFILES.map((profile) => profile.id),
);
const PAIRING_CODE = /^[A-Za-z0-9_-]{8,128}$/;

function finiteTimestamp(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : null;
}

/**
 * A scanned QR is untrusted input. Accept only the payload emitted by the
 * bridge's `--pair` mode, and normalize every URL before it can be used.
 */
export function parseAcpPairingPayload(
  value: string,
  options?: { now?: number },
): AcpPairingPayload {
  const input = value.trim();
  if (!input.startsWith("{")) {
    throw new Error("Scan the pairing QR shown by `npx mabridge`.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(input);
  } catch {
    throw new Error("That QR code is not a valid Mobile Agent pairing code.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("That QR code is not a Mobile Agent pairing code.");
  }

  const payload = parsed as Record<string, unknown>;
  if (payload.v !== 1 || payload.type !== ACP_PAIRING_TYPE) {
    throw new Error("That QR code is not a Mobile Agent pairing code.");
  }

  const expiresAt = finiteTimestamp(payload.expiresAt);
  if (payload.expiresAt !== undefined && expiresAt === null) {
    throw new Error("The pairing QR has an invalid expiry.");
  }
  if (expiresAt && expiresAt <= (options?.now ?? Date.now())) {
    throw new Error("This pairing QR has expired. Run `npx mabridge` again.");
  }

  const rawBridges = payload.bridges;
  if (!Array.isArray(rawBridges) || rawBridges.length === 0) {
    throw new Error("The pairing QR does not include a bridge.");
  }
  if (rawBridges.length > MAX_PAIRING_BRIDGES) {
    throw new Error("The pairing QR includes too many bridges.");
  }

  const seen = new Set<AcpHarnessID>();
  const bridges: AcpPairingEntry[] = rawBridges.map((raw) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new Error("The pairing QR has an invalid bridge entry.");
    }
    const bridge = raw as Record<string, unknown>;
    if (
      typeof bridge.id !== "string" ||
      !HARNESS_IDS.has(bridge.id as AcpHarnessID)
    ) {
      throw new Error("The pairing QR includes an unsupported harness.");
    }
    const id = bridge.id as AcpHarnessID;
    if (seen.has(id)) {
      throw new Error("The pairing QR includes the same harness twice.");
    }
    seen.add(id);
    if (typeof bridge.url !== "string" || !bridge.url.trim()) {
      throw new Error("The pairing QR has a missing bridge URL.");
    }
    if (typeof bridge.code !== "string" || !PAIRING_CODE.test(bridge.code)) {
      throw new Error("The pairing QR has an invalid pairing code.");
    }
    return {
      id,
      url: normalizeAcpUrl(bridge.url, { allowInsecureLan: true }),
      code: bridge.code,
    };
  });

  const name =
    typeof payload.name === "string" && payload.name.trim()
      ? payload.name.trim().slice(0, 120)
      : undefined;

  let opencode: AcpPairingOpenCode | undefined;
  if (payload.opencode !== undefined) {
    if (
      !payload.opencode ||
      typeof payload.opencode !== "object" ||
      Array.isArray(payload.opencode)
    ) {
      throw new Error("The pairing QR has an invalid OpenCode entry.");
    }
    const entry = payload.opencode as Record<string, unknown>;
    if (typeof entry.url !== "string" || !entry.url.trim()) {
      throw new Error("The pairing QR has a missing OpenCode URL.");
    }
    if (typeof entry.code !== "string" || !PAIRING_CODE.test(entry.code)) {
      throw new Error("The pairing QR has an invalid OpenCode code.");
    }
    opencode = {
      url: normalizeAcpUrl(entry.url, { allowInsecureLan: true }),
      code: entry.code,
    };
  }

  return {
    v: 1,
    type: ACP_PAIRING_TYPE,
    ...(name ? { name } : {}),
    ...(finiteTimestamp(payload.issuedAt)
      ? { issuedAt: finiteTimestamp(payload.issuedAt) as number }
      : {}),
    ...(expiresAt ? { expiresAt } : {}),
    bridges,
    ...(opencode ? { opencode } : {}),
  };
}

/**
 * Resolve either a raw QR payload or the short pairing link printed by the
 * bridge. Pairing links are fetched once; the bridge serves them without the
 * long-lived token and invalidates them on first use.
 */
export async function resolveAcpPairingLink(
  value: string,
  options?: {
    now?: number;
    signal?: AbortSignal;
    transport?: typeof globalThis.fetch;
  },
): Promise<AcpPairingPayload> {
  const input = value.trim();
  if (input.startsWith("{")) return parseAcpPairingPayload(input, options);

  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new Error("Paste the pairing link printed by `npx mabridge`.");
  }

  // Previous bridge versions embedded the payload in the fragment. Keep
  // accepting it so an older link is not a dead end.
  if (url.hash.startsWith("#pair=")) {
    const decoded = decodeURIComponent(url.hash.slice("#pair=".length));
    return parseAcpPairingPayload(decoded, options);
  }

  // Current bridges print /connect/<code>; keep accepting the older
  // /pair/manifest/<code> path so a link from an older bridge still works.
  if (!/^\/(?:connect|pair\/manifest)\/[A-Za-z0-9_-]+\/?$/.test(url.pathname)) {
    throw new Error("Paste the pairing link printed by `npx mabridge`.");
  }

  const transport =
    options?.transport ?? (expoFetch as typeof globalThis.fetch);
  const response = await transport(url.toString(), {
    redirect: "error",
    signal: options?.signal,
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(
      `This pairing link is invalid or expired. Run \`npx mabridge\` again for a fresh one.${detail ? ` (${detail.slice(0, 200)})` : ""}`,
    );
  }
  return parseAcpPairingPayload(JSON.stringify(await response.json()), options);
}

/**
 * Exchange a single-use QR code for the bridge's stable token. The code is
 * intentionally redeemed over the same HTTP(S) endpoint the app will use.
 */
export async function redeemAcpPairing(
  entry: AcpPairingEntry,
  options?: {
    signal?: AbortSignal;
    transport?: typeof globalThis.fetch;
  },
): Promise<string> {
  if (!PAIRING_CODE.test(entry.code)) {
    throw new Error("Invalid pairing code.");
  }
  const url = normalizeAcpUrl(entry.url, { allowInsecureLan: true });
  const transport =
    options?.transport ?? (expoFetch as typeof globalThis.fetch);
  const response = await transport(`${url}/pair/redeem`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: entry.code }),
    redirect: "error",
    signal: options?.signal,
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(
      `Pairing failed (${response.status})${detail ? `: ${detail.slice(0, 200)}` : ""}`,
    );
  }
  const body = (await response.json()) as { token?: unknown };
  if (typeof body.token !== "string" || !body.token.trim()) {
    throw new Error("The bridge did not return a token.");
  }
  return body.token.trim();
}
