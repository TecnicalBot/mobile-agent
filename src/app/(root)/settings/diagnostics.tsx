import * as Clipboard from "expo-clipboard";
import { useRouter } from "expo-router";
import { ChevronLeft, Copy, RefreshCw } from "lucide-react-native";
import { useCallback, useEffect, useState } from "react";
import { Text, View } from "react-native";

import { Container } from "@/components/shared/container";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { readChatRenderErrors } from "@/core/services/chat-diagnostics";
import { crashLogPath, readCrashLog } from "@/core/services/crash-log";
import { useTheme } from "@/hooks/use-theme";

/** Newest crash and render errors, shown so a report can copy them. */
const DISPLAY_ENTRY_LIMIT = 12;

function entries(body: string): string[] {
  return body
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function entrySummary(line: string): string {
  try {
    const parsed = JSON.parse(line) as {
      at?: unknown;
      kind?: unknown;
      message?: unknown;
      name?: unknown;
      context?: unknown;
    };
    const at = typeof parsed.at === "string" ? parsed.at : "";
    const label =
      typeof parsed.kind === "string"
        ? parsed.kind
        : typeof parsed.context === "string"
          ? parsed.context
          : "error";
    const name = typeof parsed.name === "string" ? `${parsed.name}: ` : "";
    const message =
      typeof parsed.message === "string" ? parsed.message : line;
    return `${at} · ${label} · ${name}${message}`;
  } catch {
    return line;
  }
}

export default function DiagnosticsScreen() {
  const router = useRouter();
  const theme = useTheme();
  const [crashLog, setCrashLog] = useState("");
  const [renderErrors, setRenderErrors] = useState("");
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const [crashes, renders] = await Promise.all([
      readCrashLog(),
      readChatRenderErrors(),
    ]);
    setCrashLog(crashes);
    setRenderErrors(renders);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!copied) return;
    const timeout = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timeout);
  }, [copied]);

  const crashEntries = entries(crashLog);
  const renderEntries = entries(renderErrors);

  const copyAll = async () => {
    const report = [
      `crash log: ${crashLogPath()}`,
      "",
      `=== JavaScript crashes (${crashEntries.length}) ===`,
      crashLog.trim() || "(none)",
      "",
      `=== Chat render errors (${renderEntries.length}) ===`,
      renderErrors.trim() || "(none)",
    ].join("\n");
    await Clipboard.setStringAsync(report);
    setCopied(true);
  };

  const sections = [
    {
      empty: "No JavaScript crash was recorded.",
      entries: crashEntries,
      title: "JavaScript crashes",
    },
    {
      empty: "No chat render error was recorded.",
      entries: renderEntries,
      title: "Chat render errors",
    },
  ];

  return (
    <Container
      scroll
      contentClassName="gap-sp-4 py-sp-4"
      includeBottomTabInset={false}
    >
      <View className="flex-row items-center gap-sp-2">
        <Button
          leftIcon={<ChevronLeft color={theme.text} size={16} />}
          onPress={() => router.dismissTo("/settings")}
          size="icon-xs"
          variant="ghost"
        />
        <View className="min-w-0 flex-1">
          <Text className="font-sans text-xl font-semibold text-foreground dark:text-foreground-dark">
            Diagnostics
          </Text>
          <Text className="font-sans text-xs text-muted-foreground dark:text-muted-foreground-dark">
            {crashEntries.length + renderEntries.length} recorded on this device
          </Text>
        </View>
        <Button
          leftIcon={<Copy color={theme.text} size={16} />}
          onPress={() => {
            copyAll().catch(console.error);
          }}
          size="sm"
          variant="outline"
        >
          {copied ? "Copied" : "Copy"}
        </Button>
      </View>

      <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
        Copy this report when a reply loses its trace or the app closes by
        itself. JavaScript errors caught by the app land here; native crashes
        such as out-of-memory or ANR only appear in Play Console or `adb
        logcat`.
      </Text>

      {sections.map((section) => (
        <Card className="overflow-hidden" key={section.title}>
          <View className="flex-row items-center gap-sp-2 px-sp-4 py-sp-3">
            <Text className="min-w-0 flex-1 font-sans text-base font-medium text-foreground dark:text-foreground-dark">
              {section.title}
            </Text>
            <Text className="font-sans text-xs text-muted-foreground dark:text-muted-foreground-dark">
              {section.entries.length}
            </Text>
            <Button
              leftIcon={<RefreshCw color={theme.textSecondary} size={14} />}
              onPress={() => {
                load().catch(console.error);
              }}
              size="icon-xs"
              variant="ghost"
            />
          </View>
          <Separator />
          {section.entries.length === 0 ? (
            <Text className="px-sp-4 py-sp-3 font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
              {loading ? "Loading…" : section.empty}
            </Text>
          ) : (
            <View className="gap-sp-2 px-sp-4 py-sp-3">
              {section.entries
                .slice(-DISPLAY_ENTRY_LIMIT)
                .reverse()
                .map((line, index) => (
                  <Text
                    className="font-mono text-xs text-foreground dark:text-foreground-dark"
                    key={`${index}:${line.slice(0, 48)}`}
                    selectable
                  >
                    {entrySummary(line)}
                  </Text>
                ))}
              {section.entries.length > DISPLAY_ENTRY_LIMIT ? (
                <Text className="font-sans text-xs text-muted-foreground dark:text-muted-foreground-dark">
                  Showing the newest {DISPLAY_ENTRY_LIMIT}. Copy includes all{" "}
                  {section.entries.length}.
                </Text>
              ) : null}
            </View>
          )}
        </Card>
      ))}
    </Container>
  );
}
