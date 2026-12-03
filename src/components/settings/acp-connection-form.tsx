import { CameraView, useCameraPermissions } from "expo-camera";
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
import { isLoopbackAddress } from "@/modules/bridge/reach";
import {
  normalizeAcpUrl,
  testAcpConnection,
  type AcpConnection,
} from "@/modules/harnesses/acp-client";
import {
  parseAcpPairingPayload,
  redeemAcpPairing,
  resolveAcpPairingLink,
  type AcpPairingEntry,
  type AcpPairingPayload,
} from "@/modules/harnesses/acp-pairing";
import {
  ACP_AUTH_ERROR_PATTERN,
  ACP_PROFILES,
  type AcpHarnessProfile,
} from "@/modules/harnesses/acp-profile";
import {
  loadAcpConnection,
  loadSharedAcpToken,
  saveAcpConnection,
  type SavedAcpConnection,
} from "@/modules/harnesses/acp-storage";
import { redeemOpenCodePairing } from "@/modules/harnesses/opencode-pairing";

function initialConnection(): SavedAcpConnection {
  return {
    url: "",
    token: "",
    cwd: "",
    allowInsecureLan: true,
  };
}

type PairResult = {
  profile: AcpHarnessProfile;
  connection: SavedAcpConnection | null;
  phase: "redeem" | "save" | "verify";
  error: Error | null;
  url?: string;
};

function isLoopbackUrl(value: string) {
  try {
    const hostname = new URL(value).hostname.replace(/^\[|\]$/g, "");
    return isLoopbackAddress(hostname);
  } catch {
    return false;
  }
}

function pairErrorMessage(result: PairResult, aborted: boolean): string {
  const location = result.url ? ` at ${result.url}` : "";
  if (aborted) {
    return `${result.profile.label} pairing timed out${location}. Check the bridge address and network.`;
  }
  const detail = result.error?.message.trim() ?? "";
  if (result.phase === "redeem") {
    return `Could not redeem the ${result.profile.label} pairing code${location}. Run \`npx mabridge\` again for a fresh QR.${
      detail ? ` (${detail})` : ""
    }`;
  }
  if (result.phase === "save") {
    return `The ${result.profile.label} pairing code was redeemed, but the connection could not be saved securely.${
      detail ? ` (${detail})` : ""
    }`;
  }
  if (/401|unauthor/i.test(detail)) {
    return `The ${result.profile.label} bridge${location} rejected the shared token. Try a fresh pairing QR.`;
  }
  if (ACP_AUTH_ERROR_PATTERN.test(detail)) {
    return result.profile.signInHint;
  }
  return `Could not reach the ${result.profile.label} bridge${location}.${
    detail ? ` (${detail})` : ""
  }`;
}

