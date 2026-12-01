import { requireOptionalNativeModule, type NativeModule } from "expo";
import { Platform } from "react-native";

type AppServerInfo = {
  baseUrl: string;
  port: number;
};

type LocalAppsNativeModule = NativeModule & {
  isPinSupported(): Promise<boolean>;
  launchApp(appId: string, workspaceDir: string): Promise<boolean>;
  pinShortcut(
    appId: string,
    label: string,
    emoji: string,
    color: string,
    workspaceDir: string,
  ): Promise<string>;
  removeShortcut(appId: string): Promise<void>;
  startServer(workspaceDir: string): Promise<AppServerInfo>;
};

const LocalApps =
  Platform.OS === "android"
    ? (requireOptionalNativeModule<LocalAppsNativeModule>("LocalApps") ?? null)
    : null;

/** False on iOS/web and on Android binaries built before this module existed. */
export const isLocalAppsSupported = LocalApps !== null;

function stripFileScheme(uri: string) {
  return uri.startsWith("file://") ? uri.slice("file://".length) : uri;
}

let serverPromise: Promise<AppServerInfo | null> | null = null;

/**
 * Starts the loopback server that hosts `<workspace>/apps` and returns its
 * origin. Process-wide: the native server is a daemon, so a second call reuses
 * the same URL (and therefore the same localStorage origin). A failed start is
 * not cached, so a later attempt can retry.
 */
export async function ensureAppServer(
  workspaceDirectoryUri: string,
): Promise<AppServerInfo | null> {
  if (!LocalApps) return null;
  if (!serverPromise) {
    const attempt = LocalApps.startServer(stripFileScheme(workspaceDirectoryUri))
      .then((info) =>
        info && typeof info.baseUrl === "string" && info.baseUrl.length > 0
          ? info
          : null)
      .catch((error) => {
        console.warn(
          `[local-apps] could not start the app server: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
        return null;
      });

    serverPromise = attempt;
    // A null result is not cached: the next caller may retry.
    void attempt.then((info) => {
      if (!info && serverPromise === attempt) serverPromise = null;
    });
  }

  return serverPromise;
}

/** Test-only reset for the process-wide cache. */
export function resetAppServerForTests() {
  serverPromise = null;
}

export function appEntryUrl(baseUrl: string, appId: string) {
  return `${baseUrl}/${encodeURIComponent(appId)}/index.html`;
}

export async function isAppShortcutSupported(): Promise<boolean> {
  if (!LocalApps) return false;

  try {
    return (await LocalApps.isPinSupported()) === true;
  } catch {
    return false;
  }
}

/** Status returned by the native pin request. `error:` carries native detail. */
export type ShortcutPinStatus = string;

/** Human explanation for a failed pin request, shown in the UI. */
export function describePinFailure(status: ShortcutPinStatus): string {
  if (status === "unsupported") {
    return "This launcher does not allow apps to request pinned shortcuts.";
  }

  if (status === "refused") {
    return "The launcher did not add the icon. Try again, or open the app from the Apps tab.";
  }

  return `The launcher rejected the shortcut request (${status.replace(
    /^error:/,
    "",
  )}).`;
}

/**
 * Asks the launcher to pin a home-screen shortcut. Android shows its own
 * confirmation dialog, exactly like Chrome's "Add to Home screen". Returns a
 * status string: `ok`, `unsupported`, `refused`, or `error:...`.
 */
export async function pinAppShortcut(input: {
  appId: string;
  color: string;
  emoji: string;
  label: string;
  workspaceDir: string;
}): Promise<ShortcutPinStatus> {
  if (!LocalApps) return "unsupported";

  try {
    const status = await LocalApps.pinShortcut(
      input.appId,
      input.label,
      input.emoji,
      input.color,
      stripFileScheme(input.workspaceDir),
    );

    return typeof status === "string" && status ? status : "refused";
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`[local-apps] could not pin ${input.appId}: ${message}`);
    return `error:${message}`;
  }
}

export async function removeAppShortcut(appId: string): Promise<void> {
  if (!LocalApps) return;

  try {
    await LocalApps.removeShortcut(appId);
  } catch (error) {
    console.warn(
      `[local-apps] could not remove the shortcut for ${appId}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
}

/**
 * Opens the app in its own native window/task, as if it were installed from a
 * store. Returns false when the native activity is unavailable, so callers can
 * fall back to the in-app viewer.
 */
export async function launchApp(
  appId: string,
  workspaceDir: string,
): Promise<boolean> {
  if (!LocalApps) return false;

  try {
    return (await LocalApps.launchApp(
      appId,
      stripFileScheme(workspaceDir),
    )) === true;
  } catch (error) {
    console.warn(
      `[local-apps] could not launch ${appId}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    return false;
  }
}
