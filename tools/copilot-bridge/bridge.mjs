#!/usr/bin/env node
/**
 * GitHub Copilot launcher for the shared ACP bridge.
 *
 * The implementation lives in ../acp-bridge/bridge.mjs so every harness shares
 * the same transport, upload, and security behavior.
 */

import { COPILOT_PROFILE, runBridge } from "../acp-bridge/bridge.mjs";

runBridge(COPILOT_PROFILE);
