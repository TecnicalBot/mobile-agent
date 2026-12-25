import * as LegacyFileSystem from "expo-file-system/legacy";
import { FlashList } from "@shopify/flash-list";
import * as IntentLauncher from "expo-intent-launcher";
import { useFocusEffect, useRouter } from "expo-router";
import { useSQLiteContext } from "expo-sqlite";
import {
  Check,
  ChevronLeft,
  File as FileIcon,
  Download,
  Trash2,
  X,
} from "lucide-react-native";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  Fragment,
  type ReactNode,
} from "react";
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";

import { Container } from "@/components/shared/container";
import { SearchBox } from "@/components/shared/search-box";
import { Button } from "@/components/ui/button";
import { WorkspaceThumbnail } from "@/components/ui/workspace-thumbnail";
import { WorkspaceVideoThumbnail } from "@/components/ui/workspace-video-thumbnail";
import { LibraryImageGrid } from "@/components/ui/library-image-grid";
import { FileRowIcon } from "@/components/ui/file-row-icon";
import {
  FilePreviewDialog,
  getFilePreviewKind,
} from "@/components/ui/file-preview-dialog";
import {
  ImagePreviewDrawer,
  type MediaPreviewTarget,
} from "@/components/ui/image-preview-drawer";
import {
  VideoPlayerDialog,
  type VideoPlayerTarget,
} from "@/components/ui/video-player-dialog";
import { Separator } from "@/components/ui/separator";
import { downloadFile } from "@/core/services/download-service";
import { loadLibraryCatalog } from "@/core/services/library-service";
import {
  isDocumentWorkspaceFile,
  isTextWorkspaceFile,
  isVideoWorkspaceFile,
  resolveWorkspaceFile,
} from "@/core/services/workspace-file-service";
import type { WorkspaceFile } from "@/core/types/app-state";
import { cn } from "@/core/utils";
import { useChat } from "@/hooks/use-chat";
import { useTheme } from "@/hooks/use-theme";
import { formatFileKindLabel } from "@/modules/files/file-type-label";
import {
  filterLibraryFiles,
  type LibraryCatalog,
  type LibraryCategory,
  type LibraryFile,
} from "@/modules/files/library-catalog";
import {
  deletableLibraryFiles,
  pruneSelectedIds,
  selectAllSelectedIds,
  toggleSelectedId,
} from "@/modules/files/library-selection";

const CATEGORIES: { id: LibraryCategory; label: string }[] = [
  { id: "all", label: "All" },
  { id: "images", label: "Images" },
  { id: "videos", label: "Videos" },
  { id: "docs", label: "Docs" },
  { id: "others", label: "Others" },
];

/**
 * Short lists render inline so the card hugs its rows instead of stretching an
 * empty bordered panel down the screen. Longer lists switch to FlashList.
 */
const INLINE_FILE_LIST_LIMIT = 6;

