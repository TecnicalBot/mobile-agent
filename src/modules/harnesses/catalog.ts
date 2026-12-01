import {
  ACP_PROFILES,
  type AcpHarnessID,
} from "@/modules/harnesses/acp-profile";

export type HarnessID = "opencode" | AcpHarnessID;

export type HarnessDefinition = {
  id: HarnessID;
  label: string;
  /** Whether this adapter can auto-attach the phone MCP bridge. */
  phoneTools: boolean;
  /** Shown when the host agent needs a one-time sign-in. */
  signInHint?: string;
  /** Short description for the settings list. */
  description: string;
};

const OPENCODE_HARNESS = {
  id: "opencode",
  label: "OpenCode",
  phoneTools: true,
  description: "Host harness with device sharing",
} as const satisfies HarnessDefinition;

/**
 * The settings list is derived from the ACP profile manifest so a new harness
 * cannot appear in the transport layer without appearing in settings.
 */
export const SUPPORTED_HARNESSES: readonly HarnessDefinition[] = [
  OPENCODE_HARNESS,
  ...ACP_PROFILES.map(
    (profile): HarnessDefinition => ({
      id: profile.id,
      label: profile.label,
      phoneTools: profile.phoneTools,
      description: profile.description,
      signInHint: profile.signInHint,
    }),
  ),
];
