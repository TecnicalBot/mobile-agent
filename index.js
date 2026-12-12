// Custom entry point: registers the headless scheduler wake task before
// starting the normal app so the native alarm receiver can run the scheduler
// even when the app process was killed.
import "./src/modules/scheduler/headless-registration";
// Record uncaught JS errors to the diagnostics folder before anything else can
// fail. Release builds have no console, so this is the only trace they leave.
import "./src/core/services/crash-log-install";

import "expo-router/entry";
