#!/usr/bin/env node
/**
 * Goose launcher for the shared ACP bridge.
 *
 * The implementation lives in ../acp-bridge/bridge.mjs so every harness shares
 * the same transport, upload, and security behavior.
 */

import { GOOSE_PROFILE, runBridge } from "../acp-bridge/bridge.mjs";

runBridge(GOOSE_PROFILE);
