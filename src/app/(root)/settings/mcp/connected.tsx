import { Redirect, useRouter } from "expo-router";
import { Plus } from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { McpScreenHeader } from "@/components/settings/mcp/screen-header";
import { ComposioConnectDrawer } from "@/components/settings/mcp/composio-connect-drawer";
import { McpServerRow } from "@/components/settings/mcp/server-row";
import { McpServerForm } from "@/components/settings/mcp/mcp-server-form";
import { Container } from "@/components/shared/container";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Drawer, DrawerContent } from "@/components/ui/drawer";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { useAppState } from "@/hooks/use-app-state";
import { useConfig } from "@/hooks/use-config";
import { useTheme } from "@/hooks/use-theme";
import { isMcpOAuthCanceledError } from "@/modules/mcp/oauth";
import { isComposioMcpUrl } from "@/modules/mcp/composio";

export default function ConnectedMcpServersScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { ready } = useAppState();
  const {
    clearMcpServerCredentials,
    connectMcpServerOAuth,
    deleteMcpServer,
    mcpServers,
    testMcpServer,
    updateMcpServer,
  } = useConfig();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [setupDrawerOpen, setSetupDrawerOpen] = useState(false);
  const [editServerId, setEditServerId] = useState<string | null>(null);
  const [composioServerId, setComposioServerId] = useState<string | null>(null);

  const runAction = async (key: string, action: () => Promise<void>) => {
    setBusyKey(key);
    setError(null);

    try {
      await action();
      return true;
    } catch (actionError) {
      if (isMcpOAuthCanceledError(actionError)) return false;
      setError(
        actionError instanceof Error
          ? actionError.message
          : "MCP action failed.",
      );
      return false;
    } finally {
      setBusyKey(null);
    }
  };

  if (ready && mcpServers.length === 0) {
    return <Redirect href={"/settings/mcp/list" as never} />;
  }

  const openAddCustom = () => {
    setEditServerId(null);
    setSetupDrawerOpen(true);
  };

  const openEdit = (serverId: string) => {
    setEditServerId(serverId);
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
            onPress={openAddCustom}
            size="sm"
            variant="outline"
          >
            Add custom
          </Button>
        }
        title="MCP servers"
      />

      {!ready ? (
        <Card
          accessibilityLabel="Loading connected servers"
          className="gap-sp-3 px-sp-4 py-sp-4"
        >
          {[0, 1, 2].map((item) => (
            <View key={item} className="flex-row items-center gap-sp-3">
              <Skeleton className="h-9 w-9 rounded-full" />
              <View className="flex-1 gap-sp-2">
                <Skeleton className="h-3 w-2/5" />
                <Skeleton className="h-3 w-3/5" />
              </View>
            </View>
          ))}
        </Card>
      ) : (
        <>
          <Card className="overflow-hidden">
            {mcpServers.map((server, index) => (
              <View key={server.id}>
                <McpServerRow
                  busyKey={busyKey}
                  onClearCredentials={() =>
                    runAction(`clear:${server.id}`, async () => {
                      await clearMcpServerCredentials(server.id);
                    })
                  }
                  onConnectOAuth={() => {
                    if (isComposioMcpUrl(server.url)) {
                      setError(null);
                      setComposioServerId(server.id);
                    } else {
                      void runAction(`oauth:${server.id}`, async () => {
                        await connectMcpServerOAuth(server.id);
                      });
                    }
                  }}
                  onDelete={() =>
                    runAction(`delete:${server.id}`, async () => {
                      await deleteMcpServer(server.id);
                    })
                  }
                  onEdit={() => openEdit(server.id)}
                  onTest={() =>
                    runAction(`test:${server.id}`, async () => {
                      await testMcpServer(server.id);
                    })
                  }
                  onToggle={(enabled) =>
                    runAction(`toggle:${server.id}`, async () => {
                      await updateMcpServer(server.id, { enabled });
                    })
                  }
                  server={server}
                />
                {index < mcpServers.length - 1 ? <Separator /> : null}
              </View>
            ))}
          </Card>
          <Button
            leftIcon={<Plus color={theme.text} size={16} />}
            onPress={() => router.push("/settings/mcp/list" as never)}
            variant="outline"
          >
            Add more
          </Button>
        </>
      )}

      {error ? (
        <Text className="font-sans text-sm text-destructive dark:text-destructive-dark">
          {error}
        </Text>
      ) : null}

      <ComposioConnectDrawer
        busy={busyKey !== null}
        error={error}
        onConnect={() => {
          if (!composioServerId) return;
          const serverId = composioServerId;
          void runAction(`oauth:${serverId}`, async () => {
            await connectMcpServerOAuth(serverId);
          }).then((connected) => {
            if (connected) setComposioServerId(null);
          });
        }}
        onOpenChange={(open) => {
          if (!open) setComposioServerId(null);
        }}
        open={composioServerId !== null}
      />

      <Drawer onOpenChange={setSetupDrawerOpen} open={setupDrawerOpen}>
        <DrawerContent showCloseButton showHandle>
          <McpServerForm
            key={editServerId ?? "custom"}
            onSaved={() => setSetupDrawerOpen(false)}
            serverId={editServerId ?? undefined}
            title={editServerId ? "Edit MCP server" : "Add MCP server"}
          />
        </DrawerContent>
      </Drawer>
    </Container>
  );
}
