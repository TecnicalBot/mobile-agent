import { Alert, Linking } from "react-native";
import * as WebBrowser from "expo-web-browser";
import { router } from "expo-router";

export const ALLOWED_LINK_PROTOCOLS = new Set([
  "app:",
  "http:",
  "https:",
  "mailto:",
  "tel:",
]);

export function getLinkProtocol(url: string): string | null {
  return /^([a-z][a-z\d+.-]*):/i.exec(url)?.[1]?.toLowerCase() ?? null;
}

/** `app://notes` and `app://apps/notes` both open the installed app. */
function parseAppLink(url: string): string | null {
  const match = /^app:\/\/(?:apps\/)?([a-z0-9][a-z0-9-]{0,63})(?:[/?#]|$)/i.exec(
    url.trim(),
  );

  return match?.[1]?.toLowerCase() ?? null;
}

/**
 * Opens a link in an in-app browser. http(s) links go through Chrome Custom
 * Tabs / SFSafariViewController — the same mechanism Instagram and X use —
 * instead of handing off to the system browser. email and tel: stay on the
 * external path because they have no in-app rendering.
 */
export async function openExternalLink(url: string) {
  const protocol = getLinkProtocol(url);

  if (protocol === "app") {
    const appId = parseAppLink(url);

    if (!appId) {
      Alert.alert("Unable to open app", "This app link is not valid.");
      return;
    }

    // Prefer the standalone native window, exactly like the pinned icon.
    try {
      const [{ isLocalAppsSupported, launchApp }, { getWorkspaceDirectory }] =
        await Promise.all([
          import("local-apps"),
          import("@/core/services/workspace-file-service"),
        ]);

      if (
        isLocalAppsSupported &&
        (await launchApp(appId, getWorkspaceDirectory().uri))
      ) {
        return;
      }
    } catch {
      // Fall back to the in-app viewer below.
    }

    router.push(`/apps/${appId}` as never);
    return;
  }

  if (!protocol || !ALLOWED_LINK_PROTOCOLS.has(`${protocol}:`)) {
    Alert.alert("Unable to open link", "This link type is not supported.");
    return;
  }

  try {
    if (protocol === "http" || protocol === "https") {
      try {
        await WebBrowser.openBrowserAsync(url);
        return;
      } catch {
        // Chrome Custom Tabs unavailable (or no browser activity answer) on
        // this device — fall back to whatever the OS has registered.
        await Linking.openURL(url);
        return;
      }
    }

    await Linking.openURL(url);
  } catch (error) {
    Alert.alert(
      "Unable to open link",
      error instanceof Error ? error.message : "No app could open this link.",
    );
  }
}