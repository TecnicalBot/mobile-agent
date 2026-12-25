import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { Text, View } from "react-native";

import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerBody,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import {
  COMPOSIO_PRIVACY_URL,
  COMPOSIO_TERMS_URL,
  COMPOSIO_TOOLKITS_URL,
} from "@/modules/mcp/composio";

export function ComposioConnectDrawer({
  busy,
  error,
  onConnect,
  onOpenChange,
  open,
}: {
  busy: boolean;
  error: string | null;
  onConnect: () => void;
  onOpenChange: (open: boolean) => void;
  open: boolean;
}) {
  const [linkError, setLinkError] = useState<string | null>(null);

  const openLink = async (url: string) => {
    setLinkError(null);
    try {
      await WebBrowser.openBrowserAsync(url);
    } catch {
      setLinkError("Could not open the page. Please try again.");
    }
  };

  return (
    <Drawer
      dismissible={!busy}
      onOpenChange={(nextOpen) => {
        if (busy) return;
        setLinkError(null);
        onOpenChange(nextOpen);
      }}
      open={open}
    >
      <DrawerContent showCloseButton={!busy} showHandle>
        <DrawerHeader>
          <DrawerTitle>Connect with Composio</DrawerTitle>
        </DrawerHeader>
        <DrawerBody contentContainerClassName="gap-sp-4 pb-sp-4">
          <Text className="font-sans text-base text-foreground dark:text-foreground-dark">
            Use Gmail, Slack, GitHub, Notion, Google Calendar, and other supported
            apps through one Composio MCP connection.
          </Text>
          <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
            Sign in to your own Composio account in the browser. Apps already
            connected to your Composio workspace may be available to the agent.
            Authorize additional apps individually when the agent provides a
            connection link.
          </Text>
          <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
            Composio manages app authentication and processes tool inputs and
            results. It may store this data under its privacy policy. Results
            also enter your chat and may be sent to your selected model provider.
          </Text>
          <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
            Permissions vary by app and can include reading, sending, editing,
            or deleting data. Review each app&apos;s consent screen before
            approving. Composio&apos;s usage limits and pricing apply.
          </Text>
          <View className="flex-row flex-wrap gap-sp-2">
            <Button
              disabled={busy}
              onPress={() => void openLink(COMPOSIO_PRIVACY_URL)}
              size="sm"
              variant="outline"
            >
              Privacy policy
            </Button>
            <Button
              disabled={busy}
              onPress={() => void openLink(COMPOSIO_TERMS_URL)}
              size="sm"
              variant="outline"
            >
              Terms
            </Button>
            <Button
              disabled={busy}
              onPress={() => void openLink(COMPOSIO_TOOLKITS_URL)}
              size="sm"
              variant="outline"
            >
              Supported apps
            </Button>
          </View>
          {error || linkError ? (
            <Text
              accessibilityRole="alert"
              className="font-sans text-sm text-destructive dark:text-destructive-dark"
            >
              {error || linkError}
            </Text>
          ) : null}
          <Button loading={busy} onPress={onConnect}>
            Connect with Composio
          </Button>
          <Button
            disabled={busy}
            onPress={() => onOpenChange(false)}
            variant="ghost"
          >
            Cancel
          </Button>
        </DrawerBody>
      </DrawerContent>
    </Drawer>
  );
}
