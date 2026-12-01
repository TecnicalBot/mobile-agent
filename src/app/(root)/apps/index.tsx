import { useFocusEffect, useRouter } from "expo-router";
import { ChevronLeft, Pin, PinOff, Trash2 } from "lucide-react-native";
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { ActivityIndicator, Alert, Pressable, Text, View } from "react-native";

import { Container } from "@/components/shared/container";
import { SearchBox } from "@/components/shared/search-box";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { getWorkspaceDirectory } from "@/core/services/workspace-file-service";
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
  const [query, setQuery] = useState("");
  const [pinningId, setPinningId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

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

  const filteredApps = useMemo(() => {
    const needle = query.trim().toLowerCase();

    if (!needle) return apps;

    return apps.filter((app) =>
      [app.name, app.description ?? "", app.id].some((value) =>
        value.toLowerCase().includes(needle),
      ),
    );
  }, [apps, query]);

  const openApp = useCallback(
    async (app: InstalledApp) => {
      if (isLocalAppsSupported) {
        try {
          const opened = await launchApp(app.id, getWorkspaceDirectory().uri);
          if (opened) return;
        } catch {
          // Fall through to the in-app viewer.
        }
      }

      router.push(`/apps/${app.id}` as never);
    },
    [router],
  );

  const togglePin = useCallback(
    async (app: InstalledApp) => {
      setPinningId(app.id);
      try {
        if (app.pinned) {
          await removeAppShortcut(app.id);
          setAppPinned(app.id, false);
          refresh();
          return;
        }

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
        setPinningId(null);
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
              setDeletingId(app.id);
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
                  setDeletingId(null);
                }
              })();
            },
          },
        ],
      );
    },
    [refresh],
  );

  return (
    <Container contentClassName="gap-sp-4 py-sp-4" includeBottomTabInset={false}>
      <View className="flex-row items-center gap-sp-2">
        <Button
          leftIcon={<ChevronLeft color={theme.text} size={16} />}
          onPress={() => {
            if (router.canGoBack()) {
              router.back();
            } else {
              router.dismissTo("/");
            }
          }}
          size="icon-xs"
          variant="ghost"
        />
        <View className="min-w-0 flex-1">
          <Text className="font-sans text-xl font-semibold text-foreground dark:text-foreground-dark">
            Apps
          </Text>
          {apps.length > 0 ? (
            <Text className="font-sans text-xs text-muted-foreground dark:text-muted-foreground-dark">
              {apps.length} {apps.length === 1 ? "app" : "apps"} installed
            </Text>
          ) : null}
        </View>
      </View>

      <SearchBox
        accessibilityLabel="Search apps"
        autoCapitalize="none"
        autoCorrect={false}
        onChangeText={setQuery}
        placeholder="Search apps"
        value={query}
      />

      {error ? (
        <View className="gap-sp-3">
          <Text
            accessibilityRole="alert"
            className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark"
          >
            {error}
          </Text>
          <Button onPress={refresh} variant="secondary">
            Retry
          </Button>
        </View>
      ) : apps.length === 0 ? (
        <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
          No apps yet. Ask the agent in chat to build one — a tracker, calculator
          or small game. It runs offline, keeps its own data, and can be pinned
          to your home screen.
        </Text>
      ) : filteredApps.length === 0 ? (
        <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
          No apps match “{query.trim()}”.
        </Text>
      ) : (
        <Card className="overflow-hidden">
          {filteredApps.map((app, index) => (
            <Fragment key={app.id}>
              {index > 0 ? <Separator /> : null}
              <AppRow
                app={app}
                deleting={deletingId === app.id}
                onOpen={() => {
                  void openApp(app);
                }}
                onTogglePin={() => {
                  void togglePin(app);
                }}
                onUninstall={() => uninstall(app)}
                pinning={pinningId === app.id}
              />
            </Fragment>
          ))}
        </Card>
      )}
    </Container>
  );
}

function AppRow({
  app,
  deleting,
  onOpen,
  onTogglePin,
  onUninstall,
  pinning,
}: {
  app: InstalledApp;
  deleting: boolean;
  onOpen: () => void;
  onTogglePin: () => void;
  onUninstall: () => void;
  pinning: boolean;
}) {
  const theme = useTheme();
  const subtitle = [
    app.description?.trim() || `Version ${app.version}`,
    app.pinned ? "On home screen" : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <View className="flex-row items-center gap-sp-3 px-sp-4 py-sp-3">
      <Pressable
        accessibilityHint="Opens the app in its own window"
        accessibilityLabel={app.name}
        accessibilityRole="button"
        className="min-w-0 flex-1 flex-row items-center gap-sp-3"
        disabled={deleting || pinning}
        onPress={onOpen}
        style={({ pressed }) => (pressed ? { opacity: 0.72 } : null)}
      >
        <View
          className="h-12 w-12 shrink-0 items-center justify-center rounded-card"
          style={{ backgroundColor: app.themeColor }}
        >
          <Text style={{ fontSize: 24 }}>{app.icon}</Text>
        </View>
        <View className="min-w-0 flex-1 gap-1">
          <Text
            className="font-sans text-base text-foreground dark:text-foreground-dark"
            numberOfLines={1}
          >
            {app.name}
          </Text>
          <Text
            className="font-sans text-xs text-muted-foreground dark:text-muted-foreground-dark"
            numberOfLines={1}
          >
            {subtitle}
          </Text>
        </View>
      </Pressable>
      <RowAction
        accessibilityLabel={
          app.pinned
            ? `Remove ${app.name} from the home screen`
            : `Add ${app.name} to the home screen`
        }
        busy={pinning}
        icon={
          app.pinned ? (
            <PinOff color={theme.textSecondary} size={18} />
          ) : (
            <Pin color={theme.textSecondary} size={18} />
          )
        }
        onPress={onTogglePin}
      />
      <RowAction
        accessibilityLabel={`Uninstall ${app.name}`}
        busy={deleting}
        icon={<Trash2 color={theme.destructive} size={18} />}
        onPress={onUninstall}
      />
    </View>
  );
}

function RowAction({
  accessibilityLabel,
  busy,
  icon,
  onPress,
}: {
  accessibilityLabel: string;
  busy: boolean;
  icon: ReactNode;
  onPress: () => void;
}) {
  const theme = useTheme();

  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      disabled={busy}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => ({
        opacity: busy ? 0.45 : pressed ? 0.7 : 1,
      })}
    >
      {busy ? (
        <ActivityIndicator color={theme.textSecondary} size="small" />
      ) : (
        icon
      )}
    </Pressable>
  );
}
