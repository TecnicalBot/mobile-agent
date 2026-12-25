import { useRouter } from "expo-router";
import { Plus } from "lucide-react-native";
import { useEffect, useMemo, useState } from "react";
import { Text, View } from "react-native";

import { McpScreenHeader } from "@/components/settings/mcp/screen-header";
import { ComposioConnectDrawer } from "@/components/settings/mcp/composio-connect-drawer";
import { McpServerForm } from "@/components/settings/mcp/mcp-server-form";
import { Container } from "@/components/shared/container";
import { SearchBox } from "@/components/shared/search-box";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Drawer, DrawerContent } from "@/components/ui/drawer";
import { Separator } from "@/components/ui/separator";
import { useConfig } from "@/hooks/use-config";
import { useTheme } from "@/hooks/use-theme";
import {
  fetchMcpServerCatalogCached,
  type McpServerPreset,
} from "@/modules/mcp/catalog";
import { isMcpOAuthCanceledError } from "@/modules/mcp/oauth";
import { isComposioMcpUrl } from "@/modules/mcp/composio";

function normalizeMcpUrl(value: string) {
  try {
    const url = new URL(value);
    url.hash = "";
    return url.href.replace(/\/$/, "");
  } catch {
    return value.trim().replace(/\/$/, "");
  }
}