export function AcpConnectionForm({
  profile,
  onConnected,
  onOpenCodePaired,
}: {
  profile: AcpHarnessProfile;
  onConnected: () => void;
  onOpenCodePaired?: () => void;
}) {
  const [connection, setConnection] = useState<SavedAcpConnection>(() =>
    initialConnection(),
  );
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"qr" | "manual">("qr");
  const [pairing, setPairing] = useState<AcpPairingPayload | null>(null);
  const [pairingUrls, setPairingUrls] = useState<Record<string, string>>({});
  const [pairingLink, setPairingLink] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [foreground, setForeground] = useState(
    AppState.currentState === "active",
  );
  const [cameraError, setCameraError] = useState(false);
  const [permission, requestPermission, getPermission] = useCameraPermissions();
  const mounted = useRef(true);
  const request = useRef<AbortController | null>(null);
  const scanned = useRef(false);
  const requested = useRef(false);

  useEffect(() => {
    mounted.current = true;
    setConnection(initialConnection());
    Promise.all([loadAcpConnection(profile), loadSharedAcpToken()])
      .then(([value, shared]) => {
        if (!mounted.current) return;
        if (value) setConnection(value);
        else if (shared)
          setConnection((current) => ({ ...current, token: shared }));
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
    // The profile is fixed for the life of a form instance.
  }, [profile]);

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
    if (!connection.url.trim()) {
      setError(
        `Enter the bridge URL, for example http://192.168.1.20:${profile.defaultPort}.`,
      );
      return;
    }
    let validatedUrl: string;
    try {
      validatedUrl = normalizeAcpUrl(connection.url, {
        allowInsecureLan: true,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Invalid bridge URL.");
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    const timeout = setTimeout(() => controller.abort(), 30000);
    const next: AcpConnection = {
      url: validatedUrl,
      token: connection.token,
      cwd: connection.cwd,
      allowInsecureLan: true,
    };
    try {
      await testAcpConnection(next, {
        agentLabel: profile.label,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      await saveAcpConnection(profile, next);
      if (mounted.current) {
        setConnection(next);
        onConnected();
      }
    } catch (cause) {
      if (!mounted.current) return;
      const detail = cause instanceof Error ? cause.message.trim() : "";
      if (controller.signal.aborted)
        setError(
          `${profile.label} connection timed out at ${validatedUrl}. Check the bridge address and network before retrying.`,
        );
      else if (/401|unauthor/i.test(detail))
        setError(
          `The bridge at ${validatedUrl} rejected this token. Paste the token printed on the bridge's first run, or read it from ~/.config/mobile-agent/bridge-token.`,
        );
      else if (ACP_AUTH_ERROR_PATTERN.test(detail))
        setError(profile.signInHint);
      else
        setError(
          `Could not reach the ${profile.label} bridge at ${validatedUrl}.${
            isLoopbackUrl(validatedUrl)
              ? " localhost only works when the bridge runs on this phone; for a computer, use its LAN IP."
              : " Check the address, token, and network."
          }${detail ? ` (${detail})` : ""}`,
        );
    } finally {
      clearTimeout(timeout);
      request.current = null;
      if (mounted.current) setBusy(false);
    }
  }

  async function pairFromQr(payload: AcpPairingPayload) {
    if (request.current) return;
    const ownEntry = payload.bridges.find((entry) => entry.id === profile.id);
    if (!ownEntry) {
      setError(
        `This QR code does not include ${profile.label}. Run \`npx mabridge\` on a host with ${profile.label} installed, then scan again.`,
      );
      scanned.current = false;
      setPairing(null);
      return;
    }

    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    const timeout = setTimeout(() => controller.abort(), 45000);

    let entries: AcpPairingEntry[];
    try {
      entries = payload.bridges.map((entry) => ({
        ...entry,
        url: normalizeAcpUrl(pairingUrls[entry.id]?.trim() || entry.url, {
          allowInsecureLan: true,
        }),
      }));
    } catch (cause) {
      clearTimeout(timeout);
      request.current = null;
      setBusy(false);
      setError(
        cause instanceof Error
          ? cause.message
          : "Enter a valid bridge URL for every harness in the QR.",
      );
      return;
    }

    const results = await Promise.all(
      entries.map(async (entry): Promise<PairResult> => {
        const entryProfile = ACP_PROFILES.find(
          (candidate) => candidate.id === entry.id,
        );
        if (!entryProfile) {
          return {
            profile,
            connection: null,
            phase: "redeem",
            error: new Error("Unsupported harness."),
            url: entry.url,
          };
        }
        let token: string;
        try {
          token = await redeemAcpPairing(entry, {
            signal: controller.signal,
          });
        } catch (cause) {
          return {
            profile: entryProfile,
            connection: null,
            phase: "redeem",
            error:
              cause instanceof Error ? cause : new Error("Pairing failed."),
            url: entry.url,
          };
        }

        const next: SavedAcpConnection = {
          url: entry.url,
          token,
          cwd: "",
          allowInsecureLan: true,
        };
        try {
          // Save the stable token immediately. A consumed QR code must not be
          // needed again if only the verification step fails.
          await saveAcpConnection(entryProfile, next);
        } catch (cause) {
          return {
            profile: entryProfile,
            connection: next,
            phase: "save",
            error:
              cause instanceof Error
                ? cause
                : new Error("Could not save the connection."),
            url: entry.url,
          };
        }

        try {
          await testAcpConnection(next, {
            agentLabel: entryProfile.label,
            signal: controller.signal,
          });
          return {
            profile: entryProfile,
            connection: next,
            phase: "verify",
            error: null,
            url: entry.url,
          };
        } catch (cause) {
          return {
            profile: entryProfile,
            connection: next,
            phase: "verify",
            error:
              cause instanceof Error
                ? cause
                : new Error("Verification failed."),
            url: entry.url,
          };
        }
      }),
    );

    clearTimeout(timeout);
    request.current = null;

    if (!mounted.current) return;

    let opencodeError: Error | null = null;
    if (payload.opencode && !controller.signal.aborted) {
      try {
        await redeemOpenCodePairing(payload.opencode, {
          signal: controller.signal,
        });
        onOpenCodePaired?.();
      } catch (cause) {
        opencodeError =
          cause instanceof Error ? cause : new Error("Pairing failed.");
      }
    }

    const own = results.find((result) => result.profile.id === profile.id);
    const failures = results.filter((result) => result.error);

    if (own?.connection) {
      setConnection(own.connection);
    }

    if (own?.error) {
      setError(pairErrorMessage(own, controller.signal.aborted));
      if (own.connection) {
        // The code was redeemed and the token saved, so a manual retry needs
        // no fresh QR.
        setPairing(null);
        setPairingUrls({});
        setMode("manual");
        scanned.current = false;
      }
    } else if (own) {
      setConnection(own.connection ?? connection);
      setPairing(null);
      setPairingUrls({});
      scanned.current = false;
      onConnected();
    }

    if (mounted.current) setBusy(false);
    if (own?.error) return;

    const problems: string[] = [];
    if (failures.length > 0) {
      const labels = failures.map((result) => result.profile.label).join(", ");
      problems.push(
        `The ${labels} bridge could not be verified; open its connection settings to retry.`,
      );
    }
    if (opencodeError) {
      problems.push(
        `OpenCode could not be paired: ${opencodeError.message}`,
      );
    }
    if (problems.length > 0) {
      setError(`Paired ${profile.label}. ${problems.join(" ")}`);
    }
  }

  async function pairFromLink(value: string) {
    if (!value.trim() || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    try {
      const payload = await resolveAcpPairingLink(value, {
        signal: controller.signal,
      });
      request.current = null;
      if (!mounted.current) return;
      setBusy(false);
      await pairFromQr(payload);
    } catch (cause) {
      if (!mounted.current) return;
      if (controller.signal.aborted) {
        setError(
          "Opening the pairing link timed out. Check the bridge address and try again.",
        );
      } else {
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not open the pairing link.",
        );
      }
    } finally {
      if (request.current === controller) request.current = null;
      if (mounted.current) setBusy(false);
    }
  }

  function resetScan() {
    scanned.current = false;
    setPairing(null);
    setPairingUrls({});
    setError(null);
  }

  const footerDisabled =
    mode === "qr" ? loading || busy || !pairing : loading || busy;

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
                      const parsed = parseAcpPairingPayload(data);
                      setPairing(parsed);
                      setPairingUrls(
                        Object.fromEntries(
                          parsed.bridges.map((bridge) => [
                            bridge.id,
                            bridge.url,
                          ]),
                        ),
                      );
                      setError(null);
                    } catch (cause) {
                      setError(
                        cause instanceof Error
                          ? cause.message
                          : "Not a supported Mobile Agent pairing code.",
                      );
                      scanned.current = false;
                    }
                  }}
                />
              ) : null}
              <View pointerEvents="none" style={styles.overlay}>
                {pairing ? (
                  <Text className="text-center font-sans text-base text-white">
                    QR code scanned
                  </Text>
                ) : (
                  <View style={styles.guide} />
                )}
              </View>
            </View>
            {pairing ? (
              <>
                <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
                  {pairing.name
                    ? `Pairing with ${pairing.name}.`
                    : "Pairing QR scanned."}{" "}
                  Tap Connect to save every harness in this code.
                </Text>
                <View className="gap-sp-2">
                  {pairing.bridges.map((bridge) => {
                    const bridgeProfile = ACP_PROFILES.find(
                      (candidate) => candidate.id === bridge.id,
                    );
                    return (
                      <View key={bridge.id} className="gap-sp-1">
                        <Text className="font-sans text-sm text-foreground dark:text-foreground-dark">
                          {bridgeProfile?.label ?? bridge.id} bridge URL
                        </Text>
                        <Input
                          value={pairingUrls[bridge.id] ?? bridge.url}
                          disabled={busy}
                          autoCapitalize="none"
                          autoCorrect={false}
                          keyboardType="url"
                          placeholder={`http://192.168.1.20:${bridgeProfile?.defaultPort ?? ""}`}
                          onChangeText={(url) => {
                            setPairingUrls((current) => ({
                              ...current,
                              [bridge.id]: url,
                            }));
                            setError(null);
                          }}
                        />
                      </View>
                    );
                  })}
                </View>
                {pairing.bridges.some((bridge) =>
                  isLoopbackUrl(pairingUrls[bridge.id] ?? bridge.url),
                ) ? (
                  <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
                    This QR advertises localhost. Keep it when the bridge runs in
                    Termux on this phone; for a computer, replace it with that
                    computer&apos;s LAN IP.
                  </Text>
                ) : null}
                <Pressable
                  accessibilityRole="link"
                  className="self-center"
                  hitSlop={8}
                  disabled={busy}
                  onPress={resetScan}
                  style={({ pressed }) => (pressed ? { opacity: 0.6 } : null)}
                >
                  <Text className="font-sans text-sm text-muted-foreground underline dark:text-muted-foreground-dark">
                    Scan a different QR
                  </Text>
                </Pressable>
              </>
            ) : (
              <View className="gap-sp-2">
                <Text className="text-center font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
                  On the computer, run:
                </Text>
                <Text
                  selectable
                  className="text-center font-mono text-sm text-foreground dark:text-foreground-dark"
                >
                  npx mabridge
                </Text>
                <Text className="text-center font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
                  Scan the one-time pairing QR it prints. It configures every
                  harness printed in the code.
                </Text>
              </View>
            )}
            {cameraError ? (
              <Text className="text-center font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
                Camera unavailable. Use manual details instead.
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
            <Text className="font-sans text-sm text-foreground dark:text-foreground-dark">
              Pairing link
            </Text>
            <Input
              value={pairingLink}
              disabled={loading || busy}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              placeholder={`Paste the link printed by npx mabridge`}
              onChangeText={(value) => {
                setPairingLink(value);
                setError(null);
              }}
            />
            <Text className="font-sans text-xs text-muted-foreground dark:text-muted-foreground-dark">
              The link carries one-time codes for every harness on the bridge,
              including OpenCode. Tap Connect to fill in URLs and tokens
              automatically, or scan the QR instead.
            </Text>
            <Text className="font-sans text-sm text-foreground dark:text-foreground-dark">
              Bridge URL
            </Text>
            <Input
              value={connection.url}
              disabled={loading || busy}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              placeholder={`http://127.0.0.1:${profile.defaultPort} (this phone) or http://192.168.1.20:${profile.defaultPort}`}
              onChangeText={(url) => {
                setConnection((current) => ({ ...current, url }));
                setError(null);
              }}
            />
            <Text className="font-sans text-xs text-muted-foreground dark:text-muted-foreground-dark">
              Use localhost/127.0.0.1 only when the bridge runs in Termux on this
              phone. For a computer, use its LAN IP.
            </Text>
            <Text className="font-sans text-sm text-foreground dark:text-foreground-dark">
              Token
            </Text>
            <Input
              value={connection.token}
              disabled={loading || busy}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
              placeholder="The token printed by the bridge on first run"
              onChangeText={(token) => {
                setConnection((current) => ({ ...current, token }));
                setError(null);
              }}
            />
            <Text className="font-sans text-xs text-muted-foreground dark:text-muted-foreground-dark">
              One stable token is shared by every harness bridge. On the bridge
              host it lives in ~/.config/mobile-agent/bridge-token (or
              %APPDATA%\mobile-agent\bridge-token on Windows). QR pairing fills
              this in automatically.
            </Text>
            <Text className="font-sans text-sm text-foreground dark:text-foreground-dark">
              Working directory
            </Text>
            <Input
              value={connection.cwd}
              disabled={loading || busy}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="Optional. Leave blank for the bridge default."
              onChangeText={(cwd) => {
                setConnection((current) => ({ ...current, cwd }));
                setError(null);
              }}
            />
            <View className="gap-sp-2 rounded-card border border-border p-sp-3 dark:border-border-dark">
              <Text className="font-sans text-sm font-semibold text-foreground dark:text-foreground-dark">
                Run the bridge where {profile.label} is installed
              </Text>
              <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
                {profile.bridgeHint}
              </Text>
              <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
                On that computer, run:
              </Text>
              <Text
                selectable
                className="font-sans text-xs text-foreground dark:text-foreground-dark"
              >
                npx mabridge
              </Text>
              <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
                <Text className="font-mono">npx mabridge</Text> prints a one-time
                QR and creates one stable token shared by every bridge. Use{" "}
                <Text className="font-mono">npx mabridge --no-pair</Text> to
                print the URLs and token instead.
              </Text>
              <Text className="font-sans text-xs text-muted-foreground dark:text-muted-foreground-dark">
                Starting one harness? Run{" "}
                <Text className="font-mono">
                  npx mabridge --only {profile.id}
                </Text>
                . Repo contributors can use{" "}
                <Text className="font-mono">
                  node tools/{profile.bridgeDirectory}/bridge.mjs
                </Text>
                .
              </Text>
              <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
                Use the computer&apos;s LAN address here. For internet access,
                put the bridge behind HTTPS or a private tunnel rather than
                exposing plain HTTP.
              </Text>
            </View>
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
          disabled={footerDisabled}
          onPress={() => {
            if (mode === "qr" && pairing) void pairFromQr(pairing);
            else if (mode === "manual" && pairingLink.trim())
              void pairFromLink(pairingLink);
            else void connect();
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
            setMode((value) => (value === "qr" ? "manual" : "qr"));
            setError(null);
          }}
          style={({ pressed }) => (pressed ? { opacity: 0.6 } : null)}
        >
          <Text className="font-sans text-sm text-muted-foreground underline dark:text-muted-foreground-dark">
            {mode === "qr"
              ? "Use manual details instead"
              : "Scan QR code instead"}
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
