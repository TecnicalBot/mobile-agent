#!/usr/bin/env node
/**
 * Mistral Vibe launcher for the shared ACP bridge.
 *
 * The implementation lives in ../acp-bridge/bridge.mjs so every harness shares
 * the same transport, upload, and security behavior.
 */

import { MISTRAL_VIBE_PROFILE, runBridge } from "../acp-bridge/bridge.mjs";

runBridge(MISTRAL_VIBE_PROFILE);