export default function LibraryScreen() {
  const theme = useTheme();
  const router = useRouter();
  const sqlite = useSQLiteContext();
  const { deleteWorkspaceFile, refreshWorkspaceFiles } = useChat();
  const [catalog, setCatalog] = useState<LibraryCatalog>({ files: [], conversations: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const loadGeneration = useRef(0);
  const [category, setCategory] = useState<LibraryCategory>("all");
  const [openingFileId, setOpeningFileId] = useState<string | null>(null);
  const [downloadingFileId, setDownloadingFileId] = useState<string | null>(null);
  const [deletingFileId, setDeletingFileId] = useState<string | null>(null);
  const [previewFile, setPreviewFile] = useState<WorkspaceFile | null>(null);
  const [imagePreview, setImagePreview] = useState<MediaPreviewTarget | null>(
    null,
  );
  const [videoPreview, setVideoPreview] = useState<VideoPlayerTarget | null>(
    null,
  );
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkAction, setBulkAction] = useState<"download" | "delete" | null>(
    null,
  );

  const isVideoFile = (file: WorkspaceFile) => {
    if (file.mimeType?.startsWith("video/")) {
      return true;
    }
    const extension = file.displayName.split(".").pop()?.toLowerCase();
    return extension
      ? ["mp4", "mov", "m4v", "webm", "mkv"].includes(extension)
      : false;
  };

  const reload = useCallback(async () => {
    const generation = ++loadGeneration.current;
    setLoading(true);
    setError(null);
    try {
      const [next] = await Promise.all([
        loadLibraryCatalog(sqlite),
        refreshWorkspaceFiles(),
      ]);
      if (generation === loadGeneration.current) setCatalog(next);
    } catch (cause) {
      if (generation === loadGeneration.current) {
        setError(cause instanceof Error ? cause.message : "Could not load the library.");
      }
    } finally {
      if (generation === loadGeneration.current) setLoading(false);
    }
  }, [refreshWorkspaceFiles, sqlite]);

  useFocusEffect(useCallback(() => {
    void reload();
    return () => { loadGeneration.current += 1; };
  }, [reload]));

  const filteredFiles = useMemo(() => filterLibraryFiles(catalog, {
    query, category, showIntermediate: true,
  }), [catalog, category, query]);

  const selectedFiles = useMemo(
    () =>
      selectionMode
        ? filteredFiles.filter((file) => selectedIds.has(file.id))
        : [],
    [filteredFiles, selectedIds, selectionMode],
  );
  const selectedCount = selectedFiles.length;
  const allVisibleSelected =
    filteredFiles.length > 0 &&
    filteredFiles.every((file) => selectedIds.has(file.id));

  useEffect(() => {
    if (!selectionMode) return;

    const visibleIds: string[] = [];
    for (const file of filteredFiles) visibleIds.push(file.id);
    setSelectedIds((current) => {
      const next = pruneSelectedIds(current, visibleIds);
      return next === current ? current : new Set(next);
    });
  }, [filteredFiles, selectionMode]);

  const enterSelection = (file?: LibraryFile) => {
    if (bulkAction) return;
    setSelectionMode(true);
    if (!file) return;

    setSelectedIds((current) => {
      if (current.has(file.id)) return current;
      const next = new Set(current);
      next.add(file.id);
      return next;
    });
  };

  const exitSelection = () => {
    if (bulkAction) return;
    setSelectionMode(false);
    setSelectedIds(new Set());
  };

  useFocusEffect(
    useCallback(() => {
      if (!selectionMode) return;
      const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
        if (!bulkAction) {
          setSelectionMode(false);
          setSelectedIds(new Set());
        }
        return true;
      });
      return () => subscription.remove();
    }, [bulkAction, selectionMode]),
  );

  const toggleFileSelection = (file: LibraryFile) => {
    if (bulkAction) return;
    setSelectedIds((current) => toggleSelectedId(current, file.id));
  };

  const toggleSelectAll = () => {
    if (bulkAction) return;
    const ids: string[] = [];
    for (const file of filteredFiles) ids.push(file.id);
    setSelectedIds((current) => selectAllSelectedIds(current, ids));
  };

  const handleOpenFile = async (workspaceFile: LibraryFile) => {
    setOpeningFileId(workspaceFile.id);

    try {
      // Route to the same viewers the chat uses: videos open the player
      // drawer, images open the shared image drawer, everything else falls
      // through to the file dialog or the external handler.
      const localFile = workspaceFile.relativePath
        ? resolveWorkspaceFile(workspaceFile.relativePath)
        : null;
      const uri = workspaceFile.uri;

      if (isVideoFile(workspaceFile)) {
        setVideoPreview({
          displayName: workspaceFile.displayName,
          localUri: uri,
          mimeType: workspaceFile.mimeType ?? "video/mp4",
        });
        return;
      }

      if (getFilePreviewKind(workspaceFile) === "image") {
        setImagePreview({
          alt: workspaceFile.displayName,
          uri,
        });
        return;
      }

      // Previewable kinds (html, csv, text) open in the in-app dialog; pdf/
      // docx/xlsx/pptx and everything else go to the external handler so they
      // render faithfully in their real apps.
      if (getFilePreviewKind(workspaceFile)) {
        setPreviewFile(workspaceFile);
        return;
      }

      if (!localFile?.exists) {
        throw new Error("This file is no longer available in the workspace.");
      }

      const mimeType = isTextWorkspaceFile(workspaceFile)
        ? "text/plain"
        : workspaceFile.mimeType || localFile.type || "*/*";

      if (Platform.OS === "android") {
        const contentUri = await LegacyFileSystem.getContentUriAsync(
          localFile.uri,
        );

        await IntentLauncher.startActivityAsync("android.intent.action.VIEW", {
          data: contentUri,
          flags: 1,
          type: mimeType,
        });
        return;
      }

      if (!(await Linking.canOpenURL(localFile.uri))) {
        throw new Error("No compatible app is available to open this file.");
      }

      await Linking.openURL(localFile.uri);
    } catch (error) {
      Alert.alert(
        "Unable to open file",
        error instanceof Error
          ? error.message
          : "The file could not be opened.",
      );
    } finally {
      setOpeningFileId(null);
    }
  };

  const handleDownloadFile = async (workspaceFile: LibraryFile) => {
    setDownloadingFileId(workspaceFile.id);

    try {
      const mimeType = workspaceFile.mimeType || "application/octet-stream";
      const result = await downloadFile(workspaceFile.uri, workspaceFile.displayName, mimeType);
      if (result) Alert.alert("Downloaded", `${result.name} has been saved to Downloads.`);
    } catch (error) {
      if (error instanceof Error && /cancel/i.test(error.message)) {
        return;
      }

      Alert.alert(
        "Download failed",
        error instanceof Error ? error.message : "Failed to download the file.",
      );
    } finally {
      setDownloadingFileId(null);
    }
  };

  const handleDeleteFile = (workspaceFile: LibraryFile) => {
    if (deletingFileId) {
      return;
    }

    Alert.alert(
      "Delete file?",
      `${workspaceFile.displayName} will be permanently deleted from every chat that uses it.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            setDeletingFileId(workspaceFile.id);
            deleteWorkspaceFile(workspaceFile.id)
              .then(reload)
              .catch((cause) => Alert.alert("Unable to delete file", cause instanceof Error ? cause.message : "Please try again."))
              .finally(() => {
                setDeletingFileId(null);
              });
          },
        },
      ],
    );
  };

  const handleBulkDownload = async () => {
    if (!selectedFiles.length || bulkAction) {
      return;
    }

    setBulkAction("download");
    let failed = 0;
    let cancelled = false;

    for (const file of selectedFiles) {
      try {
        const mimeType = file.mimeType || "application/octet-stream";
        await downloadFile(file.uri, file.displayName, mimeType);
      } catch (error) {
        if (error instanceof Error && /cancel/i.test(error.message)) {
          cancelled = true;
          break;
        }
        failed += 1;
      }
    }

    setBulkAction(null);
    if (cancelled) return;

    if (failed > 0) {
      Alert.alert(
        "Download incomplete",
        `${selectedFiles.length - failed} of ${selectedFiles.length} files were saved to Downloads.`,
      );
      return;
    }

    Alert.alert(
      "Downloaded",
      `${selectedFiles.length} file${selectedFiles.length === 1 ? "" : "s"} saved to Downloads.`,
    );
  };

  const handleBulkDelete = () => {
    if (bulkAction) {
      return;
    }

    const files = deletableLibraryFiles(selectedFiles);
    if (files.length === 0) {
      Alert.alert(
        "Nothing to delete",
        "Generated images are kept in the library and cannot be deleted.",
      );
      return;
    }

    const skipped = selectedFiles.length - files.length;
    Alert.alert(
      `Delete ${files.length} file${files.length === 1 ? "" : "s"}?`,
      `${files.length === 1 ? "It" : "They"} will be permanently deleted from every chat that uses ${files.length === 1 ? "it" : "them"}.${
        skipped > 0
          ? ` ${skipped} generated image${skipped === 1 ? "" : "s"} will be kept.`
          : ""
      }`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            setBulkAction("delete");
            void (async () => {
              let failed = 0;

              for (const file of files) {
                try {
                  await deleteWorkspaceFile(file.id);
                } catch {
                  failed += 1;
                }
              }

              setBulkAction(null);
              setSelectionMode(false);
              setSelectedIds(new Set());
              await reload();

              if (failed > 0) {
                Alert.alert(
                  "Delete incomplete",
                  `${failed} file${failed === 1 ? "" : "s"} could not be deleted.`,
                );
              }
            })();
          },
        },
      ],
    );
  };

  const renderLibraryFile = (file: LibraryFile) => (
    <LibraryFileRow
      file={file}
      opening={openingFileId === file.id}
      downloading={downloadingFileId === file.id}
      deleting={deletingFileId === file.id}
      selected={selectedIds.has(file.id)}
      selectionDisabled={bulkAction !== null}
      selectionMode={selectionMode}
      onOpen={() => {
        if (selectionMode) {
          toggleFileSelection(file);
          return;
        }
        handleOpenFile(file).catch(console.error);
      }}
      onLongPress={() => {
        if (selectionMode) {
          toggleFileSelection(file);
        } else {
          enterSelection(file);
        }
      }}
      onToggleSelection={() => {
        toggleFileSelection(file);
      }}
      onDownload={() => {
        handleDownloadFile(file).catch(console.error);
      }}
      onDelete={
        file.generated
          ? undefined
          : () => {
              handleDeleteFile(file);
            }
      }
    />
  );

  return (
    <Container
      scroll={false}
      contentClassName="gap-sp-3 py-sp-4"
      includeBottomTabInset={false}
    >
      {selectionMode ? (
        <View className="flex-row items-center gap-sp-2">
          <Button
            accessibilityLabel="Exit selection"
            disabled={bulkAction !== null}
            leftIcon={<X color={theme.text} size={16} />}
            onPress={exitSelection}
            size="icon-xs"
            variant="ghost"
          />
          <Text numberOfLines={1} className="min-w-0 flex-1 font-sans text-xl font-semibold text-foreground dark:text-foreground-dark">
            {selectedCount} {selectedCount === 1 ? "item" : "items"}
          </Text>
          <Button
            disabled={bulkAction !== null}
            onPress={toggleSelectAll}
            size="xs"
            variant="ghost"
          >
            {allVisibleSelected ? "Clear" : "Select all"}
          </Button>
        </View>
      ) : (
        <View className="flex-row items-center gap-sp-2">
          <Button
            accessibilityLabel="Back"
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
          <Text numberOfLines={1} className="min-w-0 flex-1 font-sans text-xl font-semibold text-foreground dark:text-foreground-dark">
            Library
          </Text>
          {!loading && filteredFiles.length > 0 ? (
            <Button
              accessibilityLabel="Select files"
              onPress={() => {
                enterSelection();
              }}
              size="xs"
              variant="ghost"
            >
              Select
            </Button>
          ) : null}
        </View>
      )}

      <SearchBox
        accessibilityLabel="Search library"
        disabled={bulkAction !== null}
        onChangeText={setQuery}
        placeholder="Search files"
        value={query}
        autoCapitalize="none"
        autoCorrect={false}
      />

      <View>
        <ScrollView
          contentContainerStyle={{ gap: 8 }}
          horizontal
          showsHorizontalScrollIndicator={false}
        >
          {CATEGORIES.map((item) => {
            const active = category === item.id;

            return (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityState={{ selected: active, disabled: bulkAction !== null }}
                disabled={bulkAction !== null}
                className={cn(
                  "items-center rounded-ui border px-sp-2 py-sp-1",
                  active
                    ? "border-foreground bg-secondary dark:border-foreground-dark dark:bg-secondary-dark"
                    : "border-border bg-card dark:border-border-dark dark:bg-card-dark",
                )}
                onPress={() => {
                  setCategory(item.id);
                }}
                style={({ pressed }) => (pressed ? { opacity: 0.82 } : null)}
              >
                <Text
                  className={cn(
                    "font-sans text-sm font-medium",
                    active
                      ? "text-foreground dark:text-foreground-dark"
                      : "text-muted-foreground dark:text-muted-foreground-dark",
                  )}
                >
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {loading ? (
        <View className="flex-1 items-center justify-center"><ActivityIndicator color={theme.textSecondary} /></View>
      ) : error ? (
        <View className="gap-sp-3">
          <Text accessibilityRole="alert" className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">{error}</Text>
          <Button onPress={() => { void reload(); }} variant="secondary">Retry</Button>
        </View>
      ) : filteredFiles.length > 0 ? (
        category === "images" || category === "videos" ? (
          <View className="min-h-0 flex-1 -mx-1">
            <LibraryImageGrid
              disabled={bulkAction !== null}
              files={filteredFiles}
              onOpen={(file) => {
                void handleOpenFile(file);
              }}
              onToggleSelection={toggleFileSelection}
              onLongPress={(file) => {
                if (selectionMode) {
                  toggleFileSelection(file);
                } else {
                  enterSelection(file);
                }
              }}
              selectionMode={selectionMode}
              selectedIds={selectedIds}
            />
          </View>
        ) : filteredFiles.length <= INLINE_FILE_LIST_LIMIT ? (
          <ScrollView
            className="min-h-0 overflow-hidden rounded-card border border-border bg-card dark:border-border-dark dark:bg-card-dark"
            style={{ flexGrow: 0, flexShrink: 1 }}
            keyboardShouldPersistTaps="handled"
          >
            {filteredFiles.map((file, index) => (
              <Fragment key={file.id}>
                {index > 0 ? <Separator /> : null}
                {renderLibraryFile(file)}
              </Fragment>
            ))}
          </ScrollView>
        ) : (
        <View className="min-h-0 flex-1 overflow-hidden rounded-card border border-border bg-card dark:border-border-dark dark:bg-card-dark">
          <FlashList
            key={category}
            data={filteredFiles}
            keyExtractor={(file) => file.id}
            drawDistance={200}
            keyboardShouldPersistTaps="handled"
            extraData={{
              openingFileId,
              downloadingFileId,
              deletingFileId,
              selectionMode,
              selectedIds,
              bulkAction,
            }}
            ItemSeparatorComponent={Separator}
            renderItem={({ item: file }) => renderLibraryFile(file)}
          />
        </View>
        )
      ) : (
        <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
          {query.trim()
            ? `No files match “${query.trim()}”.`
            : "No files in the workspace yet. Ask the agent to create files or upload one from the chat screen."}
        </Text>
      )}
      {selectionMode ? (
        <View className="flex-row items-center justify-end gap-sp-2">
          <Button
            accessibilityLabel="Download selected items"
            disabled={selectedCount === 0 || bulkAction !== null}
            leftIcon={<Download color={theme.text} size={14} />}
            loading={bulkAction === "download"}
            onPress={() => {
              void handleBulkDownload();
            }}
            size="xs"
            variant="secondary"
          >
            Download
          </Button>
          <Button
            accessibilityLabel="Delete selected items"
            disabled={selectedCount === 0 || bulkAction !== null}
            leftIcon={<Trash2 color="#FFFFFF" size={14} />}
            loading={bulkAction === "delete"}
            onPress={handleBulkDelete}
            size="xs"
            variant="destructive"
          >
            {selectedCount === 0
              ? "Delete"
              : `${selectedCount} ${selectedCount === 1 ? "item" : "items"}`}
          </Button>
        </View>
      ) : null}
      <FilePreviewDialog
        file={previewFile}
        onDismiss={() => setPreviewFile(null)}
      />
      <ImagePreviewDrawer
        target={imagePreview}
        onDismiss={() => setImagePreview(null)}
      />
      <VideoPlayerDialog
        video={videoPreview}
        onDismiss={() => setVideoPreview(null)}
      />
    </Container>
  );
}

function LibraryFileRow({
  deleting,
  file,
  onDelete,
  onLongPress,
  onOpen,
  onDownload,
  onToggleSelection,
  opening,
  downloading,
  selected,
  selectionDisabled,
  selectionMode,
}: {
  deleting: boolean;
  file: LibraryFile;
  onDelete?: () => void;
  onLongPress: () => void;
  onOpen: () => void;
  onDownload: () => void;
  onToggleSelection: () => void;
  opening: boolean;
  downloading: boolean;
  selected: boolean;
  selectionDisabled: boolean;
  selectionMode: boolean;
}) {
  const theme = useTheme();
  const isImage = file.mimeType?.startsWith("image/");
  const isVideo = isVideoWorkspaceFile(file);
  const uri = file.uri;
  const highlighted = selectionMode && selected;
  const subtitle = [
    formatFileKindLabel(file),
    typeof file.size === "number" ? formatBytes(file.size) : null,
    formatDate(file.createdAt),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <View
      className={cn(
        "flex-row items-center gap-sp-3 px-sp-4 py-sp-3",
        highlighted && "bg-secondary dark:bg-secondary-dark",
      )}
    >
      <Pressable
        accessibilityHint={
          selectionMode ? "Toggles selection" : "Opens the file"
        }
        accessibilityLabel={
          selectionMode
            ? `${selected ? "Deselect" : "Select"} ${file.displayName}`
            : file.displayName
        }
        accessibilityRole={selectionMode ? "checkbox" : "button"}
        accessibilityState={
          selectionMode
            ? { checked: selected, disabled: selectionDisabled }
            : { busy: opening, disabled: opening }
        }
        className="min-w-0 flex-1 flex-row items-center gap-sp-3"
        disabled={selectionDisabled || (opening && !selectionMode)}
        onLongPress={onLongPress}
        onPress={selectionMode ? onToggleSelection : onOpen}
        style={({ pressed }) => (pressed ? { opacity: 0.72 } : null)}
      >
        <View className="h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-card bg-secondary dark:bg-secondary-dark">
          {isImage ? (
            <WorkspaceThumbnail
              size={48}
              uri={uri}
              style={{ height: 48, width: 48 }}
            />
          ) : isVideo ? (
            <WorkspaceVideoThumbnail
              size={48}
              updatedAt={file.updatedAt}
              uri={uri}
            />
          ) : isTextWorkspaceFile(file) || isDocumentWorkspaceFile(file) ? (
            <FileRowIcon file={file} color={theme.text} size={20} />
          ) : (
            <FileIcon color={theme.text} size={20} />
          )}
        </View>
        <View className="min-w-0 flex-1 gap-1">
          <Text
            className="font-sans text-base text-foreground dark:text-foreground-dark"
            numberOfLines={1}
          >
            {file.displayName}
          </Text>
          <Text className="font-sans text-xs text-muted-foreground dark:text-muted-foreground-dark">
            {subtitle}
          </Text>
        </View>
        {opening && !selectionMode ? (
          <ActivityIndicator color={theme.textSecondary} size="small" />
        ) : null}
      </Pressable>
      {selectionMode ? (
        <View
          className={cn(
            "h-5 w-5 shrink-0 items-center justify-center rounded-full border",
            selected
              ? "border-foreground bg-foreground dark:border-foreground-dark dark:bg-foreground-dark"
              : "border-border dark:border-border-dark",
          )}
        >
          {selected ? <Check color={theme.background} size={12} /> : null}
        </View>
      ) : (
        <>
          <RowAction
            accessibilityLabel={`Download ${file.displayName}`}
            busy={downloading}
            icon={<Download color={theme.textSecondary} size={18} />}
            onPress={onDownload}
          />
          {onDelete ? (
            <RowAction
              accessibilityLabel={`Delete ${file.displayName}`}
              busy={deleting}
              icon={<Trash2 color={theme.destructive} size={18} />}
              onPress={onDelete}
            />
          ) : null}
        </>
      )}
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
      accessibilityState={{ busy, disabled: busy }}
      className="h-8 w-8 items-center justify-center"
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

function formatBytes(bytes: number) {
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  if (bytes < 1024 ** 2) {
    return `${(bytes / 1024).toFixed(0)} KB`;
  }

  if (bytes < 1024 ** 3) {
    return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  }

  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

function formatDate(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  return date.toLocaleDateString();
}
