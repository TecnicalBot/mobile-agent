import { fetch as expoFetch } from "expo/fetch";

import {
  resolveAcpPairingLink,
  type AcpPairingOpenCode,
} from "./acp-pairing";
import { makeOpenCodeClient } from "./opencode";
import {
  saveOpenCodeConnection,
  type SavedOpenCodeConnection,
} from "./opencode-storage";

/**
 * Resolve the short pairing link printed by the bridge when it also started
 * OpenCode. The link fetches the combined payload and returns OpenCode's code.
 */
export async function resolveOpenCodePairingLink(
  value: string,
  options?: {
    signal?: AbortSignal;
    transport?: typeof globalThis.fetch;
  },
): Promise<AcpPairingOpenCode> {
  const payload = await resolveAcpPairingLink(value, options);
  if (!payload.opencode) {
    throw new Error("This pairing link does not include OpenCode.");
  }
  return payload.opencode;
}

/**
 * Redeem the OpenCode one-time code carried by a combined bridge pairing.
 * OpenCode's code is single-use, so the session token is saved before the
 * follow-up verification can fail.
 */
export async function redeemOpenCodePairing(
  entry: AcpPairingOpenCode,
  options?: {
    signal?: AbortSignal;
    transport?: typeof globalThis.fetch;
  },
): Promise<SavedOpenCodeConnection> {
  const transport =
    options?.transport ?? (expoFetch as typeof globalThis.fetch);
  const anonymous = makeOpenCodeClient(
    {
      url: entry.url,
      username: "opencode",
      password: "",
      directory: "",
      allowInsecureLan: true,
    },
    transport,
  );
  const session = await anonymous.server.connect(
    { code: entry.code },
    { signal: options?.signal },
  );
  if (!session || typeof session.token !== "string" || !session.token.trim()) {
    throw new Error("OpenCode did not return a session token.");
  }

  const next: SavedOpenCodeConnection = {
    url: entry.url,
    username: "opencode",
    password: session.token,
    directory: "",
    allowInsecureLan: true,
  };
  await saveOpenCodeConnection(next);

  const authenticated = makeOpenCodeClient(next, transport);
  const info = await authenticated.server.info({ signal: options?.signal });
  if (!/^2\./.test(info.version)) throw new Error("OpenCode V2 is required.");
  await authenticated.session.list(
    { limit: 1 },
    { signal: options?.signal },
  );
  return next;
}
