import { useLocalSearchParams, useRouter } from "expo-router";
import {
  ChevronLeft,
  Pin,
  RefreshCw,
  Trash2,
  TriangleAlert,
} from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Linking,
  Text,
  View,
} from "react-native";
import { WebView } from "react-native-webview";
import type { WebViewNavigation } from "react-native-webview";

import { Container } from "@/components/shared/container";
import { Button } from "@/components/ui/button";
import { getWorkspaceDirectory } from "@/core/services/workspace-file-service";
import { useTheme } from "@/hooks/use-theme";
import {
  deleteApp,
  readApp,
  setAppPinned,
} from "@/modules/apps/app-files";
import type { InstalledApp } from "@/modules/apps/app-manifest";
import {
  appEntryUrl,
  describePinFailure,
  ensureAppServer,
  isAppShortcutSupported,
  isLocalAppsSupported,
  pinAppShortcut,
  removeAppShortcut,
} from "local-apps";

export default function AppViewerScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  const appId = typeof params.id === "string" ? params.id : "";
  const router = useRouter();
  const theme = useTheme();
  const webRef = useRef<WebView>(null);
  const [app, setApp] = useState<InstalledApp | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [origin, setOrigin] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [canGoBack, setCanGoBack] = useState(false);
  const [pinning, setPinning] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      setLoading(true);
      setError(null);
      setUrl(null);
      setOrigin(null);

      if (!appId) {
        setError("This app link is missing an id.");
        setLoading(false);
        return;
      }

      let installed: InstalledApp | null = null;
      try {
        installed = readApp(appId);
      } catch {
        installed = null;
      }

      if (!installed) {
        setError("This app is no longer installed.");
        setLoading(false);
        return;
      }

      setApp(installed);

      if (!isLocalAppsSupported) {
        setError(
          "Apps need the latest Android build of Mobile Agent. Rebuild the app to install the local app runtime.",
        );
        setLoading(false);
        return;
      }

      const server = await ensureAppServer(getWorkspaceDirectory().uri);

      if (!server) {
        setError("Could not start the local app server on this device.");
        setLoading(false);
        return;
      }

      if (cancelled) return;

      setOrigin(server.baseUrl);
      setUrl(appEntryUrl(server.baseUrl, installed.id));
      setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [appId, reloadKey]);

  useEffect(() => {
    if (!canGoBack) return;

    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        webRef.current?.goBack();
        return true;
      },
    );

    return () => subscription.remove();
  }, [canGoBack]);

  const handleRequest = useCallback(
    (request: WebViewNavigation) => {
      const target = request.url;

      if (!target) return true;
      if (
        target.startsWith("about:") ||
        target.startsWith("data:") ||
        target.startsWith("blob:")
      ) {
        return true;
      }
      if (origin && target.startsWith(origin)) return true;

      if (/^https?:/i.test(target)) {
        void Linking.openURL(target).catch(() => {
          Alert.alert("Unable to open link", "No app could open this link.");
        });
        return false;
      }

      return false;
    },
    [origin],
  );

  const pinToHome = useCallback(async () => {
    if (!app) return;

    setPinning(true);
    try {
      if (app.pinned) {
        await removeAppShortcut(app.id);
        setApp(setAppPinned(app.id, false) ?? app);
        return;
      }

      if (!(await isAppShortcutSupported())) {
        Alert.alert(
          "Home screen not supported",
          "This launcher does not allow apps to request pinned shortcuts.",
        );
        return;
      }

      const status = await pinAppShortcut({
        appId: app.id,
        color: app.themeColor,
        emoji: app.icon,
        label: app.name,
        workspaceDir: getWorkspaceDirectory().uri,
      });

      if (status !== "ok") {
        Alert.alert("Could not pin app", describePinFailure(status));
        return;
      }

      setApp(setAppPinned(app.id, true) ?? app);
    } finally {
      setPinning(false);
    }
  }, [app]);

  const uninstall = useCallback(() => {
    if (!app) return;

    Alert.alert(
      `Uninstall ${app.name}?`,
      "This deletes the app's files and its home-screen shortcut.",
      [
        { style: "cancel", text: "Cancel" },
        {
          style: "destructive",
          text: "Uninstall",
          onPress: () => {
            void (async () => {
              deleteApp(app.id);
              await removeAppShortcut(app.id);
              router.back();
            })();
          },
        },
      ],
    );
  }, [app, router]);

  return (
    <Container
      contentClassName="px-0"
      contentStyle={{ paddingBottom: 0 }}
      includeBottomTabInset={false}
    >
      <View className="flex-row items-center gap-sp-2 px-sp-4 py-sp-2">
        <Button
          leftIcon={<ChevronLeft color={theme.text} size={16} />}
          onPress={() => {
            if (canGoBack) {
              webRef.current?.goBack();
            } else {
              router.back();
            }
          }}
          size="icon-xs"
          variant="ghost"
        />
        {app ? (
          <View
            className="h-8 w-8 items-center justify-center rounded-lg"
            style={{ backgroundColor: app.themeColor }}
          >
            <Text style={{ fontSize: 16 }}>{app.icon}</Text>
          </View>
        ) : null}
        <Text
          className="min-w-0 flex-1 font-sans text-base font-semibold text-foreground dark:text-foreground-dark"
          numberOfLines={1}
        >
          {app?.name ?? "App"}
        </Text>
        <Button
          disabled={!url || loading}
          leftIcon={<RefreshCw color={theme.text} size={16} />}
          onPress={() => setReloadKey((key) => key + 1)}
          size="icon-xs"
          variant="ghost"
        />
        <Button
          disabled={!app || pinning}
          leftIcon={<Pin color={app?.pinned ? theme.textSecondary : theme.text} size={16} />}
          onPress={() => void pinToHome()}
          size="icon-xs"
          variant="ghost"
        />
        <Button
          disabled={!app}
          leftIcon={<Trash2 color={theme.destructive} size={16} />}
          onPress={uninstall}
          size="icon-xs"
          variant="ghost"
        />
      </View>

      {error ? (
        <View className="flex-1 items-center justify-center gap-sp-3 px-sp-5">
          <View
            className="h-12 w-12 items-center justify-center rounded-2xl"
            style={{ backgroundColor: theme.backgroundElement }}
          >
            <TriangleAlert color={theme.textSecondary} size={22} />
          </View>
          <Text className="text-center font-sans text-base font-medium text-foreground dark:text-foreground-dark">
            Could not open this app
          </Text>
          <Text className="text-center font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
            {error}
          </Text>
          <Button onPress={() => setReloadKey((key) => key + 1)} size="sm" variant="outline">
            Try again
          </Button>
        </View>
      ) : url ? (
        <View className="flex-1 overflow-hidden">
          <WebView
            ref={webRef}
            allowFileAccess={false}
            allowFileAccessFromFileURLs={false}
            allowUniversalAccessFromFileURLs={false}
            cacheEnabled
            domStorageEnabled
            javaScriptCanOpenWindowsAutomatically={false}
            javaScriptEnabled
            mixedContentMode="never"
            onError={(event) => {
              setError(
                event.nativeEvent.description ||
                  "The app failed to load.",
              );
            }}
            onHttpError={(event) => {
              setError(
                `The app returned HTTP ${event.nativeEvent.statusCode}.`,
              );
            }}
            onNavigationStateChange={(navigation) =>
              setCanGoBack(navigation.canGoBack)
            }
            onShouldStartLoadWithRequest={handleRequest}
            originWhitelist={["*"]}
            setSupportMultipleWindows={false}
            source={{ uri: url }}
            startInLoadingState
            style={{ flex: 1, backgroundColor: app?.backgroundColor ?? "#FFFFFF" }}
            renderLoading={() => (
              <View
                className="absolute inset-0 items-center justify-center"
                style={{ backgroundColor: app?.backgroundColor ?? "#FFFFFF" }}
              >
                <ActivityIndicator color={theme.textSecondary} size="small" />
              </View>
            )}
          />
        </View>
      ) : (
        <View className="flex-1 items-center justify-center gap-sp-3">
          <ActivityIndicator color={theme.textSecondary} size="small" />
          <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
            Starting the local app runtime…
          </Text>
        </View>
      )}
    </Container>
  );
}
