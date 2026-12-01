import { useFocusEffect, useRouter } from "expo-router";
import { AppWindow, ChevronLeft, RefreshCw, Sparkles } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Pressable, Text, View } from "react-native";

import { Container } from "@/components/shared/container";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getWorkspaceDirectory } from "@/core/services/workspace-file-service";
import { cn } from "@/core/utils";
import { useTheme } from "@/hooks/use-theme";
import {
  deleteApp,
  listApps,
  setAppPinned,
  subscribeToAppChanges,
} from "@/modules/apps/app-files";
import type { InstalledApp } from "@/modules/apps/app-manifest";
import {
  describePinFailure,
  isAppShortcutSupported,
  isLocalAppsSupported,
  launchApp,
  pinAppShortcut,
  removeAppShortcut,
} from "local-apps";

export default function AppsScreen() {
  const router = useRouter();
  const theme = useTheme();
  const [apps, setApps] = useState<InstalledApp[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const refresh = useCallback(() => {
    try {
      setApps(listApps());
      setError(null);
    } catch (refreshError) {
      setError(
        refreshError instanceof Error
          ? refreshError.message
          : "Could not read installed apps.",
      );
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );

  useEffect(() => subscribeToAppChanges(refresh), [refresh]);

  const openApp = useCallback(
    async (app: InstalledApp) => {
      if (isLocalAppsSupported) {
        try {
          const opened = await launchApp(
            app.id,
            getWorkspaceDirectory().uri,
          );
          if (opened) return;
        } catch {
          // Fall through to the in-app viewer.
        }
      }

      router.push(`/apps/${app.id}` as never);
    },
    [router],
  );

  const pinApp = useCallback(
    async (app: InstalledApp) => {
      if (app.pinned) {
        setBusyId(app.id);
        try {
          await removeAppShortcut(app.id);
          setAppPinned(app.id, false);
          refresh();
        } finally {
          setBusyId(null);
        }
        return;
      }

      setBusyId(app.id);
      try {
        if (!(await isAppShortcutSupported())) {
          Alert.alert(
            "Home screen not supported",
            "This launcher does not allow apps to request pinned shortcuts. You can still open the app from the Apps tab.",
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

        setAppPinned(app.id, true);
        refresh();
      } finally {
        setBusyId(null);
      }
    },
    [refresh],
  );

  const uninstall = useCallback(
    (app: InstalledApp) => {
      Alert.alert(
        `Uninstall ${app.name}?`,
        "This deletes the app's files and its home-screen shortcut. The agent can rebuild it later.",
        [
          { style: "cancel", text: "Cancel" },
          {
            style: "destructive",
            text: "Uninstall",
            onPress: () => {
              setBusyId(app.id);
              void (async () => {
                try {
                  deleteApp(app.id);
                  await removeAppShortcut(app.id);
                  refresh();
                } catch (uninstallError) {
                  Alert.alert(
                    "Could not uninstall",
                    uninstallError instanceof Error
                      ? uninstallError.message
                      : "Unknown error",
                  );
                } finally {
                  setBusyId(null);
                }
              })();
            },
          },
        ],
      );
    },
    [refresh],
  );

  const showActions = useCallback(
    (app: InstalledApp) => {
      Alert.alert(app.name, app.description ?? undefined, [
        {
          text: "Preview inside Mobile Agent",
          onPress: () => router.push(`/apps/${app.id}` as never),
        },
        {
          text: app.pinned ? "Remove from home screen" : "Add to home screen",
          onPress: () => void pinApp(app),
        },
        {
          style: "destructive",
          text: "Uninstall",
          onPress: () => uninstall(app),
        },
      ]);
    },
    [pinApp, router, uninstall],
  );

  return (
    <Container
      scroll
      contentClassName="gap-sp-4 py-sp-4"
      includeBottomTabInset={false}
    >
      <View className="flex-row items-center gap-sp-2">
        <Button
          leftIcon={<ChevronLeft color={theme.text} size={16} />}
          onPress={() => router.back()}
          size="icon-xs"
          variant="ghost"
        />
        <View className="min-w-0 flex-1">
          <Text className="font-sans text-xl font-semibold text-foreground dark:text-foreground-dark">
            Apps
          </Text>
          <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
            {apps.length === 0
              ? "Built by the agent, installed on this phone"
              : `${apps.length} installed · tap to open, hold for options`}
          </Text>
        </View>
        <Button
          leftIcon={<RefreshCw color={theme.text} size={16} />}
          onPress={refresh}
          size="icon-xs"
          variant="ghost"
        />
      </View>

      {error ? (
        <Card className="border-destructive p-sp-4">
          <Text className="font-sans text-sm text-destructive">{error}</Text>
        </Card>
      ) : null}

      {apps.length === 0 ? (
        <Card className="items-center gap-sp-3 px-sp-5 py-sp-6">
          <View
            className="h-14 w-14 items-center justify-center rounded-2xl"
            style={{ backgroundColor: theme.backgroundElement }}
          >
            <AppWindow color={theme.textSecondary} size={26} />
          </View>
          <View className="items-center gap-sp-1">
            <Text className="text-center font-sans text-base font-medium text-foreground dark:text-foreground-dark">
              No apps installed yet
            </Text>
            <Text className="text-center font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
              Ask the agent to build one. It writes a small web app that runs
              offline, keeps its own data, and can be pinned to your home screen.
            </Text>
          </View>
          <View
            className="w-full gap-sp-1 rounded-ui p-sp-3"
            style={{ backgroundColor: theme.backgroundElement }}
          >
            <View className="flex-row items-center gap-sp-2">
              <Sparkles color={theme.textSecondary} size={14} />
              <Text className="font-sans text-xs font-medium text-muted-foreground dark:text-muted-foreground-dark">
                Try asking
              </Text>
            </View>
            <Text className="font-sans text-sm text-foreground dark:text-foreground-dark">
              “Build me a workout tracker app with local storage and a weekly
              streak.”
            </Text>
          </View>
          <Button
            onPress={() => {
              router.dismissTo("/");
            }}
            size="sm"
            variant="outline"
          >
            Back to chat
          </Button>
        </Card>
      ) : (
        <View className="flex-row flex-wrap justify-between gap-y-sp-3">
          {apps.map((app) => (
            <AppCard
              app={app}
              busy={busyId === app.id}
              key={app.id}
              onLongPress={() => showActions(app)}
              onPress={() => void openApp(app)}
            />
          ))}
        </View>
      )}

      {apps.length > 0 ? (
        <Card className="gap-sp-1 p-sp-4">
          <Text className="font-sans text-sm font-medium text-foreground dark:text-foreground-dark">
            How installs work
          </Text>
          <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
            Tapping an app opens it in its own window, like a normal mobile app.
            Hold an app and choose “Add to home screen” to pin a launcher icon
            that opens it directly — no store, no server, no APK.
          </Text>
        </Card>
      ) : null}
    </Container>
  );
}

function AppCard({
  app,
  busy,
  onLongPress,
  onPress,
}: {
  app: InstalledApp;
  busy: boolean;
  onLongPress: () => void;
  onPress: () => void;
}) {
  // Android can fire onPress right after onLongPress; ignore that release so
  // opening the action sheet does not also navigate into the app.
  const longPressAt = useRef(0);

  return (
    <Pressable
      className={cn("overflow-hidden", busy && "opacity-50")}
      disabled={busy}
      onLongPress={() => {
        longPressAt.current = Date.now();
        onLongPress();
      }}
      onPress={() => {
        if (Date.now() - longPressAt.current < 800) return;
        onPress();
      }}
      style={({ pressed }) => [
        { width: "48%" },
        pressed ? { opacity: 0.82 } : null,
      ]}
    >
      <Card className="overflow-hidden">
        <View
          className="h-24 items-center justify-center"
          style={{ backgroundColor: app.themeColor }}
        >
          <Text style={{ fontSize: 38 }}>{app.icon}</Text>
        </View>
        <View className="gap-sp-1 p-sp-3">
          <Text
            className="font-sans text-sm font-medium text-foreground dark:text-foreground-dark"
            numberOfLines={1}
          >
            {app.name}
          </Text>
          <Text
            className="font-sans text-xs text-muted-foreground dark:text-muted-foreground-dark"
            numberOfLines={2}
          >
            {app.description ?? `v${app.version}`}
          </Text>
          {app.pinned ? (
            <Text className="font-sans text-[10px] uppercase tracking-wide text-muted-foreground dark:text-muted-foreground-dark">
              On home screen
            </Text>
          ) : null}
        </View>
      </Card>
    </Pressable>
  );
}
