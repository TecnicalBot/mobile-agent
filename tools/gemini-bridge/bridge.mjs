#!/usr/bin/env node
/**
 * Gemini CLI launcher for the shared ACP bridge.
 *
 * The implementation lives in ../acp-bridge/bridge.mjs so every harness shares
 * the same transport, upload, and security behavior.
 */

import { GEMINI_PROFILE, runBridge } from "../acp-bridge/bridge.mjs";

runBridge(GEMINI_PROFILE);
