import { CameraView, useCameraPermissions } from "expo-camera";
import { fetch as expoFetch } from "expo/fetch";
import { useEffect, useRef, useState } from "react";
import {
  AppState,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { Button } from "@/components/ui/button";
import { DrawerBody, DrawerFooter } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import {
  makeOpenCodeClient,
  normalizeOpenCodeUrl,
  parseOpenCodePairingLink,
} from "@/modules/harnesses/opencode";
import { resolveOpenCodePairingLink } from "@/modules/harnesses/opencode-pairing";
import {
  loadOpenCodeConnection,
  saveOpenCodeConnection,
  type SavedOpenCodeConnection,
} from "@/modules/harnesses/opencode-storage";

const EMPTY: SavedOpenCodeConnection = {
  url: "http://127.0.0.1:4096",
  username: "opencode",
  password: "",
  directory: "",
};

export function OpenCodeConnectionForm({
  onConnected,
}: {
  onConnected: () => void;
}) {
  const [connection, setConnection] = useState(EMPTY);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"qr" | "manual">("qr");
  const [manualMode, setManualMode] = useState<"pairing" | "server">("server");
  const [pairing, setPairing] = useState<{ url: string; code: string } | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [foreground, setForeground] = useState(
    AppState.currentState === "active",
  );
  const [cameraError, setCameraError] = useState(false);
  const [pairingServerUrl, setPairingServerUrl] = useState("");
  const allowInsecureLan = true;
  const [pastedLink, setPastedLink] = useState("");
  const [redeemed, setRedeemed] = useState(false);
  const [permission, requestPermission, getPermission] = useCameraPermissions();
  const scanned = useRef(false);
  const requested = useRef(false);
  const mounted = useRef(true);
  const request = useRef<AbortController | null>(null);
  const savedConnection = useRef<SavedOpenCodeConnection | null>(null);
  const endpointUrl = pairingServerUrl;

  useEffect(() => {
    mounted.current = true;
    loadOpenCodeConnection()
      .then((value) => {
        if (mounted.current && value) {
          savedConnection.current = value;
          setConnection(value);
        }
      })
      .catch(() => {
        if (mounted.current) setError("Could not load the saved connection.");
      })
      .finally(() => {
        if (mounted.current) setLoading(false);
      });
    return () => {
      mounted.current = false;
      request.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (mode !== "qr" || requested.current) return;
    requested.current = true;
    void requestPermission().catch(() => {
      if (mounted.current) setCameraError(true);
    });
  }, [mode, requestPermission]);

  useEffect(() => {
    const listener = AppState.addEventListener("change", (state) => {
      setForeground(state === "active");
      if (state === "active") void getPermission().catch(() => {});
    });
    return () => listener.remove();
  }, [getPermission]);

  async function connect() {
    if (request.current) return;
    const direct = mode === "manual" && manualMode === "server";

    // The combined bridge link carries OpenCode's one-time code alongside the
    // ACP bridges. Resolve it before the normal pairing/verification flow.
    let resolvedPairing = pairing;
    if (
      !direct &&
      !resolvedPairing &&
      !redeemed &&
      pastedLink.trim() &&
      pastedLink.trim().startsWith("http")
    ) {
      setBusy(true);
      setError(null);
      try {
        resolvedPairing = await resolveOpenCodePairingLink(pastedLink, {
          signal: AbortSignal.timeout(15000),
        });
        setPairing(resolvedPairing);
        setPairingServerUrl(resolvedPairing.url);
      } catch (cause) {
        setBusy(false);
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not open the pairing link.",
        );
        return;
      }
      setBusy(false);
    }

    if (!direct && !resolvedPairing && !redeemed) return;
    const rawUrl = direct
      ? connection.url
      : (resolvedPairing?.url ?? endpointUrl);
    if (!rawUrl.trim()) {
      setError("Enter the OpenCode server URL.");
      return;
    }
    let validatedUrl: string;
    try {
      validatedUrl = normalizeOpenCodeUrl(rawUrl, { allowInsecureLan });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Invalid server URL.");
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    const timeout = setTimeout(() => controller.abort(), 15000);
    let phase: "pair" | "verify" | "save" =
      !direct && resolvedPairing && !redeemed ? "pair" : "verify";
    try {
      const username = connection.username.trim() || "opencode";
      let next: SavedOpenCodeConnection = direct
        ? {
            ...connection,
            url: validatedUrl,
            username,
            password: connection.password,
            allowInsecureLan,
            sessionID:
              savedConnection.current?.url === validatedUrl &&
              savedConnection.current.username === username &&
              savedConnection.current.password === connection.password &&
              savedConnection.current.directory === connection.directory
                ? savedConnection.current.sessionID
                : undefined,
          }
        : { ...connection, url: validatedUrl, allowInsecureLan };
      if (!direct && resolvedPairing && !redeemed) {
        const url = validatedUrl;
        const api = makeOpenCodeClient(
          { ...EMPTY, url, allowInsecureLan },
          expoFetch as typeof globalThis.fetch,
        );
        const session = await api.server.connect(
          { code: resolvedPairing.code },
          { signal: controller.signal },
        );
        next = {
          ...connection,
          url,
          allowInsecureLan,
          username: "opencode",
          password: session.token,
          sessionID: undefined,
        };
        // Retain a single-use pairing token even if the subsequent check fails.
        if (controller.signal.aborted) return;
        await saveOpenCodeConnection(next);
        if (mounted.current) {
          setConnection(next);
          setPairing(null);
          setRedeemed(true);
        }
      }
      const api = makeOpenCodeClient(
        next,
        expoFetch as typeof globalThis.fetch,
      );
      phase = "verify";
      const info = await api.server.info({ signal: controller.signal });
      if (!/^2\./.test(info.version))
        throw new Error("OpenCode V2 is required.");
      await api.session.list({ limit: 1 }, { signal: controller.signal });
      if (controller.signal.aborted) return;
      phase = "save";
      await saveOpenCodeConnection(next);
      if (mounted.current) onConnected();
    } catch (cause) {
      if (!mounted.current) return;
      const detail = cause instanceof Error ? cause.message.trim() : "";
      const hostname = (() => {
        try {
          return new URL(validatedUrl).hostname;
        } catch {
          return "";
        }
      })();
      const local =
        hostname === "localhost" ||
        hostname === "[::1]" ||
        hostname === "::1" ||
        /^127\./.test(hostname);
      if (controller.signal.aborted) {
        setError(
          `OpenCode connection timed out at ${validatedUrl}. Check the server address and network before retrying.`,
        );
      } else if (phase === "pair") {
        setError(
          `Could not redeem the pairing code at ${validatedUrl}. Check the desktop address, then run \`npx mabridge\` again for a fresh QR.${
            detail ? ` (${detail})` : ""
          }`,
        );
      } else if (phase === "save") {
        setError(
          `OpenCode responded at ${validatedUrl}, but the connection could not be saved securely.${
            detail ? ` (${detail})` : ""
          }`,
        );
      } else {
        setError(
          `Could not reach OpenCode at ${validatedUrl}.${
            local
              ? " If OpenCode runs on this phone, keep 127.0.0.1/localhost; if it runs on a computer, use that computer's LAN IP."
              : " Check the address, password, and network."
          }${detail ? ` (${detail})` : ""}`,
        );
      }
    } finally {
      clearTimeout(timeout);
      request.current = null;
      if (mounted.current) setBusy(false);
    }
  }

  return (
    <>
      <DrawerBody contentContainerClassName="gap-sp-3 pb-sp-4">
        {mode === "qr" ? (
          <>
            <View
              className="overflow-hidden rounded-card bg-black"
              style={styles.scanner}
            >
              {permission?.granted && foreground && !pairing && !cameraError ? (
                <CameraView
                  style={StyleSheet.absoluteFill}
                  facing="back"
                  barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
                  onMountError={() => setCameraError(true)}
                  onBarcodeScanned={({ data }) => {
                    if (scanned.current || busy) return;
                    scanned.current = true;
                    try {
                      const parsed = parseOpenCodePairingLink(data, {
                        allowAddressOverride: true,
                      });
                      setPairing(parsed);
                      setRedeemed(false);
                      setPairingServerUrl(parsed.url);
                      setError(null);
                    } catch (cause) {
                      setError(
                        cause instanceof Error
                          ? cause.message
                          : "Not a supported OpenCode pairing code.",
                      );
                      scanned.current = false;
                    }
                  }}
                />
              ) : null}
              <View pointerEvents="none" style={styles.overlay}>
                {pairing ? (
                  <Text className="font-sans text-base text-white">
                    QR code scanned
                  </Text>
                ) : (
                  <View style={styles.guide} />
                )}
              </View>
            </View>
            {pairing ? (
              <>
                <Text className="font-sans text-sm text-foreground dark:text-foreground-dark">
                  Server URL
                </Text>
                <Input
                  value={pairingServerUrl}
                  disabled={busy}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                  onChangeText={(url) => {
                    setPairingServerUrl(url);
                    setError(null);
                  }}
                />
                {/^http:\/\/(127\.|localhost|0\.0\.0\.0)/i.test(pairing.url) ? (
                  <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
                    For a desktop on Wi-Fi, replace localhost with its LAN IP.
                    Keep the port unchanged.
                  </Text>
                ) : null}
              </>
            ) : (
              <View className="gap-sp-2">
                <Text className="text-center font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
                  On the computer with OpenCode installed, run:
                </Text>
                <Text
                  selectable
                  className="text-center font-mono text-sm text-foreground dark:text-foreground-dark"
                >
                  npx mabridge
                </Text>
                <Text className="text-center font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
                  Then scan the one-time pairing QR it prints.
                </Text>
              </View>
            )}
            {cameraError ? (
              <Text className="text-center font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
                Camera unavailable. Use the server URL instead.
              </Text>
            ) : null}
            {permission && !permission.granted ? (
              <Button
                variant="outline"
                onPress={() => {
                  if (permission.canAskAgain)
                    void requestPermission().catch(() => setCameraError(true));
                  else void Linking.openSettings().catch(() => {});
                }}
              >
                {permission.canAskAgain
                  ? "Allow camera"
                  : "Open camera settings"}
              </Button>
            ) : null}
          </>
        ) : (
          <>
            <View className="flex-row gap-sp-2">
              <Button
                className="flex-1"
                variant={manualMode === "server" ? "secondary" : "outline"}
                disabled={loading || busy}
                onPress={() => {
                  setManualMode("server");
                  setError(null);
                }}
              >
                Server address
              </Button>
              <Button
                className="flex-1"
                variant={manualMode === "pairing" ? "secondary" : "outline"}
                disabled={loading || busy}
                onPress={() => {
                  setManualMode("pairing");
                  setError(null);
                }}
              >
                Pairing link
              </Button>
            </View>
            {manualMode === "server" ? (
              <>
                <Text className="font-sans text-sm text-foreground dark:text-foreground-dark">
                  Server URL
                </Text>
                <Input
                  value={connection.url}
                  disabled={loading || busy}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                  placeholder="http://127.0.0.1:4096"
                  onChangeText={(url) => {
                    setConnection((current) => ({ ...current, url }));
                    setError(null);
                  }}
                />
                <Text className="font-sans text-sm text-foreground dark:text-foreground-dark">
                  Username
                </Text>
                <Input
                  value={connection.username}
                  disabled={loading || busy}
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder="opencode"
                  onChangeText={(username) => {
                    setConnection((current) => ({ ...current, username }));
                    setError(null);
                  }}
                />
                <Text className="font-sans text-sm text-foreground dark:text-foreground-dark">
                  Password
                </Text>
                <Input
                  value={connection.password}
                  disabled={loading || busy}
                  autoCapitalize="none"
                  autoCorrect={false}
                  secureTextEntry
                  placeholder="Optional. Leave blank when the server has no password."
                  onChangeText={(password) => {
                    setConnection((current) => ({ ...current, password }));
                    setError(null);
                  }}
                />
                <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
                  Use this when OpenCode runs on this phone (Termux) or you have
                  its server password. localhost is treated as 127.0.0.1 on the
                  phone. For a desktop, enter its LAN IP.
                </Text>
              </>
            ) : (
              <>
                <Text className="font-sans text-sm text-foreground dark:text-foreground-dark">
                  Pairing link
                </Text>
                <Input
                  value={pastedLink}
                  disabled={loading || busy}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                  placeholder="Paste the link printed by npx mabridge"
                  secureTextEntry
                  onChangeText={(link) => {
                    setPastedLink(link);
                    setRedeemed(false);
                    setError(null);
                    try {
                      const parsed = parseOpenCodePairingLink(link, {
                        allowAddressOverride: true,
                      });
                      setPairing(parsed);
                      setPairingServerUrl(parsed.url);
                    } catch {
                      setPairing(null);
                      setPairingServerUrl("");
                    }
                  }}
                />
                <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
                  On the computer with OpenCode installed, run{" "}
                  <Text className="font-mono">npx mabridge</Text>, then paste the
                  pairing link it prints. No password is required.
                </Text>
                {pairing ? (
                  <>
                    <Text className="font-sans text-sm text-foreground dark:text-foreground-dark">
                      Server URL
                    </Text>
                    <Input
                      value={pairingServerUrl}
                      disabled={busy}
                      autoCapitalize="none"
                      autoCorrect={false}
                      keyboardType="url"
                      onChangeText={(url) => {
                        setPairingServerUrl(url);
                        setError(null);
                      }}
                    />
                    {/^http:\/\/(127\.|localhost|0\.0\.0\.0)/i.test(
                      pairing.url,
                    ) ? (
                      <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
                        For Wi-Fi, enter the desktop LAN IP and keep the port.
                      </Text>
                    ) : null}
                  </>
                ) : null}
              </>
            )}
          </>
        )}
        {error ? (
          <Text
            accessibilityRole="alert"
            className="font-sans text-sm text-destructive dark:text-destructive-dark"
          >
            {error}
          </Text>
        ) : null}
      </DrawerBody>
      <DrawerFooter className="items-center gap-sp-3">
        <Button
          className="w-full"
          loading={busy}
          disabled={
            loading ||
            busy ||
            (mode === "manual" && manualMode === "server"
              ? !connection.url.trim()
              : !pairing && !redeemed && !pastedLink.trim())
          }
          onPress={() => {
            void connect();
          }}
        >
          Connect
        </Button>
        <Pressable
          accessibilityRole="link"
          className="items-center"
          hitSlop={8}
          disabled={busy}
          onPress={() => {
            if (mode === "qr") {
              setManualMode("server");
              setMode("manual");
            } else {
              setMode("qr");
            }
            setError(null);
          }}
          style={({ pressed }) => (pressed ? { opacity: 0.6 } : null)}
        >
          <Text className="font-sans text-sm text-muted-foreground underline dark:text-muted-foreground-dark">
            {mode === "qr" ? "Use server URL instead" : "Scan QR code instead"}
          </Text>
        </Pressable>
      </DrawerFooter>
    </>
  );
}

const styles = StyleSheet.create({
  scanner: { height: 280, width: "100%" },
  overlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  guide: {
    width: 200,
    height: 200,
    borderWidth: 2,
    borderColor: "white",
    borderRadius: 16,
  },
});
