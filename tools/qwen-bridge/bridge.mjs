#!/usr/bin/env node
/**
 * Qwen Code launcher for the shared ACP bridge.
 *
 * The implementation lives in ../acp-bridge/bridge.mjs so every harness shares
 * the same transport, upload, and security behavior.
 */

import { QWEN_PROFILE, runBridge } from "../acp-bridge/bridge.mjs";

runBridge(QWEN_PROFILE);
