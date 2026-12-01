#!/usr/bin/env node
/**
 * Kimi Code launcher for the shared ACP bridge.
 *
 * The implementation lives in ../acp-bridge/bridge.mjs so every harness shares
 * the same transport, upload, and security behavior.
 */

import { KIMI_PROFILE, runBridge } from "../acp-bridge/bridge.mjs";

runBridge(KIMI_PROFILE);