export default function McpCatalogScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { createMcpServerOAuth, mcpServers } = useConfig();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogPresets, setCatalogPresets] = useState<McpServerPreset[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [composioPreset, setComposioPreset] = useState<McpServerPreset | null>(null);
  const [setupPresetId, setSetupPresetId] = useState<string | null>(null);
  const [setupDrawerOpen, setSetupDrawerOpen] = useState(false);
  const [query, setQuery] = useState("");

  const filteredPresets = useMemo(() => {
    const needle = query.trim().toLowerCase();

    if (!needle) {
      return catalogPresets;
    }

    return catalogPresets.filter(
      (preset) =>
        preset.label.toLowerCase().includes(needle) ||
        preset.description.toLowerCase().includes(needle),
    );
  }, [catalogPresets, query]);

  const loadCatalog = async (signal?: AbortSignal) => {
    setCatalogLoading(true);
    setCatalogError(null);

    try {
      const result = await fetchMcpServerCatalogCached(signal);
      setCatalogPresets(result.presets);
    } catch (catalogLoadError) {
      if (signal?.aborted) return;
      setCatalogError(
        catalogLoadError instanceof Error
          ? catalogLoadError.message
          : "Could not load MCP connections.",
      );
    } finally {
      if (!signal?.aborted) setCatalogLoading(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    loadCatalog(controller.signal).catch(console.error);
    return () => controller.abort();
  }, []);

  const connectPreset = async (preset: McpServerPreset) => {
    if (preset.authMode !== "oauth") {
      setSetupPresetId(preset.id);
      setSetupDrawerOpen(true);
      return;
    }

    setBusyKey(preset.id);
    setError(null);

    try {
      await createMcpServerOAuth({
        enabled: true,
        label: preset.label,
        oauthAllowedAuthOrigin: preset.oauthAllowedAuthOrigin,
        oauthAuthorizationUrl: preset.oauthAuthorizationUrl,
        oauthClientId: preset.oauthClientId,
        oauthMode: preset.oauthMode,
        oauthScopes: preset.oauthScopes,
        oauthTokenUrl: preset.oauthTokenUrl,
        transport: preset.transport,
        url: preset.url,
      });

      setComposioPreset(null);
      router.dismissTo("/settings/mcp/connected");
    } catch (connectError) {
      if (isMcpOAuthCanceledError(connectError)) return;
      setError(
        connectError instanceof Error
          ? connectError.message
          : "Could not connect the MCP server.",
      );
    } finally {
      setBusyKey(null);
    }
  };

  const openCustomSetup = () => {
    setSetupPresetId(null);
    setSetupDrawerOpen(true);
  };

  return (
    <Container
      scroll
      contentClassName="gap-sp-4 py-sp-4"
      includeBottomTabInset={false}
    >
      <McpScreenHeader
        action={
          <Button
            className="ml-auto"
            leftIcon={<Plus color={theme.text} size={16} />}
            onPress={openCustomSetup}
            size="sm"
            variant="outline"
          >
            Add custom
          </Button>
        }
        title="MCP servers"
      />

      {catalogPresets.length > 0 ? (
        <>
          <SearchBox
            onChangeText={setQuery}
            placeholder="Search MCP servers"
            value={query}
          />
          {filteredPresets.length > 0 ? (
            <Card className="overflow-hidden">
              {filteredPresets.map((preset, index) => {
                const connected = mcpServers.some(
                  (server) =>
                    normalizeMcpUrl(server.url) === normalizeMcpUrl(preset.url),
                );

                return (
                  <View key={preset.id}>
                    {index > 0 ? <Separator /> : null}
                    <PresetRow
                      busy={busyKey === preset.id}
                      connected={connected}
                      disabled={busyKey !== null}
                      onPress={() => {
                        setError(null);
                        if (isComposioMcpUrl(preset.url)) {
                          setComposioPreset(preset);
                        } else {
                          connectPreset(preset).catch(console.error);
                        }
                      }}
                      preset={preset}
                    />
                  </View>
                );
              })}
            </Card>
          ) : (
            <Card className="px-sp-4 py-sp-4">
              <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
                {`No MCP servers match "${query}".`}
              </Text>
            </Card>
          )}
        </>
      ) : catalogLoading ? (
        <Card className="px-sp-4 py-sp-4">
          <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
            Loading preconfigured MCP servers…
          </Text>
        </Card>
      ) : (
        <Card className="px-sp-4 py-sp-4">
          <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
            No preconfigured MCP servers found. Use Add custom above to connect
            your own.
          </Text>
        </Card>
      )}

      {catalogError ? (
        <Text className="font-sans text-sm text-destructive dark:text-destructive-dark">
          {catalogError}
        </Text>
      ) : null}
      {error ? (
        <Text className="font-sans text-sm text-destructive dark:text-destructive-dark">
          {error}
        </Text>
      ) : null}

      <ComposioConnectDrawer
        busy={busyKey !== null}
        error={error}
        onConnect={() => {
          if (composioPreset) {
            connectPreset(composioPreset).catch(console.error);
          }
        }}
        onOpenChange={(open) => {
          if (!open) setComposioPreset(null);
        }}
        open={composioPreset !== null}
      />

      <Drawer onOpenChange={setSetupDrawerOpen} open={setupDrawerOpen}>
        <DrawerContent contentClassName="overflow-hidden" showCloseButton showHandle>
          <McpServerForm
            key={setupPresetId ?? "custom"}
            onSaved={() => {
              setSetupDrawerOpen(false);
              router.dismissTo("/settings/mcp/connected");
            }}
            presetId={setupPresetId ?? undefined}
            title="Set up MCP server"
          />
        </DrawerContent>
      </Drawer>
    </Container>
  );
}

function PresetRow({
  busy,
  connected,
  disabled,
  onPress,
  preset,
}: {
  busy: boolean;
  connected: boolean;
  disabled: boolean;
  onPress: () => void;
  preset: McpServerPreset;
}) {
  return (
    <View className="flex-row items-center gap-sp-3 px-sp-4 py-sp-4">
      <View className="min-w-0 flex-1 gap-1">
        <View className="flex-row items-center gap-sp-2">
          <Text className="font-sans text-base font-semibold text-foreground dark:text-foreground-dark">
            {preset.label}
          </Text>
          {preset.oauthMode === "proxy" ? (
            <Badge textClassName="text-xs" variant="secondary">
              Managed
            </Badge>
          ) : null}
        </View>
        <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
          {preset.description}
        </Text>
      </View>
      <Button
        disabled={connected || disabled}
        loading={busy}
        onPress={onPress}
        size="sm"
        variant={connected ? "secondary" : "outline"}
      >
        {connected ? "Added" : "Set up"}
      </Button>
    </View>
  );
}
