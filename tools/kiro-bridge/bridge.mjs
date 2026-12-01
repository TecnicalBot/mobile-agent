#!/usr/bin/env node
/**
 * Kiro launcher for the shared ACP bridge.
 *
 * The implementation lives in ../acp-bridge/bridge.mjs so every harness shares
 * the same transport, upload, and security behavior.
 */

import { KIRO_PROFILE, runBridge } from "../acp-bridge/bridge.mjs";

runBridge(KIRO_PROFILE);
