/**
 * Side-effect entry used by `index.js`. Kept separate so the import order in
 * the app entry point installs the handler before `expo-router/entry` starts
 * loading screens (ES imports are hoisted, so calling it inline would run last).
 */
import { installCrashLogging } from "./crash-log";

installCrashLogging();
