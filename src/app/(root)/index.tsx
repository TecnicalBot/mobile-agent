import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import { TextInputWrapper, type PasteEventPayload } from "expo-paste-input";
import { useRouter } from "expo-router";
import { useSQLiteContext } from "expo-sqlite";
import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  Brain,
  Check,
  ChevronDown,
  ChevronLeft,
  ClipboardList,
  Clock,
  Edit,
  FileText,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Info,
  Maximize2,
  Mic,
  Minimize2,
  Paperclip,
  Plus,
  Server,
  Sparkles,
  StopCircle,
  Trash2,
  Upload,
  X,
  Zap,
} from "lucide-react-native";
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  FlatList,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import {
  KeyboardController,
  useKeyboardState,
} from "react-native-keyboard-controller";
import Animated, {
  FadeIn,
  FadeOut,
  LinearTransition,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import {
  enableQuoteSelection,
  subscribeToQuoteSelection,
} from "quote-selection";

import { ComposerTip } from "@/components/chat/composer-tip";
import { ContextBreakdownView } from "@/components/chat/context-breakdown";
import { useStarterPrompts } from "@/modules/chat/use-starter-prompts";
import { CodeBlock, CodeBlockContent } from "@/components/ui/code-block";
import { Container } from "@/components/shared/container";
import { SearchBox } from "@/components/shared/search-box";
import { Button } from "@/components/ui/button";
import { WorkspaceThumbnail } from "@/components/ui/workspace-thumbnail";
import { WorkspaceVideoThumbnail } from "@/components/ui/workspace-video-thumbnail";
import { ChatErrorBoundary } from "@/components/ui/chat-error-boundary";
import { ChatMessage } from "@/components/ui/chat-message";
import {
  Drawer,
  DrawerBody,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import {
  FileAttachmentCard,
  isPreviewableAttachment,
} from "@/components/ui/file-attachment-card";
import {
  FilePreviewDialog,
  getFilePreviewKind,
} from "@/components/ui/file-preview-dialog";
import { FileRowIcon } from "@/components/ui/file-row-icon";
import { ImagePreviewDrawer } from "@/components/ui/image-preview-drawer";
import { VideoPlayerDialog } from "@/components/ui/video-player-dialog";
import { Input } from "@/components/ui/input";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerList,
  MessageScrollerProvider,
  useMessageScrollerActions,
} from "@/components/ui/message-scroller";
import { Questionnaire } from "@/components/ui/questionnaire";
import { SecretRequest } from "@/components/ui/secret-request-dialog";
import { Separator } from "@/components/ui/separator";
import {
  Trace,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Textarea } from "@/components/ui/textarea";
import { VoiceInputBar } from "@/components/ui/voice-input-bar";
import { CHAT_TEXT_STYLE } from "@/constants/chat-typography";
import { isFolderPickerCancellation } from "@/core/services/external-folder/external-folder-service";
import { loadLibraryCatalog } from "@/core/services/library-service";
import {
  isVideoWorkspaceFile,
  resolveWorkspaceFile,
} from "@/core/services/workspace-file-service";
import { inferMimeType } from "@/core/services/file-names";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useChatKeyboardStyle } from "@/hooks/use-chat-keyboard-style";
import {
  isOpenAiChatGptProvider,
  isOpenAiSubscriptionProvider,
  OPENAI_CHATGPT_PROVIDER_ID,
  OPENAI_CODEX_PROVIDER_ID,
} from "@/modules/providers/openai";
import type {
  AgentConfig,
  ExternalFolderSession,
  McpServerConfig,
  ModelRef,
  PendingInput,
  PendingInputDelivery,
  PendingToolApproval,
  ReasoningEffort,
  SavedPrompt,
  SkillConfig,
  StoredMessage,
  WorkspaceFile,
} from "@/core/types/app-state";
import type { AcpAvailableCommand } from "@/modules/harnesses/acp-client";
import { cn } from "@/core/utils";
import { useAppState } from "@/hooks/use-app-state";
import { useChat } from "@/hooks/use-chat";
import { useChatInfo } from "@/hooks/use-chat-info";
import { useLiveStreamingMessage } from "@/providers/app-state";
import { useConfig } from "@/hooks/use-config";
import { useTheme } from "@/hooks/use-theme";
import { useHarness } from "@/providers/harness-state";
import { useVoiceInput } from "@/hooks/use-voice-input";
import { listPrimaryAgents, resolveAgent } from "@/modules/agents/registry";
import { detectFolderIntent } from "@/modules/chat/folder-intent";
import {
  INIT_COMMAND,
  INIT_COMMAND_LABEL,
  parseInitCommandInput,
} from "@/modules/chat/init-command";
import {
  isToolModeCommandInput,
  TOOL_MODE_COMMANDS,
} from "@/modules/tools/tool-modes";
import { formatFileKindLabel } from "@/modules/files/file-type-label";
import {
  filterLibraryFiles,
  type LibraryCatalog,
  type LibraryCategory,
  type LibraryFile,
} from "@/modules/files/library-catalog";
import { useSharedContent } from "@/modules/share/use-shared-content";
import {
  toolApprovalLabel,
  toolTraceIcon,
} from "@/modules/runtime/tool-label";
import { appendQuote, formatQuotedText } from "@/modules/chat/quote-text";
import { continueComposerList } from "@/modules/chat/composer-lists";
import { splitComposerLinks } from "@/modules/chat/composer-links";
import {
  COMPOSER_HORIZONTAL_PADDING,
  COMPOSER_VERTICAL_PADDING,
  resolveComposerHeight,
  shouldRemeasureComposer,
} from "@/modules/chat/composer-measure";
import { getAssistantResponseFooters } from "@/modules/chat/assistant-response";
import {
  CHATGPT_USAGE_SETTINGS_URL,
  formatUsagePlanLabel,
  formatUsageWindowLabel,
  getProviderUsage,
  resolveCodexUsageAccountId,
  type ProviderUsage,
} from "@/modules/providers/openai-usage";
import { openExternalLink } from "@/modules/chat/open-link";
import {
  isAudioMimeType,
  isVideoMimeType,
  partitionSelectedFiles,
} from "@/modules/runtime/message-conversion";

const REASONING_EFFORT_OPTIONS: {
  value: ReasoningEffort;
  label: string;
  description: string;
}[] = [
  {
    value: "none",
    label: "Off",
    description: "Do not request model reasoning",
  },
  {
    value: "minimal",
    label: "Minimal",
    description: "Use the lowest available reasoning level",
  },
  { value: "low", label: "Low", description: "Use light reasoning" },
  {
    value: "medium",
    label: "Medium",
    description: "Balance reasoning quality and speed (default)",
  },
  { value: "high", label: "High", description: "Use deeper reasoning" },
  {
    value: "xhigh",
    label: "Extra high",
    description: "Use the highest available reasoning level",
  },
];

function getReasoningEffortLabel(effort: ReasoningEffort) {
  return (
    REASONING_EFFORT_OPTIONS.find((option) => option.value === effort)?.label ??
    "Medium"
  );
}

function getComposerTrigger(prompt: string) {
  const match = /(^|\s)([@/])([^\s@/]*)$/.exec(prompt);

  if (!match) {
    return null;
  }

  return {
    kind: match[2] === "@" ? "mention" : "slash",
    query: match[3].toLowerCase(),
  } as const;
}

function clearComposerTrigger(prompt: string) {
  return prompt.replace(/(^|\s)[@/][^\s@/]*$/, "$1").replace(/\s+$/, "");
}

function matchesMenuQuery(
  query: string,
  label: string,
  subtitle?: string,
  keywords: string[] = [],
) {
  if (!query) {
    return true;
  }

  const haystack = [label, subtitle ?? "", ...keywords].join(" ").toLowerCase();
  return haystack.includes(query);
}

function messageKeyExtractor(message: StoredMessage) {
  return message.id;
}

function messageItemType(message: StoredMessage) {
  // Status is not a cell type. Changing it at completion recycles the visible
  // reply, dropping expanded tools/previews and remeasuring all of its media.
  return message.role;
}

function sameMessageRefs(
  left: readonly StoredMessage[],
  right: readonly StoredMessage[],
) {
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

const CHAT_VISIBLE_CONTENT_POSITION = {
  disabled: false,
  // Measure the newest rows first rather than jumping across estimated heights
  // for the entire history after the first layout.
  startRenderingFromBottom: true,
} as const;

function MessageListFooter() {
  return <View className="h-sp-1" />;
}

type ChatMessageRowProps = ComponentProps<typeof ChatMessage> & {
  conversationId: string | null;
};

/**
 * Subscribes to the live token stream per row instead of letting the screen
 * rebuild its whole render tree on every delta. Only the row whose persisted
 * message is the streaming one gets new props; `ChatMessage` is memoized, so
 * every other row skips rendering.
 */
const ChatMessageRow = memo(function ChatMessageRow({
  conversationId,
  message,
  ...props
}: ChatMessageRowProps) {
  const live = useLiveStreamingMessage(conversationId);
  const renderedMessage =
    live && live.messageId === message.id
      ? {
          ...message,
          content: live.content,
          error: live.error,
          metadata: live.metadata ?? message.metadata,
        }
      : message;

  return <ChatMessage {...props} message={renderedMessage} />;
});

function logComposerDebug(label: string, data: Record<string, unknown>) {
  if (!__DEV__) {
    return;
  }
  console.log(`[Composer:${label}]`, JSON.stringify(data));
}

export default function Screen() {
  const harness = useHarness();
  const router = useRouter();
  const theme = useTheme();
  const keyboardVisible = useKeyboardState((state) => state.isVisible);
  const chatKeyboardStyle = useChatKeyboardStyle(keyboardVisible);
  const { error } = useAppState();
  // An empty harness error still renders the destructive border, leaving a thin
  // red line at the bottom of the chat. Only mount the banner for real text.
  const visibleError = error?.trim() ?? "";
  const [infoDrawerOpen, setInfoDrawerOpen] = useState(false);
  const [contextDrawerOpen, setContextDrawerOpen] = useState(false);
  const [composerExpanded, setComposerExpanded] = useState(false);
  const collapseComposer = useCallback(() => {
    setComposerExpanded(false);
  }, []);
  const expandComposer = useCallback(() => {
    setComposerExpanded(true);
  }, []);
  const {
    activeModels,
    activeProviderAccountIds,
    currentModel,
    currentModelSupportsImageGeneration,
    currentModelSupportsImageInput,
    currentModelSupportsAudioInput,
    currentModelSupportsVideoInput,
    currentModelSupportsTools,
    currentSelectedMcpServerIds,
    mcpServers,
    providerAccounts,
    selectModel,
    setCurrentSelectedMcpServerIds,
  } = useConfig();
  const chatInfo = useChatInfo({ enabled: infoDrawerOpen });
  // ChatGPT-plan tokens cannot read plan limits. If the same account also has a
  // Codex sign-in, use that token to show the shared plan windows instead.
  const codexUsageAccountId = useMemo(() => {
    if (chatInfo.currentModel?.providerId !== OPENAI_CHATGPT_PROVIDER_ID) {
      return null;
    }

    const chatGptAccountId =
      activeProviderAccountIds[OPENAI_CHATGPT_PROVIDER_ID] ?? null;
    const chatGptAccount = chatGptAccountId
      ? providerAccounts.find((account) => account.id === chatGptAccountId)
      : null;
    const codexAccounts = providerAccounts.filter(
      (account) => account.providerId === OPENAI_CODEX_PROVIDER_ID,
    );
    const chatGptLabel = chatGptAccount?.label.trim().toLowerCase();

    return resolveCodexUsageAccountId({
      activeCodexAccountId:
        (chatGptLabel
          ? null
          : activeProviderAccountIds[OPENAI_CODEX_PROVIDER_ID]) ?? null,
      chatGptAccountLabel: chatGptLabel,
      codexAccounts,
    });
  }, [
    activeProviderAccountIds,
    chatInfo.currentModel?.providerId,
    providerAccounts,
  ]);
  const starterPrompts = useStarterPrompts();
  const {
    approvePendingToolApproval,
    approvePendingToolApprovalForChat,
    setConversationApprovalMode,
    deviceSharingApprovalMode,
    denyPendingToolApproval,
    clearConversationFolder,
    clearWorkspaceFiles,
    deleteWorkspaceFile,
    approvalConversationId,
    currentConversation,
    currentConversationRunStatus,
    currentExternalFolderSession,
    currentToolApprovalMode,
    currentSelectedFileIds,
    currentSelectedSkillIds,
    editAndResendMessage,
    createSavedPrompt,
    messages,
    messagesHasMore,
    loadOlderMessages,
    pendingInputs,
    cancelPendingInput,
    pendingToolApproval,
    pendingQuestionnaire,
    pendingSecretRequest,
    pickConversationFolder,
    sendMessage,
    stopSending,
    submitPendingQuestionnaire,
    dismissPendingQuestionnaire,
    submitPendingSecretRequest,
    dismissPendingSecretRequest,
    createConversation,
    setCurrentSelectedFileIds,
    setCurrentSelectedSkillIds,
    skills,
    workspaceFiles,
    importFiles,
    ready,
    refreshWorkspaceFiles,
    reasoningEffort,
    savedPrompts,
    setReasoningEffort,
    agents,
    conversations,
    currentSelectedAgentId,
    conversationAgentName,
    selectConversation,
    setConversationAgent,
  } = useChat();

  useEffect(() => {
    setComposerExpanded(false);
  }, [currentConversation?.id]);

  useEffect(() => {
    if (!composerExpanded) return;

    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        setComposerExpanded(false);
        return true;
      },
    );

    return () => subscription.remove();
  }, [composerExpanded]);

  // Load older history only once the user reaches the top of the loaded
  // window; mounting at the end must not backfill the whole transcript.
  const handleMessageScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (!messagesHasMore || harness.active) return;
      const { contentOffset, contentSize, layoutMeasurement } =
        event.nativeEvent;
      if (contentOffset.y > 160) return;
      if (contentSize.height <= layoutMeasurement.height + 1) return;
      void loadOlderMessages();
    },
    [harness.active, loadOlderMessages, messagesHasMore],
  );
  const sqlite = useSQLiteContext();

  // The chat header's folder button opens a drawer of this chat's own media and
  // files instead of leaving the chat for the Library tab. The catalog is
  // reloaded every time the drawer opens so newly generated files show up.
  const [mediaDrawerOpen, setMediaDrawerOpen] = useState(false);
  const [mediaQuery, setMediaQuery] = useState("");
  const [mediaCategory, setMediaCategory] = useState<LibraryCategory>("all");
  const [mediaCatalog, setMediaCatalog] = useState<LibraryCatalog>({
    files: [],
    conversations: [],
  });
  const [mediaLoading, setMediaLoading] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [mediaPreviewFile, setMediaPreviewFile] =
    useState<WorkspaceFile | null>(null);
  const [mediaImage, setMediaImage] = useState<{
    alt: string;
    uri: string;
  } | null>(null);
  const [mediaVideo, setMediaVideo] = useState<{
    displayName: string;
    localUri: string;
    mimeType: string;
  } | null>(null);
  const mediaConversationId =
    harness.linkedConversationId ?? currentConversation?.id;
  // Mirror the newest chat state in a ref so opening the drawer reads live
  // messages without reloading the catalog on every streamed token.
  const mediaLive = useRef({
    conversation: currentConversation,
    linkedId: harness.linkedConversationId,
    messages,
  });
  mediaLive.current = {
    conversation: currentConversation,
    linkedId: harness.linkedConversationId,
    messages,
  };
  const mediaLoadGeneration = useRef(0);

  const loadMediaFiles = useCallback(async () => {
    const generation = ++mediaLoadGeneration.current;
    const current = mediaLive.current;

    if (!current.conversation) {
      return;
    }

    setMediaLoading(true);
    setMediaError(null);
    try {
      const catalog = await loadLibraryCatalog(sqlite, {
        conversation: {
          ...current.conversation,
          id: current.linkedId ?? current.conversation.id,
        },
        messages: current.messages,
      });
      if (generation === mediaLoadGeneration.current) {
        setMediaCatalog(catalog);
      }
    } catch (cause) {
      if (generation === mediaLoadGeneration.current) {
        setMediaError(
          cause instanceof Error
            ? cause.message
            : "Could not load this chat's files.",
        );
      }
    } finally {
      if (generation === mediaLoadGeneration.current) {
        setMediaLoading(false);
      }
    }
  }, [sqlite]);

  useEffect(() => {
    if (!mediaDrawerOpen) {
      return;
    }

    setMediaQuery("");
    void loadMediaFiles();
  }, [mediaDrawerOpen, loadMediaFiles]);

  const mediaFiles = useMemo(
    () =>
      mediaConversationId
        ? filterLibraryFiles(mediaCatalog, {
            query: mediaQuery,
            category: mediaCategory,
            conversationId: mediaConversationId,
            showIntermediate: true,
          })
        : [],
    [mediaCatalog, mediaCategory, mediaConversationId, mediaQuery],
  );

  const openMediaFile = useCallback((file: LibraryFile) => {
    if (isVideoWorkspaceFile(file)) {
      setMediaVideo({
        displayName: file.displayName,
        localUri: file.uri,
        mimeType: file.mimeType ?? "video/mp4",
      });
      return;
    }

    if (getFilePreviewKind(file) === "image") {
      setMediaImage({ alt: file.displayName, uri: file.uri });
      return;
    }

    setMediaPreviewFile(file);
  }, []);

  const currentConversationBusy =
    currentConversationRunStatus === "queued" ||
    currentConversationRunStatus === "running" ||
    currentConversationRunStatus === "waiting_for_approval" ||
    currentConversationRunStatus === "waiting_for_question" ||
    currentConversationRunStatus === "resumable" ||
    currentConversationRunStatus === "retrying";
  const parentConversation = useMemo(
    () =>
      currentConversation?.relationshipToParent === "subagent" &&
      currentConversation.parentConversationId
        ? (conversations.find(
            (conversation) =>
              conversation.id === currentConversation.parentConversationId,
          ) ?? null)
        : null,
    [conversations, currentConversation],
  );
  const isSubagentConversation =
    currentConversation?.relationshipToParent === "subagent";
  const latestUserMessageId = useMemo(() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (messages[index].role === "user") return messages[index].id;
    }
    return null;
  }, [messages]);
  const latestContextBreakdown = useMemo(() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const breakdown = messages[index].metadata?.contextBreakdown;
      if (breakdown) return breakdown;
    }
    return null;
  }, [messages]);
  // Keep footer props stable across metadata updates: completed rows keep
  // identity (and their memoized markdown) while a reply streams.
  const streamingBlankRef = useRef(new Map<string, StoredMessage>());
  const footerCacheRef = useRef<{
    source: StoredMessage[];
    footers: Map<string, string>;
  } | null>(null);
  const assistantResponseFooters = (() => {
    const blanks = streamingBlankRef.current;
    const liveStreamingIds = new Set<string>();
    const source = messages.map((message) => {
      if (message.status !== "streaming") return message;
      liveStreamingIds.add(message.id);
      const blank = blanks.get(message.id);
      if (
        blank &&
        blank.role === message.role &&
        blank.metadata?.runId === message.metadata?.runId
      ) {
        return blank;
      }
      const nextBlank = { ...message, content: "" };
      blanks.set(message.id, nextBlank);
      return nextBlank;
    });
    for (const id of blanks.keys()) {
      if (!liveStreamingIds.has(id)) blanks.delete(id);
    }

    const cached = footerCacheRef.current;
    if (cached && sameMessageRefs(cached.source, source)) {
      return cached.footers;
    }
    const footers = getAssistantResponseFooters(source);
    footerCacheRef.current = { source, footers };
    return footers;
  })();
  // Prompts waiting for delivery (steer or queue) in the open chat only.
  const currentPendingInputs = useMemo(
    () =>
      pendingInputs.filter(
        (item) => item.conversationId === currentConversation?.id,
      ),
    [currentConversation?.id, pendingInputs],
  );
  const latestUserMessageIdRef = useRef(latestUserMessageId);
  latestUserMessageIdRef.current = latestUserMessageId;
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<string | null>(null);
  const [editNonce, setEditNonce] = useState(0);
  const [insertDraft, setInsertDraft] = useState<string | null>(null);
  const [insertNonce, setInsertNonce] = useState(0);
  const [savePromptTitle, setSavePromptTitle] = useState("");
  const [savePromptContent, setSavePromptContent] = useState("");
  const [savePromptBusy, setSavePromptBusy] = useState(false);
  const [savePromptError, setSavePromptError] = useState<string | null>(null);
  const [savePromptOpen, setSavePromptOpen] = useState(false);

  useEffect(() => {
    setEditDraft(null);
    setEditingMessageId(null);
  }, [currentConversation?.id]);

  const handleEditMessage = useCallback((content: string) => {
    setEditDraft(content);
    setEditNonce((current) => current + 1);
    setEditingMessageId(latestUserMessageIdRef.current);
  }, []);
  const handleSelectStarterPrompt = useCallback((prompt: string) => {
    setInsertDraft(prompt);
    setInsertNonce((current) => current + 1);
  }, []);
  // Content shared from other apps (Android share sheet) is imported into the
  // workspace and attached to the composer; shared text/links are prefilled.
  const handleInsertSharedText = useCallback((text: string) => {
    setInsertDraft(text);
    setInsertNonce((current) => current + 1);
  }, []);

  useSharedContent({ enabled: ready, onInsertText: handleInsertSharedText });
  const handleRegenerate = useCallback(
    (instruction: string) => {
      sendMessage({ content: instruction }).catch((error: unknown) => {
        Alert.alert(
          "Regenerate failed",
          error instanceof Error ? error.message : "Failed to regenerate.",
        );
      });
    },
    [sendMessage],
  );
  const handleSavePrompt = useCallback((content: string) => {
    setSavePromptContent(content);
    setSavePromptTitle("");
    setSavePromptError(null);
    setSavePromptOpen(true);
  }, []);
  const submitSavedPrompt = useCallback(async () => {
    const title = savePromptTitle.trim();
    const content = savePromptContent.trim();
    if (!title || !content) {
      setSavePromptError("Title and prompt text are required.");
      return;
    }

    setSavePromptBusy(true);
    setSavePromptError(null);
    try {
      await createSavedPrompt({ content, title });
      setSavePromptOpen(false);
      setSavePromptContent("");
      setSavePromptTitle("");
    } catch (error) {
      setSavePromptError(
        error instanceof Error ? error.message : "Could not save prompt.",
      );
    } finally {
      setSavePromptBusy(false);
    }
  }, [createSavedPrompt, savePromptContent, savePromptTitle]);
  const handleEditSend = useCallback(
    async (content: string) => {
      const message = messagesRef.current.find(
        (item) => item.id === editingMessageId,
      );

      if (!message) {
        setEditingMessageId(null);
        return;
      }

      const hasSideEffects = messagesRef.current.some(
        (candidate) =>
          candidate.role === "assistant" &&
          candidate.sequence > message.sequence &&
          Boolean(
            candidate.metadata?.toolExecutions?.length ||
            candidate.metadata?.memoryEvents?.length ||
            candidate.metadata?.promptArtifacts?.length ||
            candidate.metadata?.generatedImages?.length,
          ),
      );
      const performEdit = async () => {
        try {
          await editAndResendMessage(message.id, content);
          setEditDraft(null);
          setEditNonce((current) => current + 1);
          setEditingMessageId(null);
        } catch (error) {
          Alert.alert(
            "Edit failed",
            error instanceof Error
              ? error.message
              : "Failed to resend message.",
          );
        }
      };

      if (hasSideEffects) {
        Alert.alert(
          "Previous actions are not undone",
          "Files, memory changes, and other tool actions from the previous response may remain and could run again.",
          [
            { text: "Cancel", style: "cancel" },
            {
              text: "Continue",
              onPress: () => {
                void performEdit();
              },
            },
          ],
        );
        return;
      }

      await performEdit();
    },
    [editAndResendMessage, editingMessageId],
  );
  const handleComposerSend = useCallback(
    async (input: Parameters<typeof sendMessage>[0]) => {
      setComposerExpanded(false);
      await sendMessage(input);
    },
    [sendMessage],
  );
  const handleComposerEditSend = useCallback(
    async (content: string) => {
      setComposerExpanded(false);
      await handleEditSend(content);
    },
    [handleEditSend],
  );
  const handleOpenSettings = useCallback(() => {
    router.push("/settings");
  }, [router]);
  const handleOpenMcpSettings = useCallback(() => {
    router.push("/settings/mcp" as never);
  }, [router]);
  const handleOpenAgentSettings = useCallback(() => {
    router.push(harness.active ? "/settings/harnesses" : "/settings/agents");
  }, [harness.active, router]);
  const handleOpenContext = useCallback(() => {
    setContextDrawerOpen(true);
  }, []);
  const handleUpdateToolApprovalMode = useCallback(
    (mode: "ask" | "auto") => {
      if (approvalConversationId) {
        setConversationApprovalMode(approvalConversationId, mode);
      }

      return Promise.resolve();
    },
    [approvalConversationId, setConversationApprovalMode],
  );
  // `useChat()` returns a new selectConversation per render; a ref keeps the
  // callback identity stable so memoized message rows are not invalidated on
  // every streaming token.
  const selectConversationRef = useRef(selectConversation);
  selectConversationRef.current = selectConversation;
  const handleOpenConversation = useCallback((conversationId: string) => {
    void selectConversationRef.current(conversationId);
  }, []);
  const renderMessage = useCallback(
    ({ item: message }: { item: StoredMessage }) => (
      <ChatMessageRow
        canEditAndResend={
          !harness.active && message.id === latestUserMessageId && !currentConversationBusy
        }
        conversationId={harness.active ? null : currentConversation?.id ?? null}
        message={message}
        runStatus={currentConversationRunStatus}
        showFooter={assistantResponseFooters.has(message.id)}
        speechContent={message.status === "streaming" ? undefined : assistantResponseFooters.get(message.id)}
        onEditMessage={handleEditMessage}
        onOpenConversation={handleOpenConversation}
        onRegenerate={handleRegenerate}
        onSavePrompt={handleSavePrompt}
        workspaceFiles={workspaceFiles}
      />
    ),
    [
      harness.active,
      currentConversation?.id,
      currentConversationBusy,
      currentConversationRunStatus,
      handleEditMessage,
      handleOpenConversation,
      handleRegenerate,
      handleSavePrompt,
      latestUserMessageId,
      assistantResponseFooters,
      workspaceFiles,
    ],
  );
  const chatInputModelOptions = useMemo(
    () =>
      activeModels.map((model) => ({
        label: model.label,
        providerLabel: model.providerLabel,
        ref: model.ref,
      })),
    [activeModels],
  );

  return (
    <ChatErrorBoundary>
      <Animated.View style={[{ flex: 1 }, chatKeyboardStyle]}>
        <Container
          contentClassName="flex-1 gap-sp-1 !px-4"
          contentStyle={keyboardVisible ? { paddingBottom: 8 } : undefined}
          edges={
            keyboardVisible
              ? ["top", "right", "left"]
              : ["top", "right", "bottom", "left"]
          }
          includeBottomTabInset={false}
        >
          {!composerExpanded ? (
            <View className="flex-row items-center justify-between gap-sp-3">
              <View className="flex flex-row">
                <SidebarTrigger accessibilityLabel="Open sidebar" />
                <Button
                  accessibilityLabel="New chat"
                  onPress={() => {
                    createConversation().catch(console.error);
                  }}
                  size="icon"
                  variant="ghost"
                  className="size-10"
                >
                  <Edit color={theme.text} size={22} />
                </Button>
              </View>
              <View className="flex-row items-center">
                {currentConversation ? (
                  <Button
                    accessibilityLabel="Chat media and files"
                    onPress={() => {
                      setMediaDrawerOpen(true);
                    }}
                    size="icon"
                    variant="ghost"
                  >
                    <FolderOpen color={theme.text} size={20} />
                  </Button>
                ) : null}
                <Button
                  accessibilityLabel="Chat info"
                  onPress={() => {
                    setInfoDrawerOpen(true);
                  }}
                  size="icon"
                  variant="ghost"
                >
                  <Info color={theme.text} size={20} />
                </Button>
              </View>
            </View>
          ) : null}

          <View className="relative flex-1">
            <MessageScrollerProvider
              key={currentConversation?.id ?? "new-chat"}
              initialScrollToEnd
            >
              <MessageScroller className="flex-1 rounded-none border-0">
                {!ready ? (
                  <View
                    accessibilityLiveRegion="polite"
                    className="flex-1 items-center justify-center gap-sp-3"
                  >
                    <ActivityIndicator
                      color={theme.textSecondary}
                      size="small"
                    />
                    <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
                      Loading chat…
                    </Text>
                  </View>
                ) : (
                  <>
                    <MessageScrollerList
                      contentContainerClassName="pt-6 pb-11"
                      data={messages}
                      drawDistance={800}
                      getItemType={messageItemType}
                      maintainVisibleContentPosition={CHAT_VISIBLE_CONTENT_POSITION}
                      removeClippedSubviews={false}
                      keyExtractor={messageKeyExtractor}
                      renderItem={renderMessage}
                      onScroll={handleMessageScroll}
                      showsVerticalScrollIndicator={false}
                      ListEmptyComponent={
                        currentModel ? (
                          starterPrompts.enabled &&
                          starterPrompts.prompts.length > 0 ? (
                            <View className="gap-sp-3 py-sp-5">
                              <View>
                                {starterPrompts.prompts.map((starter) => (
                                  <Button
                                    key={starter.label}
                                    className="justify-start"
                                    onPress={() =>
                                      handleSelectStarterPrompt(starter.prompt)
                                    }
                                    variant="ghost"
                                  >
                                    {starter.label}
                                  </Button>
                                ))}
                              </View>
                            </View>
                          ) : null
                        ) : (
                          <View className="px-sp-2 py-sp-8">
                            <Text className="font-sans text-base text-muted-foreground dark:text-muted-foreground-dark">
                              Connect a model to start chatting.
                            </Text>
                          </View>
                        )
                      }
                      ListFooterComponent={MessageListFooter}
                    />
                    {messages.length > 0 ? (
                      <MessageScrollerButton
                        accessibilityLabel="Jump to latest"
                        className="h-10 w-10 rounded-full px-0"
                      >
                        <ArrowDown color={theme.text} size={18} />
                      </MessageScrollerButton>
                    ) : null}
                  </>
                )}
              </MessageScroller>

              {visibleError ? (
                <CodeBlock className="mb-10" size="sm" variant="destructive">
                  <CodeBlockContent wrap accessibilityLabel="Send error">
                    {visibleError}
                  </CodeBlockContent>
                </CodeBlock>
              ) : null}

              {!currentModel && ready ? (
                <Button
                  className="mb-12 w-full shrink-0"
                  onPress={() => {
                    router.push("/settings");
                  }}
                  variant="outline"
                >
                  Open settings
                </Button>
              ) : null}

              <ChatInput
                canSend={ready && currentModel !== null}
                currentModelLabel={
                  currentModel
                    ? `${currentModel.providerLabel} · ${currentModel.label}`
                    : null
                }
                activeModels={chatInputModelOptions}
                currentModelRef={currentModel?.ref ?? null}
                editDraft={editDraft}
                editNonce={editNonce}
                expanded={composerExpanded}
                insertDraft={insertDraft}
                insertNonce={insertNonce}
                importFiles={importFiles}
                loading={currentConversationBusy}
                pendingInputs={currentPendingInputs}
                onCancelPendingInput={cancelPendingInput}
                onEditSend={handleComposerEditSend}
                onExpand={expandComposer}
                onCreateConversation={createConversation}
                onOpenSettings={handleOpenSettings}
                currentExternalFolderSession={currentExternalFolderSession}
                onSend={handleComposerSend}
                onStop={stopSending}
                onCollapse={collapseComposer}
                pickConversationFolder={pickConversationFolder}
                clearConversationFolder={clearConversationFolder}
                clearWorkspaceFiles={clearWorkspaceFiles}
                deleteWorkspaceFile={deleteWorkspaceFile}
                refreshWorkspaceFiles={refreshWorkspaceFiles}
                selectModel={selectModel}
                selectedFileIds={currentSelectedFileIds}
                setSelectedFileIds={setCurrentSelectedFileIds}
                selectedSkillIds={currentSelectedSkillIds}
                setSelectedSkillIds={setCurrentSelectedSkillIds}
                skills={skills}
                supportsImageGeneration={currentModelSupportsImageGeneration}
                supportsImageInput={currentModelSupportsImageInput}
                supportsAudioInput={currentModelSupportsAudioInput}
                supportsVideoInput={currentModelSupportsVideoInput}
                supportsTools={currentModelSupportsTools}
                mcpServers={mcpServers}
                selectedMcpServerIds={currentSelectedMcpServerIds}
                setSelectedMcpServerIds={setCurrentSelectedMcpServerIds}
                onOpenMcpSettings={handleOpenMcpSettings}
                reasoningEffort={reasoningEffort}
                savedPrompts={savedPrompts}
                setReasoningEffort={setReasoningEffort}
                toolApprovalMode={currentToolApprovalMode}
                deviceSharingApprovalMode={deviceSharingApprovalMode}
                updateToolApprovalMode={handleUpdateToolApprovalMode}
                workspaceFiles={workspaceFiles}
                agents={agents}
                harnessAgents={harness.active}
                harnessCommands={harness.commands}
                currentSelectedAgentId={currentSelectedAgentId}
                conversationAgentName={conversationAgentName}
                setConversationAgent={setConversationAgent}
                currentConversationId={currentConversation?.id ?? null}
                onOpenAgentSettings={handleOpenAgentSettings}
                onOpenContext={handleOpenContext}
              />
            </MessageScrollerProvider>
            {!composerExpanded ? (
              <View
                pointerEvents="none"
                style={{
                  position: "absolute",
                  left: 0,
                  right: 0,
                  top: 0,
                  height: 24,
                }}
              >
                <Svg height={24} width="100%">
                  <Defs>
                    <LinearGradient id="fadeTop" x1="0" y1="0" x2="0" y2="1">
                      <Stop
                        offset="0"
                        stopColor={theme.background}
                        stopOpacity={1}
                      />
                      <Stop
                        offset="1"
                        stopColor={theme.background}
                        stopOpacity={0}
                      />
                    </LinearGradient>
                  </Defs>
                  <Rect width="100%" height={24} fill="url(#fadeTop)" />
                </Svg>
              </View>
            ) : null}
          </View>

          <Drawer dismissible={false} open={pendingToolApproval !== null}>
            <DrawerContent
              closeOnOverlayPress={false}
              showCloseButton={false}
              showHandle={false}
            >
              <DrawerHeader>
                <DrawerTitle>Tool approval</DrawerTitle>
                <DrawerDescription>
                  Paused in {pendingToolApproval?.chatTitle ?? "this chat"}{" "}
                  until you decide.
                </DrawerDescription>
              </DrawerHeader>
              <DrawerBody
                className="flex-0"
                contentContainerClassName="gap-sp-3"
              >
                <ApprovalToolCard pendingToolApproval={pendingToolApproval} />
              </DrawerBody>
              <DrawerFooter className="items-center gap-sp-3">
                <View className="w-full flex-row gap-sp-2">
                  <Button
                    className="min-w-0 flex-1"
                    textClassName="text-center"
                    variant="outline"
                    onPress={denyPendingToolApproval}
                  >
                    Deny
                  </Button>
                  <Button
                    className="min-w-0 flex-1"
                    textClassName="text-center"
                    onPress={approvePendingToolApproval}
                  >
                    Allow once
                  </Button>
                </View>
                <Pressable
                  accessibilityRole="button"
                  className="items-center"
                  hitSlop={8}
                  onPress={approvePendingToolApprovalForChat}
                  style={({ pressed }) => (pressed ? { opacity: 0.6 } : null)}
                >
                  <Text className="font-sans text-sm text-muted-foreground underline dark:text-muted-foreground-dark">
                    Allow for chat
                  </Text>
                </Pressable>
              </DrawerFooter>
            </DrawerContent>
          </Drawer>

          {pendingQuestionnaire ? (
            <Questionnaire
              key={pendingQuestionnaire.id}
              questionnaire={pendingQuestionnaire}
              onDismiss={dismissPendingQuestionnaire}
              onSubmit={submitPendingQuestionnaire}
            />
          ) : null}

          {pendingSecretRequest ? (
            <SecretRequest
              key={pendingSecretRequest.id}
              secretRequest={pendingSecretRequest}
              onDismiss={dismissPendingSecretRequest}
              onSubmit={submitPendingSecretRequest}
            />
          ) : null}

          <Drawer onOpenChange={setInfoDrawerOpen} open={infoDrawerOpen}>
            <DrawerContent showCloseButton showHandle>
              <DrawerHeader>
                <DrawerTitle>Chat info</DrawerTitle>
                <DrawerDescription>
                  Model, usage, and context for this conversation.
                </DrawerDescription>
              </DrawerHeader>
              <DrawerBody contentContainerClassName="gap-sp-3 pb-sp-4">
                {isSubagentConversation ? (
                  <InfoSection
                    subtitle="This chat was spawned by another chat and inherits its model, permissions, and context."
                    title="Subagent"
                  >
                    <InfoRow
                      label="Agent"
                      value={
                        currentConversation
                          ? resolveAgent(agents, currentConversation.agentId)
                              .name
                          : "Unknown"
                      }
                    />
                    <InfoRow
                      label="Parent chat"
                      value={parentConversation?.title ?? "Unavailable"}
                    />
                    {parentConversation ? (
                      <Pressable
                        accessibilityRole="button"
                        className="self-start rounded-ui border border-border px-sp-3 py-sp-2 dark:border-border-dark"
                        onPress={() => {
                          setInfoDrawerOpen(false);
                          void selectConversation(parentConversation.id);
                        }}
                      >
                        <Text className="font-sans text-sm font-medium text-foreground dark:text-foreground-dark">
                          Open parent chat
                        </Text>
                      </Pressable>
                    ) : null}
                  </InfoSection>
                ) : null}
                <InfoSection title="Model">
                  <InfoRow
                    label="Provider"
                    value={
                      chatInfo.currentModel?.providerLabel ?? "Unavailable"
                    }
                  />
                  <InfoRow
                    label="Selected model"
                    value={chatInfo.currentModel?.modelLabel ?? "Unavailable"}
                  />
                  <InfoRow
                    label="Reasoning"
                    value={getReasoningEffortLabel(reasoningEffort)}
                  />
                </InfoSection>

                {messages.length === 0 ? null : (
                  <>
                    <InfoSection title="Latest turn">
                      <InfoRow
                        label="Input tokens"
                        value={formatTokenCount(
                          chatInfo.latestTurn?.inputTokens ?? null,
                        )}
                      />
                      <InfoRow
                        label="Output tokens"
                        value={formatTokenCount(
                          chatInfo.latestTurn?.outputTokens ?? null,
                        )}
                      />
                      <InfoRow
                        label="Total tokens"
                        value={formatTokenCount(
                          chatInfo.latestTurn?.totalTokens ?? null,
                        )}
                      />
                    </InfoSection>

                    <InfoSection
                      subtitle={
                        chatInfo.conversationTotals?.isPartial
                          ? "Partial data"
                          : undefined
                      }
                      title="Conversation totals"
                    >
                      <InfoRow
                        label="Input tokens"
                        value={formatTokenCount(
                          chatInfo.conversationTotals?.inputTokens ?? null,
                        )}
                      />
                      <InfoRow
                        label="Output tokens"
                        value={formatTokenCount(
                          chatInfo.conversationTotals?.outputTokens ?? null,
                        )}
                      />
                      <InfoRow
                        label="Total tokens"
                        value={formatTokenCount(
                          chatInfo.conversationTotals?.totalTokens ?? null,
                        )}
                      />
                    </InfoSection>

                    <InfoSection
                      subtitle={
                        chatInfo.latestTurn?.contextIsEstimated
                          ? "Estimated after manual compaction."
                          : "Final model step, after context management. Turn totals include all tool steps."
                      }
                      title="Context"
                    >
                      <InfoRow
                        label="Context window"
                        value={formatTokenCount(
                          chatInfo.latestTurn?.contextWindow ??
                            chatInfo.currentModel?.contextWindow ??
                            null,
                        )}
                      />
                      <InfoRow
                        label="Used"
                        value={formatTokenCount(
                          chatInfo.latestTurn?.contextTokens ?? null,
                        )}
                      />
                      <InfoRow
                        label="Remaining"
                        value={formatTokenCount(
                          chatInfo.latestTurn?.remainingContext ?? null,
                        )}
                      />
                      <InfoRow
                        label="Usage"
                        value={formatPercent(
                          chatInfo.latestTurn?.contextUsagePercent ?? null,
                        )}
                      />
                    </InfoSection>
                  </>
                )}

                {infoDrawerOpen && chatInfo.currentModel &&
                isOpenAiSubscriptionProvider(chatInfo.currentModel.providerId) ? (
                  <ProviderUsageInfo
                    accountId={
                      activeProviderAccountIds[
                        chatInfo.currentModel.providerId
                      ] ?? null
                    }
                    codexAccountId={codexUsageAccountId}
                    providerId={chatInfo.currentModel.providerId}
                  />
                ) : null}

              </DrawerBody>
            </DrawerContent>
          </Drawer>

          <Drawer onOpenChange={setContextDrawerOpen} open={contextDrawerOpen}>
            <DrawerContent showCloseButton showHandle>
              <DrawerHeader>
                <DrawerTitle>Context</DrawerTitle>
                <DrawerDescription>
                  Where the context window went at the start of the latest run.
                </DrawerDescription>
              </DrawerHeader>
              <DrawerBody contentContainerClassName="gap-sp-3 pb-sp-4">
                <ContextBreakdownView
                  breakdown={latestContextBreakdown}
                  compactionCount={chatInfo.compactionHistory.length}
                  modelContextWindow={
                    chatInfo.currentModel?.contextWindow ?? null
                  }
                  modelLabel={chatInfo.currentModel?.modelLabel ?? null}
                  reportedTokens={chatInfo.latestTurn?.contextTokens ?? null}
                />
              </DrawerBody>
            </DrawerContent>
          </Drawer>

          <Drawer
            onOpenChange={setMediaDrawerOpen}
            open={mediaDrawerOpen}
          >
            <DrawerContent showCloseButton showHandle>
              <View className="min-h-0 flex-1 gap-sp-3 pb-sp-4">
                <SearchBox
                  accessibilityLabel="Search this chat's media and files"
                  autoCapitalize="none"
                  autoCorrect={false}
                  onChangeText={setMediaQuery}
                  placeholder="Search files"
                  value={mediaQuery}
                />

                <View>
                  <ScrollView
                    contentContainerStyle={{ gap: 8 }}
                    horizontal
                    showsHorizontalScrollIndicator={false}
                  >
                    {MEDIA_CATEGORIES.map((item) => {
                      const active = mediaCategory === item.id;

                      return (
                        <Pressable
                          key={item.id}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          className={cn(
                            "items-center rounded-ui border px-sp-2 py-sp-1",
                            active
                              ? "border-foreground bg-secondary dark:border-foreground-dark dark:bg-secondary-dark"
                              : "border-border bg-card dark:border-border-dark dark:bg-card-dark",
                          )}
                          onPress={() => {
                            setMediaCategory(item.id);
                          }}
                          style={({ pressed }) =>
                            pressed ? { opacity: 0.82 } : null
                          }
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

                {mediaLoading ? (
                  <View className="flex-1 items-center justify-center">
                    <ActivityIndicator color={theme.textSecondary} />
                  </View>
                ) : mediaError ? (
                  <View className="gap-sp-3">
                    <Text
                      accessibilityRole="alert"
                      className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark"
                    >
                      {mediaError}
                    </Text>
                    <Button
                      onPress={() => {
                        void loadMediaFiles();
                      }}
                      variant="secondary"
                    >
                      Retry
                    </Button>
                  </View>
                ) : mediaFiles.length === 0 ? (
                  <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
                    {mediaQuery.trim()
                      ? `No files match “${mediaQuery.trim()}”.`
                      : "No media or files in this chat yet."}
                  </Text>
                ) : (
                  <View className="min-h-0 flex-1 overflow-hidden rounded-card border border-border bg-card dark:border-border-dark dark:bg-card-dark">
                    <FlatList
                      data={mediaFiles}
                      keyExtractor={(file) => file.id}
                      ItemSeparatorComponent={Separator}
                      keyboardShouldPersistTaps="handled"
                      renderItem={({ item: file }) => (
                        <Pressable
                          accessibilityHint="Opens the file"
                          accessibilityLabel={file.displayName}
                          accessibilityRole="button"
                          className="flex-row items-center gap-sp-3 px-sp-4 py-sp-3"
                          onPress={() => {
                            openMediaFile(file);
                          }}
                          style={({ pressed }) =>
                            pressed ? { opacity: 0.72 } : null
                          }
                        >
                          <View className="h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-card bg-secondary dark:bg-secondary-dark">
                            {file.mimeType?.startsWith("image/") ? (
                              <WorkspaceThumbnail
                                size={48}
                                uri={file.uri}
                                style={{
                                  borderRadius: 10,
                                  height: 48,
                                  width: 48,
                                }}
                              />
                            ) : isVideoWorkspaceFile(file) ? (
                              <WorkspaceVideoThumbnail
                                size={48}
                                updatedAt={file.updatedAt}
                                uri={file.uri}
                              />
                            ) : (
                              <FileRowIcon
                                color={theme.text}
                                file={file}
                                size={20}
                              />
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
                              {[
                                formatFileKindLabel(file),
                                typeof file.size === "number"
                                  ? formatMediaBytes(file.size)
                                  : null,
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </Text>
                          </View>
                        </Pressable>
                      )}
                    />
                  </View>
                )}
              </View>
            </DrawerContent>
          </Drawer>

          <Drawer
            onOpenChange={(open) => {
              setSavePromptOpen(open);
              if (!open) setSavePromptError(null);
            }}
            open={savePromptOpen}
          >
            <DrawerContent showCloseButton showHandle>
              <DrawerHeader>
                <DrawerTitle>Save prompt</DrawerTitle>
                <DrawerDescription>
                  Save this response text for reuse in any chat.
                </DrawerDescription>
              </DrawerHeader>
              <DrawerBody contentContainerClassName="gap-sp-3">
                <View className="gap-sp-2">
                  <Text className="font-sans text-sm font-medium text-foreground dark:text-foreground-dark">
                    Title
                  </Text>
                  <Input
                    autoFocus
                    maxLength={80}
                    onChangeText={setSavePromptTitle}
                    placeholder="Professional email"
                    value={savePromptTitle}
                  />
                </View>
                <View className="gap-sp-2">
                  <Text className="font-sans text-sm font-medium text-foreground dark:text-foreground-dark">
                    Prompt text
                  </Text>
                  <Textarea
                    className="min-h-44 max-h-96"
                    onChangeText={setSavePromptContent}
                    placeholder="Write the prompt you want to reuse."
                    value={savePromptContent}
                  />
                </View>
                {savePromptError ? (
                  <Text className="font-sans text-sm text-destructive dark:text-destructive-dark">
                    {savePromptError}
                  </Text>
                ) : null}
              </DrawerBody>
              <DrawerFooter>
                <Button
                  disabled={savePromptBusy}
                  loading={savePromptBusy}
                  onPress={() => {
                    submitSavedPrompt().catch(console.error);
                  }}
                >
                  Save
                </Button>
              </DrawerFooter>
            </DrawerContent>
          </Drawer>

          <FilePreviewDialog
            file={mediaPreviewFile}
            onDismiss={() => setMediaPreviewFile(null)}
          />
          <ImagePreviewDrawer
            onDismiss={() => setMediaImage(null)}
            target={mediaImage}
          />
          <VideoPlayerDialog
            onDismiss={() => setMediaVideo(null)}
            video={mediaVideo}
          />
        </Container>
      </Animated.View>
    </ChatErrorBoundary>
  );
}

/** Compact size label for the chat media drawer's file rows. */
const MEDIA_CATEGORIES: { id: LibraryCategory; label: string }[] = [
  { id: "all", label: "All" },
  { id: "images", label: "Images" },
  { id: "videos", label: "Videos" },
  { id: "docs", label: "Docs" },
  { id: "others", label: "Others" },
];

function formatMediaBytes(bytes: number) {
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

/**
 * The pending tool approval, as a trace row: icon and a "Run <object>"
 * sentence, with the raw input summary beneath (same styling the chat rows
 * show once the tool runs).
 */
function ApprovalToolCard({
  pendingToolApproval,
}: {
  pendingToolApproval: PendingToolApproval | null;
}) {
  const theme = useTheme();
  const label = toolApprovalLabel(
    pendingToolApproval?.toolName ?? "",
    pendingToolApproval?.inputSummary,
  );
  const Icon = toolTraceIcon(pendingToolApproval?.toolName ?? "");

  return (
    <View className="gap-sp-2 rounded-ui border border-border bg-card px-sp-4 py-sp-3 dark:border-border-dark dark:bg-card-dark">
      <Trace>
        <TraceLine>
          <TraceIcon>
            {/* eslint-disable-next-line react-hooks/static-components -- stable module-level lucide icon, no internal hooks */}
            <Icon color={theme.textSecondary} size={16} />
          </TraceIcon>
          <TraceTitle>Run {label}</TraceTitle>
          <TraceDescription>needs approval</TraceDescription>
        </TraceLine>
      </Trace>
      {pendingToolApproval?.inputSummary ? (
        <Text className="font-mono text-xs text-muted-foreground dark:text-muted-foreground-dark">
          {pendingToolApproval.inputSummary}
        </Text>
      ) : null}
    </View>
  );
}

function InfoSection({
  children,
  subtitle,
  title,
}: {
  children: ReactNode;
  subtitle?: string;
  title: string;
}) {
  return (
    <View className="gap-sp-2 rounded-ui border border-border bg-card px-sp-4 py-sp-3 dark:border-border-dark dark:bg-card-dark">
      <View className="gap-1">
        <Text className="font-sans text-sm font-semibold text-foreground dark:text-foreground-dark">
          {title}
        </Text>
        {subtitle ? (
          <Text className="font-sans text-xs text-muted-foreground dark:text-muted-foreground-dark">
            {subtitle}
          </Text>
        ) : null}
      </View>
      {children}
    </View>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row items-center justify-between gap-sp-3">
      <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
        {label}
      </Text>
      <Text className="max-w-44 text-right font-sans text-sm text-foreground dark:text-foreground-dark">
        {value}
      </Text>
    </View>
  );
}

function formatTokenCount(value: number | null) {
  if (value === null || !Number.isFinite(value)) {
    return "Unavailable";
  }

  return Math.round(value).toLocaleString();
}

function formatPercent(value: number | null) {
  if (value === null || !Number.isFinite(value)) {
    return "Unavailable";
  }

  return `${value.toFixed(1)}%`;
}

function UsageWindows({ usage }: { usage: ProviderUsage }) {
  const windows = [usage.primary, usage.secondary].filter(
    (window): window is NonNullable<ProviderUsage["primary"]> =>
      window !== null,
  );

  if (windows.length === 0) {
    return null;
  }

  return (
    <View className="gap-sp-3">
      {windows.map((window, index) => (
        <View className="gap-sp-1" key={index}>
          <View className="flex-row items-center justify-between gap-sp-3">
            <Text className="font-sans text-xs text-muted-foreground dark:text-muted-foreground-dark">
              {formatUsageWindowLabel(window.windowSeconds)}
            </Text>
            <Text className="font-sans text-xs text-foreground dark:text-foreground-dark">
              {window.leftPercent}% left
            </Text>
          </View>
          <View className="h-1.5 overflow-hidden rounded-full bg-muted dark:bg-muted-dark">
            <View
              className="h-full rounded-full bg-foreground dark:bg-foreground-dark"
              style={{ width: `${window.leftPercent}%` }}
            />
          </View>
          {window.resetAt ? (
            <Text className="font-sans text-[11px] text-muted-foreground dark:text-muted-foreground-dark">
              Resets {new Date(window.resetAt).toLocaleString()}
            </Text>
          ) : null}
        </View>
      ))}
    </View>
  );
}

function ManageUsageLink() {
  return (
    <Text
      accessibilityRole="link"
      className="self-start font-sans text-xs text-muted-foreground underline dark:text-muted-foreground-dark"
      onPress={() => {
        openExternalLink(CHATGPT_USAGE_SETTINGS_URL).catch(console.error);
      }}
    >
      Manage usage in ChatGPT settings
    </Text>
  );
}

function ProviderUsageInfo({
  accountId,
  codexAccountId,
  providerId,
}: {
  accountId: string | null;
  codexAccountId: string | null;
  providerId: string;
}) {
  const theme = useTheme();
  const isChatGptPlan = isOpenAiChatGptProvider(providerId);
  // ChatGPT-plan tokens cannot read plan limits. When the same account also has
  // a Codex sign-in, that token can read the shared plan windows.
  const usageProviderId = isChatGptPlan
    ? OPENAI_CODEX_PROVIDER_ID
    : providerId;
  const usageAccountId = isChatGptPlan ? codexAccountId : accountId;
  const canReadLimits = !isChatGptPlan || Boolean(usageAccountId);
  const [usage, setUsage] = useState<ProviderUsage | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable">(
    "loading",
  );

  useEffect(() => {
    if (!canReadLimits) {
      setUsage(null);
      setStatus("unavailable");
      return;
    }

    let cancelled = false;

    setStatus("loading");
    setUsage(null);

    getProviderUsage(usageProviderId, usageAccountId)
      .then((next) => {
        if (cancelled) {
          return;
        }

        setUsage(next);
        setStatus("ready");
      })
      .catch(() => {
        if (!cancelled) {
          setStatus("unavailable");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [canReadLimits, usageAccountId, usageProviderId]);

  const hasWindows = Boolean(usage && (usage.primary || usage.secondary));

  if (status === "loading") {
    return (
      <InfoSection title="Plan usage">
        <View className="flex-row items-center gap-sp-2">
          <ActivityIndicator color={theme.text} size="small" />
          <Text className="font-sans text-xs text-muted-foreground dark:text-muted-foreground-dark">
            Checking usage…
          </Text>
        </View>
      </InfoSection>
    );
  }

  if (!usage || !hasWindows) {
    return null;
  }

  return (
    <InfoSection
      subtitle={formatUsagePlanLabel(usage.plan) ?? undefined}
      title="Plan usage"
    >
      <UsageWindows usage={usage} />
      <ManageUsageLink />
    </InfoSection>
  );
}

const ChatInput = memo(function ChatInput({
  activeModels,
  canSend,
  currentExternalFolderSession,
  currentModelLabel,
  currentModelRef,
  editDraft,
  editNonce,
  expanded,
  importFiles,
  insertDraft,
  insertNonce,
  loading,
  mcpServers,
  onCancelPendingInput,
  onCollapse,
  onCreateConversation,
  onEditSend,
  onExpand,
  onOpenMcpSettings,
  onOpenSettings,
  onSend,
  onStop,
  pendingInputs,
  pickConversationFolder,
  clearConversationFolder,
  clearWorkspaceFiles,
  deleteWorkspaceFile,
  refreshWorkspaceFiles,
  selectModel,
  selectedFileIds,
  selectedMcpServerIds,
  setSelectedMcpServerIds,
  selectedSkillIds,
  setSelectedFileIds,
  setSelectedSkillIds,
  skills,
  supportsImageGeneration,
  supportsImageInput,
  supportsAudioInput,
  supportsVideoInput,
  supportsTools,
  reasoningEffort,
  savedPrompts,
  setReasoningEffort,
  toolApprovalMode,
  deviceSharingApprovalMode,
  updateToolApprovalMode,
  workspaceFiles,
  agents,
  harnessAgents = false,
  harnessCommands,
  currentSelectedAgentId,
  conversationAgentName,
  setConversationAgent,
  currentConversationId,
  onOpenAgentSettings,
  onOpenContext,
}: {
  activeModels: {
    label: string;
    providerLabel: string;
    ref: ModelRef;
  }[];
  canSend: boolean;
  clearConversationFolder: () => Promise<void>;
  clearWorkspaceFiles: () => Promise<void>;
  deleteWorkspaceFile: (fileId: string) => Promise<void>;
  currentExternalFolderSession: ExternalFolderSession | null;
  currentModelLabel: string | null;
  currentModelRef: ModelRef | null;
  editDraft: string | null;
  editNonce: number;
  expanded: boolean;
  /** Full text dropped into the composer by an external trigger (e.g. a starter prompt). */
  insertDraft: string | null;
  insertNonce: number;
  importFiles: typeof useChat extends () => infer T
    ? T extends { importFiles: infer F }
      ? F
      : never
    : never;
  loading: boolean;
  mcpServers: McpServerConfig[];
  /** Prompts awaiting delivery in this conversation (steer/queue inbox). */
  pendingInputs: PendingInput[];
  onCancelPendingInput: (pendingInputId: string) => Promise<void>;
  onCollapse: () => void;
  onCreateConversation: () => Promise<void>;
  onEditSend: (content: string) => Promise<void>;
  onExpand: () => void;
  onOpenMcpSettings: () => void;
  onOpenSettings: () => void;
  onSend: (input: {
    content: string;
    fileContextSource?: "external-folder" | "workspace";
    selectedFileIds?: string[];
    delivery?: PendingInputDelivery;
  }) => Promise<void>;
  onStop: () => Promise<void>;
  pickConversationFolder: () => Promise<ExternalFolderSession>;
  refreshWorkspaceFiles: () => Promise<void>;
  selectModel: (modelRef: ModelRef) => Promise<void>;
  selectedFileIds: string[];
  selectedMcpServerIds: string[] | null;
  setSelectedMcpServerIds: (
    selectedMcpServerIds: string[] | null,
  ) => Promise<void>;
  selectedSkillIds: string[];
  setSelectedFileIds: (selectedFileIds: string[]) => Promise<void>;
  setSelectedSkillIds: (selectedSkillIds: string[]) => Promise<void>;
  skills: SkillConfig[];
  supportsImageGeneration: boolean;
  supportsImageInput: boolean;
  supportsAudioInput: boolean;
  supportsVideoInput: boolean;
  supportsTools: boolean;
  reasoningEffort: ReasoningEffort;
  savedPrompts: SavedPrompt[];
  setReasoningEffort: (effort: ReasoningEffort) => Promise<void>;
  toolApprovalMode: "ask" | "auto";
  deviceSharingApprovalMode: "ask" | "auto" | null;
  updateToolApprovalMode: (mode: "ask" | "auto") => Promise<void>;
  workspaceFiles: WorkspaceFile[];
  agents: AgentConfig[];
  harnessAgents?: boolean;
  harnessCommands?: AcpAvailableCommand[];
  currentSelectedAgentId: string | null;
  conversationAgentName: string;
  setConversationAgent: (
    conversationId: string,
    agentIdOrName: string | null,
  ) => Promise<void>;
  currentConversationId: string | null;
  onOpenAgentSettings: () => void;
  onOpenContext: () => void;
}) {
  const theme = useTheme();
  const colorScheme = useColorScheme();
  const { height: screenHeight } = useWindowDimensions();
  // Keep the trigger menu inside the area the keyboard leaves visible. Some
  // platforms keep the last keyboard height after dismissal, so gate on
  // visibility instead of subtracting a stale value.
  const keyboardVisible = useKeyboardState((state) => state.isVisible);
  const keyboardHeight = useKeyboardState((state) => state.height);
  const { scrollToEnd } = useMessageScrollerActions();
  const sendingRef = useRef(false);
  const composerRef = useRef<TextInput>(null);
  const [prompt, setPrompt] = useState("");
  // Android can deliver the last keystroke after React has already rendered
  // the previous value. Keep a synchronously-updated copy so pressing send
  // never reads a stale, one-character-behind prompt.
  const promptRef = useRef("");
  // Android also echoes the pre-edit native text after we replace the draft
  // (e.g. when inserting the next list marker). Remember what we replaced so
  // the echo cannot undo it.
  const pendingListEditRef = useRef<string | null>(null);
  const [composerContentHeight, setComposerContentHeight] = useState(0);
  const [composerWidth, setComposerWidth] = useState(0);
  // A second, auto-sized TextInput is mounted briefly to measure content that
  // arrived in one shot. A fixed-height field can emit a stale
  // `onContentSizeChange` after a paste and then never lay out again, which is
  // why the composer only grew after another keystroke. The mirror has no fixed
  // height, so its native content size always reflects the current text.
  const [composerMeasureRequest, setComposerMeasureRequest] = useState<{
    id: number;
    text: string;
  } | null>(null);
  const composerMeasureIDRef = useRef(0);
  const composerMeasurePendingRef = useRef(false);
  const composerAuthoritativeRef = useRef<{
    text: string;
    width: number;
  } | null>(null);
  const composerDeferredMeasureRef = useRef<string | null>(null);
  const composerMeasureTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  // Bumped to force a re-mount of the composer field. Android only fires
  // `onContentSizeChange` when a controlled TextInput mounts, not when its
  // value is set programmatically, so a remount is what re-measures the height.
  const [composerKey, setComposerKey] = useState(0);
  const composerLinkScrollY = useSharedValue(0);
  const composerLinkStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -composerLinkScrollY.value }],
  }));
  const composerLinkSegments = useMemo(
    () => splitComposerLinks(prompt),
    [prompt],
  );
  const composerHasLinks =
    prompt.length > 0 && composerLinkSegments.some((segment) => segment.isLink);
  const composerTextColor = composerHasLinks ? "transparent" : theme.text;

  const applyComposerContentHeight = useCallback((height: number) => {
    const next = Math.max(0, Math.ceil(height));
    setComposerContentHeight((current) => (current === next ? current : next));
  }, []);

  const clearComposerMeasureTimeout = useCallback(() => {
    if (composerMeasureTimeoutRef.current) {
      clearTimeout(composerMeasureTimeoutRef.current);
      composerMeasureTimeoutRef.current = null;
    }
  }, []);

  const requestComposerMeasure = useCallback(
    (text: string) => {
      clearComposerMeasureTimeout();
      if (!text.trim()) {
        composerAuthoritativeRef.current = null;
        composerMeasurePendingRef.current = false;
        setComposerMeasureRequest(null);
        setComposerContentHeight(0);
        return;
      }

      if (composerWidth <= 0) {
        // The field has not reported its width yet. Measure as soon as it does
        // instead of guessing line breaks.
        composerDeferredMeasureRef.current = text;
        return;
      }

      composerMeasureIDRef.current += 1;
      composerMeasurePendingRef.current = true;
      composerDeferredMeasureRef.current = null;
      setComposerMeasureRequest({
        id: composerMeasureIDRef.current,
        text,
      });
      // If the mirror never reports (e.g. a platform skips the mount event),
      // stop trusting it as the only source. Real-field events can take over
      // again; a later edit will request a fresh measurement.
      composerMeasureTimeoutRef.current = setTimeout(() => {
        composerMeasurePendingRef.current = false;
        composerMeasureTimeoutRef.current = null;
      }, 400);
    },
    [clearComposerMeasureTimeout, composerWidth],
  );

  const scheduleComposerMeasure = useCallback(
    (text?: string) => {
      // The native field can commit a pasted value after the paste callback.
      // Wait for the next settled frame before reading the draft, so the mirror
      // measures the text that is actually in the field.
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          requestComposerMeasure(text ?? promptRef.current);
        });
      });
    },
    [requestComposerMeasure],
  );

  const setPromptValue = useCallback(
    (next: string | ((current: string) => string)) => {
      const previous = promptRef.current;
      const value =
        typeof next === "function" ? next(previous) : next;
      promptRef.current = value;
      setPrompt(value);

      if (shouldRemeasureComposer(previous, value)) {
        scheduleComposerMeasure(value);
      }
    },
    [scheduleComposerMeasure],
  );

  useEffect(() => {
    if (composerWidth <= 0) {
      return;
    }

    const deferred = composerDeferredMeasureRef.current;
    if (deferred !== null) {
      composerDeferredMeasureRef.current = null;
      requestComposerMeasure(deferred);
    }
  }, [composerWidth, requestComposerMeasure]);

  // A pending safety timeout must not outlive the composer.
  useEffect(
    () => () => {
      clearComposerMeasureTimeout();
    },
    [clearComposerMeasureTimeout],
  );

  // Continue bullets and numbered lists on return, the way a notes app does.
  // The markers stay in the draft because the finished message is markdown.
  const handlePromptChange = useCallback(
    (next: string) => {
      // Android can replay the value the field had before our insert. Treat
      // that exact value as the echo it is, not a user edit that undoes it.
      if (pendingListEditRef.current === next) {
        pendingListEditRef.current = null;
        return;
      }

      pendingListEditRef.current = null;

      const result = continueComposerList(promptRef.current, next);

      if (!result) {
        setPromptValue(next);
        return;
      }

      pendingListEditRef.current = next;
      setPromptValue(result.value);
      // The value update lands on the next commit; move the caret after it so
      // the marker we just inserted does not end up outside the selection.
      requestAnimationFrame(() => {
        composerRef.current?.setSelection(
          result.selection.start,
          result.selection.end,
        );
      });
    },
    [setPromptValue],
  );
  // Pending "Ask agent" quote: highlighted reply text waiting to be sent with
  // the next message. Shown as a preview card above the composer instead of
  // raw markdown in the input.
  const [pendingQuote, setPendingQuote] = useState<{
    preview: string;
    quoted: string;
  } | null>(null);
  const [filesDrawerOpen, setFilesDrawerOpen] = useState(false);
  const [composerActionsOpen, setComposerActionsOpen] = useState(false);
  const composerActionsRotation = useDerivedValue(() =>
    withTiming(composerActionsOpen ? 45 : 0, { duration: 180 }),
  );
  const composerActionsIconStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${composerActionsRotation.value}deg` }],
  }));
  const [attachmentPreview, setAttachmentPreview] =
    useState<WorkspaceFile | null>(null);
  const [attachmentImage, setAttachmentImage] =
    useState<{ alt: string; uri: string } | null>(null);
  const [attachmentVideo, setAttachmentVideo] = useState<{
    displayName: string;
    localUri: string;
    mimeType: string;
  } | null>(null);

  /** Route one selected/sent file like the Library: video → player, image →
   * image drawer, everything else → the file preview dialog. */
  const openAttachment = useCallback((file: WorkspaceFile) => {
    if (isVideoWorkspaceFile(file)) {
      setAttachmentPreview(null);
      setAttachmentVideo({
        displayName: file.displayName,
        localUri: resolveWorkspaceFile(file.relativePath).uri,
        mimeType: file.mimeType ?? "video/mp4",
      });
      return;
    }

    if (getFilePreviewKind(file) === "image") {
      setAttachmentPreview(null);
      setAttachmentImage({
        alt: file.displayName,
        uri: resolveWorkspaceFile(file.relativePath).uri,
      });
      return;
    }

    setAttachmentPreview(file);
  }, []);
  const [modelsDrawerOpen, setModelsDrawerOpen] = useState(false);
  const [reasoningDrawerOpen, setReasoningDrawerOpen] = useState(false);
  const [agentsDrawerOpen, setAgentsDrawerOpen] = useState(false);
  const [skillsDrawerOpen, setSkillsDrawerOpen] = useState(false);
  const [mcpServersDrawerOpen, setMcpServersDrawerOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<
    null | "clear" | "import" | "folder" | "paste" | "photos"
  >(null);
  const [folderDrawerOpen, setFolderDrawerOpen] = useState(false);
  const [deletingFileId, setDeletingFileId] = useState<string | null>(null);
  const [approvalModeDrawerOpen, setApprovalModeDrawerOpen] = useState(false);
  const [slashMenuView, setSlashMenuView] = useState<
    "commands" | "saved-prompts"
  >("commands");
  const [localWorkspaceFiles, setLocalWorkspaceFiles] = useState<
    WorkspaceFile[]
  >([]);
  const [pendingFolderSend, setPendingFolderSend] = useState<null | {
    content: string;
    selectedFileIds: string[];
  }>(null);
  const primaryAgents = useMemo(
    () => harnessAgents
      ? agents.filter((agent) => agent.enabled && !agent.hidden && agent.mode !== "subagent")
      : listPrimaryAgents(agents),
    [agents, harnessAgents],
  );
  const [filesSearch, setFilesSearch] = useState("");
  const [modelsSearch, setModelsSearch] = useState("");
  const [skillsSearch, setSkillsSearch] = useState("");
  const [mcpSearch, setMcpSearch] = useState("");

  useEffect(() => {
    if (editDraft !== null) {
      setPromptValue(editDraft);
      const focusComposer = () => {
        composerRef.current?.focus();
        KeyboardController.setFocusTo("current");
      };

      focusComposer();
      const focusTimeout = setTimeout(() => {
        focusComposer();
      }, 320);

      return () => {
        clearTimeout(focusTimeout);
      };
    }

    setPromptValue("");
  }, [editDraft, editNonce, setPromptValue]);

  // Starter prompts drop a full prompt straight into the composer (rather than
  // sending it). This is separate from the edit flow so it never flips the send
  // button into edit-and-resend mode, and it leaves the composer alone when idle.
  useEffect(() => {
    if (insertDraft === null) return;

    setPromptValue(insertDraft);
    // Remount the field so Android re-measures the inserted content height
    // (programmatic value changes don't emit `onContentSizeChange`).
    setComposerKey((current) => current + 1);
    const focusComposer = () => {
      composerRef.current?.focus();
      KeyboardController.setFocusTo("current");
    };

    // Focus after the remount commits, not before, so the ref points at the
    // live field.
    const focusFrame = requestAnimationFrame(focusComposer);
    const focusTimeout = setTimeout(focusComposer, 320);
    return () => {
      cancelAnimationFrame(focusFrame);
      clearTimeout(focusTimeout);
    };
  }, [insertDraft, insertNonce, setPromptValue]);

  // Native Android text selection offers an "Ask agent" item (see the
  // `quote-selection` Expo module). The highlighted text becomes a pending
  // quote card above the composer and is prepended to the next sent message
  // as a markdown blockquote. While editing a message there is no pending
  // slot, so it appends straight into the draft like before.
  useEffect(() => {
    enableQuoteSelection();

    return subscribeToQuoteSelection((text) => {
      const quoted = formatQuotedText(text);
      if (!quoted) {
        return;
      }

      if (editDraft !== null) {
        setPromptValue((current) => appendQuote(current, quoted));
      } else {
        setPendingQuote({ preview: text.trim(), quoted });
      }

      requestAnimationFrame(() => {
        composerRef.current?.focus();
      });
    });
  }, [editDraft, setPromptValue]);

  useEffect(() => {
    setPendingQuote(null);
  }, [currentConversationId]);

  const maxComposerInputHeight = Math.min(320, screenHeight * 0.35);
  // The native content size can go stale when the field is cleared while
  // blurred (iOS does not always re-emit `onContentSizeChange`), which used to
  // leave an emptied composer stuck at max height until the user typed again.
  // Gating on real content and resetting the measurement on empty keeps the
  // height honest without depending on that event.
  const hasComposerText = prompt.trim().length > 0;
  const composerInputHeight = resolveComposerHeight({
    contentHeight: composerContentHeight,
    hasText: hasComposerText,
    maxHeight: maxComposerInputHeight,
  });
  const composerScrollEnabled =
    hasComposerText && composerContentHeight > maxComposerInputHeight;
  // Trigger menus used to render every row at once, so long slash/mention
  // lists ran past the top of the screen with no way to reach them. Size the
  // menu against the space that is actually visible above the keyboard.
  const composerMenuMaxHeight = Math.min(
    480,
    Math.max(
      240,
      Math.round(
        (screenHeight - (keyboardVisible ? keyboardHeight : 0)) * 0.55,
      ),
    ),
  );

  useEffect(() => {
    if (!hasComposerText) {
      clearComposerMeasureTimeout();
      composerAuthoritativeRef.current = null;
      composerMeasurePendingRef.current = false;
      setComposerMeasureRequest(null);
      setComposerContentHeight(0);
    }
  }, [clearComposerMeasureTimeout, hasComposerText]);

  const composerTrigger = useMemo(() => getComposerTrigger(prompt), [prompt]);

  const voiceInput = useVoiceInput({
    onCancel: () => {},
    onFinal: (transcript) => {
      const clean = transcript.trim();
      if (!clean) {
        return;
      }
      setPromptValue((current) => (current ? `${current} ${clean}` : clean));
      // The composer input remounts once voice mode closes, so focus on the
      // next frame after that render commits.
      requestAnimationFrame(() => {
        composerRef.current?.focus();
      });
    },
  });
  const voiceActive = voiceInput.active;
  const currentLevel = voiceInput.levels.at(-1) ?? 0;

  const modelGroups = useMemo(() => {
    const groups = new Map<string, typeof activeModels>();

    for (const model of activeModels) {
      const providerModels = groups.get(model.providerLabel) ?? [];
      providerModels.push(model);
      groups.set(model.providerLabel, providerModels);
    }

    return [...groups.entries()];
  }, [activeModels]);
  const mergedWorkspaceFiles = useMemo(() => {
    const map = new Map(workspaceFiles.map((file) => [file.id, file]));

    for (const file of localWorkspaceFiles) {
      map.set(file.id, file);
    }

    return [...map.values()].sort((left, right) =>
      right.updatedAt.localeCompare(left.updatedAt),
    );
  }, [localWorkspaceFiles, workspaceFiles]);
  const filesDrawerSize = Math.min(
    Math.floor(screenHeight * 0.9),
    Math.max(420, 380 + mergedWorkspaceFiles.length * 52),
  );

  const fileSearchQuery = filesSearch.trim().toLowerCase();
  const filteredWorkspaceFiles = useMemo(() => {
    if (!fileSearchQuery) {
      return mergedWorkspaceFiles;
    }

    return mergedWorkspaceFiles.filter(
      (file) =>
        file.displayName.toLowerCase().includes(fileSearchQuery) ||
        (file.mimeType ?? "").toLowerCase().includes(fileSearchQuery),
    );
  }, [fileSearchQuery, mergedWorkspaceFiles]);

  const modelSearchQuery = modelsSearch.trim().toLowerCase();
  const filteredModelGroups = useMemo(() => {
    if (!modelSearchQuery) {
      return modelGroups;
    }

    return modelGroups
      .map(
        ([providerLabel, models]) =>
          [
            providerLabel,
            models.filter(
              (model) =>
                model.label.toLowerCase().includes(modelSearchQuery) ||
                providerLabel.toLowerCase().includes(modelSearchQuery),
            ),
          ] as [string, typeof activeModels],
      )
      .filter(([, models]) => models.length > 0);
  }, [modelSearchQuery, modelGroups]);

  const enabledSkills = skills.filter((skill) => skill.enabled);
  const skillSearchQuery = skillsSearch.trim().toLowerCase();
  const filteredEnabledSkills = useMemo(() => {
    if (!skillSearchQuery) {
      return enabledSkills;
    }

    return enabledSkills.filter(
      (skill) =>
        skill.title.toLowerCase().includes(skillSearchQuery) ||
        (skill.description ?? "").toLowerCase().includes(skillSearchQuery),
    );
  }, [enabledSkills, skillSearchQuery]);

  const enabledMcpServers = mcpServers.filter((server) => server.enabled);
  const mcpSearchQuery = mcpSearch.trim().toLowerCase();
  const filteredMcpServers = useMemo(() => {
    if (!mcpSearchQuery) {
      return enabledMcpServers;
    }

    return enabledMcpServers.filter(
      (server) =>
        server.label.toLowerCase().includes(mcpSearchQuery) ||
        server.url.toLowerCase().includes(mcpSearchQuery),
    );
  }, [enabledMcpServers, mcpSearchQuery]);

  useEffect(() => {
    setLocalWorkspaceFiles((current) =>
      current.filter(
        (file) => !workspaceFiles.some((item) => item.id === file.id),
      ),
    );
  }, [workspaceFiles]);

  useEffect(() => {
    if (composerTrigger?.kind !== "slash") {
      setSlashMenuView("commands");
    }
  }, [composerTrigger?.kind]);

  useEffect(() => {
    if (!filesDrawerOpen) {
      return;
    }

    refreshWorkspaceFiles().catch(console.error);
  }, [filesDrawerOpen, refreshWorkspaceFiles]);

  const selectedFiles = mergedWorkspaceFiles
    .filter((file) => selectedFileIds.includes(file.id))
    .sort(
      (left, right) =>
        selectedFileIds.indexOf(left.id) - selectedFileIds.indexOf(right.id),
    );
  const selectedAttachmentBuckets = useMemo(
    () => partitionSelectedFiles(selectedFiles),
    [selectedFiles],
  );
  const activeFolderLabel = currentExternalFolderSession?.displayName ?? null;
  const selectedSkills = enabledSkills.filter((skill) =>
    selectedSkillIds.includes(skill.id),
  );
  const activeMcpServerIds = new Set(
    selectedMcpServerIds === null
      ? enabledMcpServers.map((server) => server.id)
      : selectedMcpServerIds.filter((serverId) =>
          enabledMcpServers.some((server) => server.id === serverId),
        ),
  );

  const toggleMcpServer = async (serverId: string) => {
    if (selectedMcpServerIds === null) {
      await setSelectedMcpServerIds(
        activeMcpServerIds.has(serverId)
          ? enabledMcpServers
              .map((server) => server.id)
              .filter((id) => id !== serverId)
          : [
              ...new Set([
                ...enabledMcpServers.map((server) => server.id),
                serverId,
              ]),
            ],
      );
      return;
    }

    await setSelectedMcpServerIds(
      activeMcpServerIds.has(serverId)
        ? selectedMcpServerIds.filter((id) => id !== serverId)
        : [...new Set([...selectedMcpServerIds, serverId])],
    );
  };

  const canAttachSelectedFiles =
    !(selectedAttachmentBuckets.imageFiles.length > 0 && !supportsImageInput) &&
    !(
      selectedAttachmentBuckets.binaryFiles.some(
        (file) =>
          !isAudioMimeType(file.mimeType) &&
          !isVideoMimeType(file.mimeType),
      ) && !supportsTools
    ) &&
    !(
      selectedAttachmentBuckets.binaryFiles.some((file) =>
        isAudioMimeType(file.mimeType),
      ) &&
      !supportsAudioInput &&
      !supportsTools
    ) &&
    !(
      selectedAttachmentBuckets.binaryFiles.some((file) =>
        isVideoMimeType(file.mimeType),
      ) &&
      !supportsVideoInput &&
      !supportsTools
    );

  const handleGenerate = async () => {
    if (sendingRef.current) {
      logComposerDebug("handle-generate-duplicate", {});
      return;
    }

    const currentPrompt = promptRef.current;
    const cleanPrompt = (
      pendingQuote
        ? appendQuote(currentPrompt, pendingQuote.quoted)
        : currentPrompt
    ).trim();
    if (cleanPrompt.toLowerCase() === "/context") {
      setPromptValue("");
      onOpenContext();
      return;
    }
    if (cleanPrompt.toLowerCase() === "/compact") {
      if (harnessAgents || loading) {
        Alert.alert("Cannot compact now", harnessAgents
          ? "Manage compaction in OpenCode for this session."
          : "Wait for the response to finish, or stop it first.");
        return;
      }
      sendingRef.current = true;
      setPromptValue("");
      try {
        await onSend({ content: "/compact", selectedFileIds: [], fileContextSource: "workspace" });
      } catch (error) {
        setPromptValue(currentPrompt);
        Alert.alert("Could not compact", error instanceof Error ? error.message : String(error));
      } finally {
        sendingRef.current = false;
      }
      return;
    }
    if (!harnessAgents && parseInitCommandInput(cleanPrompt)) {
      if (loading) {
        Alert.alert(
          "Cannot initialize now",
          "Wait for the response to finish, or stop it first.",
        );
        return;
      }
      if (!supportsTools) {
        Alert.alert(
          "Tools required",
          "Switch to a tool-capable model before generating AGENTS.md.",
        );
        return;
      }
      if (conversationAgentName === "plan") {
        Alert.alert(
          "Switch to Build",
          "Plan mode cannot write files. Choose the Build agent, then run /init again.",
        );
        return;
      }
      if (!currentExternalFolderSession) {
        Alert.alert(
          "Choose a folder first",
          "Open the project folder for this chat, then run /init again.",
        );
        return;
      }
      sendingRef.current = true;
      setPromptValue("");
      KeyboardController.dismiss();
      try {
        await onSend({
          content: cleanPrompt,
          fileContextSource: "external-folder",
          selectedFileIds: [],
        });
      } catch (error) {
        setPromptValue(currentPrompt);
        Alert.alert(
          "Could not initialize project",
          error instanceof Error ? error.message : String(error),
        );
      } finally {
        sendingRef.current = false;
      }
      return;
    }
    if (isToolModeCommandInput(cleanPrompt)) {
      // Mode commands change the conversation toolset; they never carry
      // attachments, and they stay usable while a run is streaming.
      sendingRef.current = true;
      setPromptValue("");
      KeyboardController.dismiss();
      try {
        await onSend({
          content: cleanPrompt,
          fileContextSource: "workspace",
          selectedFileIds: [],
        });
      } catch (error) {
        setPromptValue(currentPrompt);
        Alert.alert(
          "Could not change tools",
          error instanceof Error ? error.message : String(error),
        );
      } finally {
        sendingRef.current = false;
      }
      return;
    }
    const folderIntent = detectFolderIntent(cleanPrompt);
    const nextFileContextSource =
      selectedFileIds.length > 0
        ? "workspace"
        : currentExternalFolderSession
          ? "external-folder"
          : folderIntent.requiresFolderAccess
            ? "external-folder"
            : "workspace";

    // While a run is active the send still goes through — sendMessage
    // admits it to the pending inbox as a steer or queue instead of
    // failing, so a blocked send is only about content/permissions.
    if (
      !canSend ||
      (!cleanPrompt && !pendingQuote && selectedFileIds.length === 0) ||
      !canAttachSelectedFiles
    ) {
      const reason = !canSend
        ? "canSend"
        : !canAttachSelectedFiles
          ? "canAttachSelectedFiles"
          : "empty";
      logComposerDebug("handle-generate-blocked", {
        canAttachSelectedFiles,
        canSend,
        cleanPromptLength: cleanPrompt.length,
        hasSelectedFiles: selectedFileIds.length > 0,
        loading,
        promptLength: currentPrompt.length,
        reason,
        selectedFileIds,
      });
      if (__DEV__) {
        Alert.alert(
          "Send blocked",
          `Reason: ${reason}\nloading: ${loading}\ncanSend: ${canSend}\ncanAttach: ${canAttachSelectedFiles}`,
        );
      }
      return;
    }

    const previousPrompt = currentPrompt;
    const previousSelectedFileIds = selectedFileIds;
    const wasBusy = loading;

    if (folderIntent.requiresFolderAccess) {
      if (!supportsTools) {
        Alert.alert(
          "Folder access unavailable",
          "Folder actions need an API-key-backed model. Switch models in Settings first.",
        );
        return;
      }

      if (Platform.OS !== "android") {
        Alert.alert(
          "Folder access unavailable",
          "Picked-folder agent access is Android-only right now. Use @ file actions to work in the app workspace on this platform.",
        );
        return;
      }

      if (!currentExternalFolderSession) {
        setPendingFolderSend({
          content: cleanPrompt,
          selectedFileIds: previousSelectedFileIds,
        });
        setFolderDrawerOpen(true);
        return;
      }
    }

    sendingRef.current = true;
    setPromptValue("");
    setPendingQuote(null);
    KeyboardController.dismiss();

    let clearedSelection: Promise<void> | null = null;
    try {
      scrollToEnd();
      // Do not wait for the selection write before handing the prompt to the
      // provider: on a slow device that database round-trip delayed the user's
      // bubble, and sendMessage already clears the selection in its own
      // snapshot/DB update. The promise is kept so a failed send can restore
      // the attachments only after the clear has settled.
      clearedSelection = setSelectedFileIds([]).catch(console.error);

      await onSend({
        content: cleanPrompt,
        // Mid-run sends always steer: the prompt is injected into the
        // active run at its next safe boundary. There is no queue picker —
        // typing mid-run means redirecting the run now.
        ...(wasBusy
          ? { delivery: "steer" as PendingInputDelivery }
          : {}),
        fileContextSource: nextFileContextSource,
        selectedFileIds: previousSelectedFileIds,
      });
      // Do not jump again after sending finishes: the user may have scrolled
      // up to read while the request or agent run was in progress.
    } catch (sendError) {
      const errorMessage =
        sendError instanceof Error ? sendError.message : String(sendError);
      logComposerDebug("handle-generate-send-error", {
        message: errorMessage,
      });
      Alert.alert("Send failed", errorMessage);
      setPromptValue(previousPrompt);
      // The clear was started without blocking the send. Let it settle before
      // restoring, so a slow write cannot erase the restored attachments.
      if (clearedSelection) await clearedSelection;
      await setSelectedFileIds(previousSelectedFileIds);
    } finally {
      sendingRef.current = false;
    }
  };

  const handleGrantFolderAccess = async () => {
    if (!pendingFolderSend) {
      return;
    }

    setBusyAction("folder");

    try {
      await pickConversationFolder();

      setFolderDrawerOpen(false);
      setPendingFolderSend(null);
      setPromptValue("");
      setPendingQuote(null);
      KeyboardController.dismiss();
      scrollToEnd();
      await setSelectedFileIds([]);
      await onSend({
        content: pendingFolderSend.content,
        fileContextSource: "external-folder",
        selectedFileIds: pendingFolderSend.selectedFileIds,
      });
    } catch (error) {
      if (!isFolderPickerCancellation(error)) {
        Alert.alert(
          "Could not access folder",
          error instanceof Error ? error.message : "Could not select folder.",
        );
      }
    } finally {
      setBusyAction(null);
    }
  };

  const attachImportedFiles = async (imported: WorkspaceFile[]) => {
    setLocalWorkspaceFiles((current) => {
      const map = new Map(current.map((file) => [file.id, file]));
      for (const file of imported) map.set(file.id, file);
      return [...map.values()];
    });
    await setSelectedFileIds([
      ...new Set([...selectedFileIds, ...imported.map((file) => file.id)]),
    ]);
  };

  const handlePickPhotos = async () => {
    if (busyAction || loading || !supportsImageInput) return;
    setBusyAction("photos");
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsMultipleSelection: true,
        quality: 1,
      });
      if (result.canceled) return;
      const imported = await importFiles(
        result.assets.map((asset) => {
          const file = new File(asset.uri);
          const name = asset.fileName || file.name;
          return {
            uri: asset.uri,
            name,
            mimeType: asset.mimeType || file.type || inferMimeType(name),
            size: asset.fileSize ?? file.size,
            lastModified: Date.now(),
          };
        }),
      );
      await attachImportedFiles(imported);
    } catch (error) {
      Alert.alert(
        "Could not attach photos",
        error instanceof Error ? error.message : "Please try again.",
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleImportFiles = async () => {
    if (busyAction) {
      return;
    }

    setBusyAction("import");

    try {
      const result = await DocumentPicker.getDocumentAsync({
        copyToCacheDirectory: true,
        multiple: true,
        type: "*/*",
      });

      if (!result.canceled && result.assets.length > 0) {
        const imported = await importFiles(result.assets);

        await attachImportedFiles(imported);
        setPromptValue((current) => clearComposerTrigger(current));
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handlePaste = async (payload: PasteEventPayload) => {
    if (payload.type !== "images" || payload.uris.length === 0) return;

    if (busyAction || loading) return;

    if (!supportsImageInput) {
      Alert.alert(
        "Image input unavailable",
        "The selected model does not support image attachments.",
      );
      return;
    }

    setBusyAction("paste");

    try {
      const imported = await importFiles(
        payload.uris.map((uri, index) => {
          const file = new File(uri);

          return {
            lastModified: Date.now(),
            mimeType: file.type || "image/png",
            name: file.name || `pasted-image-${Date.now()}-${index + 1}.png`,
            size: file.size,
            uri,
          };
        }),
      );

      setLocalWorkspaceFiles((current) => {
        const map = new Map(current.map((file) => [file.id, file]));
        for (const file of imported) map.set(file.id, file);
        return [...map.values()];
      });
      await setSelectedFileIds([
        ...selectedFileIds,
        ...imported
          .map((file) => file.id)
          .filter((id) => !selectedFileIds.includes(id)),
      ]);
    } catch (error) {
      Alert.alert(
        "Could not paste image",
        error instanceof Error ? error.message : "Please try again.",
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleClearWorkspaceFiles = () => {
    if (mergedWorkspaceFiles.length === 0 || busyAction || loading) {
      return;
    }

    Alert.alert(
      "Clear workspace files?",
      "This permanently deletes all uploaded, created, and generated workspace files.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Clear all",
          style: "destructive",
          onPress: () => {
            setBusyAction("clear");
            clearWorkspaceFiles()
              .then(() => {
                setLocalWorkspaceFiles([]);
                setFilesDrawerOpen(false);
              })
              .catch(console.error)
              .finally(() => {
                setBusyAction(null);
              });
          },
        },
      ],
    );
  };

  const handleDeleteUploadedFile = (file: WorkspaceFile) => {
    if (deletingFileId || loading) {
      return;
    }

    Alert.alert(
      "Delete uploaded file?",
      `${file.displayName} will be permanently deleted.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            setDeletingFileId(file.id);
            deleteWorkspaceFile(file.id)
              .then(() => {
                setLocalWorkspaceFiles((current) =>
                  current.filter((item) => item.id !== file.id),
                );
              })
              .catch(console.error)
              .finally(() => {
                setDeletingFileId(null);
              });
          },
        },
      ],
    );
  };

  const hasSendableContent = Boolean(
    prompt.trim() || pendingQuote || selectedFileIds.length > 0,
  );
  // One primary action beside the mic: Stop while running with an empty
  // composer, Send as soon as there is text, a quote, or an attachment.
  const showStop = loading && !hasSendableContent;
  const sendDisabled =
    !hasSendableContent || !canSend || !canAttachSelectedFiles ||
    (loading && editDraft !== null);
  const primaryActionDisabled = !showStop && sendDisabled;
  const clearTriggerText = useCallback(() => {
    setPromptValue((current) => clearComposerTrigger(current));
  }, [setPromptValue]);
  const mentionMenuItems = useMemo(
    () =>
      [
        {
          id: "select-file",
          icon: <FolderOpen color={theme.text} size={16} />,
          label: "Select file",
          onPress: () => {
            clearTriggerText();
            setFilesDrawerOpen(true);
          },
          subtitle: "Choose an uploaded file or upload a new one",
          visible: true,
        },
        {
          disabled: !supportsTools,
          id: "select-folder",
          icon: <FolderOpen color={theme.text} size={16} />,
          label: activeFolderLabel ? "Switch folder" : "Select folder",
          onPress: () => {
            clearTriggerText();
            if (Platform.OS !== "android") {
              Alert.alert(
                "Folder access unavailable",
                "Picked-folder access is Android-only right now.",
              );
              return;
            }

            setBusyAction("folder");
            pickConversationFolder()
              .catch((error) => {
                if (!isFolderPickerCancellation(error)) {
                  Alert.alert(
                    "Could not select folder",
                    error instanceof Error
                      ? error.message
                      : "Could not select folder.",
                  );
                }
              })
              .finally(() => {
                setBusyAction(null);
              });
          },
          subtitle: supportsTools
            ? (activeFolderLabel ?? "Use an external folder for this chat")
            : "Requires a tool-capable model",
          visible: Platform.OS === "android",
        },
        {
          id: "use-workspace",
          icon: <X color={theme.text} size={16} />,
          label: "Use workspace",
          onPress: () => {
            clearTriggerText();
            clearConversationFolder()
              .catch(console.error);
          },
          subtitle: "Stop using the external folder",
          visible: currentExternalFolderSession !== null,
        },
      ]
        .filter((item) => item.visible)
        .map(({ visible: _visible, ...item }) => item),
    [
      activeFolderLabel,
      clearConversationFolder,
      clearTriggerText,
      currentExternalFolderSession,
      pickConversationFolder,
      supportsTools,
      theme.text,
    ],
  );
  const slashMenuItems = useMemo(
    () => {
      const items = [
        {
          disabled: savedPrompts.length === 0,
          id: "saved-prompts",
          icon: <Bookmark color={theme.text} size={16} />,
          label: "Saved prompts",
          onPress: () => {
            setPromptValue((current) => {
              const withoutTrigger = clearComposerTrigger(current);
              return withoutTrigger ? `${withoutTrigger} /` : "/";
            });
            setSlashMenuView("saved-prompts");
          },
          subtitle:
            savedPrompts.length > 0
              ? `${savedPrompts.length} saved prompt${savedPrompts.length === 1 ? "" : "s"}`
              : "No saved prompts",
        },
        {
          id: "tool-permissions",
          icon: <Check color={theme.text} size={16} />,
          label: "Tool permissions",
          onPress: () => {
            clearTriggerText();
            setApprovalModeDrawerOpen(true);
          },
          subtitle:
            toolApprovalMode === "ask"
              ? "Ask before running tools"
              : "Allow tools automatically",
        },
        {
          id: "select-agent",
          icon: <ClipboardList color={theme.text} size={16} />,
          label: "Select agent",
          onPress: () => {
            clearTriggerText();
            setAgentsDrawerOpen(true);
          },
          subtitle:
            conversationAgentName === "build"
              ? "Build agent for this chat"
              : `${conversationAgentName} for this chat`,
        },
        {
          id: "reasoning-level",
          icon: <Brain color={theme.text} size={16} />,
          label: "Reasoning level",
          onPress: () => {
            clearTriggerText();
            setReasoningDrawerOpen(true);
          },
          subtitle: getReasoningEffortLabel(reasoningEffort) + " for this chat",
        },
        {
          id: "select-model",
          icon: <Check color={theme.text} size={16} />,
          label: "Select model",
          onPress: () => {
            clearTriggerText();
            setModelsDrawerOpen(true);
          },
          subtitle: currentModelLabel ?? "Choose the current chat model",
        },
        {
          id: "context",
          icon: <Info color={theme.text} size={16} />,
          label: "Context",
          onPress: () => {
            clearTriggerText();
            onOpenContext();
          },
          subtitle: "See where the context window goes · /context",
        },
        {
          id: "compact",
          icon: <Brain color={theme.text} size={16} />,
          label: "Compact conversation",
          disabled: loading || !canSend || harnessAgents,
          onPress: () => {
            clearTriggerText();
            onSend({ content: "/compact", selectedFileIds: [], fileContextSource: "workspace" })
              .catch((error: unknown) => Alert.alert("Could not compact", error instanceof Error ? error.message : String(error)));
          },
          subtitle: harnessAgents
            ? "Manage compaction in OpenCode"
            : "Summarize context now · /compact",
        },
        ...(harnessAgents
          ? []
          : [
              {
                id: "init-agents",
                icon: <Sparkles color={theme.text} size={16} />,
                label: INIT_COMMAND_LABEL,
                onPress: () => {
                  clearTriggerText();
                  if (loading) {
                    Alert.alert(
                      "Cannot initialize now",
                      "Wait for the response to finish, or stop it first.",
                    );
                    return;
                  }
                  if (!supportsTools) {
                    Alert.alert(
                      "Tools required",
                      "Switch to a tool-capable model before generating AGENTS.md.",
                    );
                    return;
                  }
                  if (conversationAgentName === "plan") {
                    Alert.alert(
                      "Switch to Build",
                      "Plan mode cannot write files. Choose the Build agent, then run /init again.",
                    );
                    return;
                  }
                  if (!currentExternalFolderSession) {
                    Alert.alert(
                      "Choose a folder first",
                      "Open the project folder for this chat, then run /init again.",
                    );
                    return;
                  }
                  onSend({
                    content: INIT_COMMAND,
                    fileContextSource: "external-folder",
                    selectedFileIds: [],
                  }).catch((error: unknown) =>
                    Alert.alert(
                      "Could not initialize project",
                      error instanceof Error ? error.message : String(error),
                    ),
                  );
                },
                subtitle: !supportsTools
                  ? "Needs a tool-capable model · /init"
                  : !currentExternalFolderSession
                    ? "Pick a project folder first · /init"
                    : "Create project instructions · /init",
              },
            ]),
        ...TOOL_MODE_COMMANDS.map((mode) => ({
          id: `tool-mode-${mode.id}`,
          icon:
            mode.id === "video" ? (
              <Film color={theme.text} size={16} />
            ) : mode.id === "docs" ? (
              <FileText color={theme.text} size={16} />
            ) : (
              <X color={theme.text} size={16} />
            ),
          label: mode.label,
          onPress: () => {
            clearTriggerText();
            onSend({
              content: mode.command,
              fileContextSource: "workspace",
              selectedFileIds: [],
            }).catch((error: unknown) =>
              Alert.alert(
                mode.id === "general"
                  ? "Could not reset tools"
                  : "Could not enable tools",
                error instanceof Error ? error.message : String(error),
              ),
            );
          },
          subtitle: mode.subtitle,
        })),
        {
          id: "select-skills",
          icon: <Brain color={theme.text} size={16} />,
          label: "Select skills",
          onPress: () => {
            clearTriggerText();
            setSkillsDrawerOpen(true);
          },
          subtitle:
            selectedSkills.length > 0
              ? `${selectedSkills.length} selected`
              : "Choose chat skills",
        },
        {
          id: "select-mcp-servers",
          icon: <Server color={theme.text} size={16} />,
          label: "Select MCP servers",
          onPress: () => {
            clearTriggerText();
            setMcpServersDrawerOpen(true);
          },
          subtitle:
            enabledMcpServers.length > 0
              ? `${activeMcpServerIds.size} of ${enabledMcpServers.length} servers for this chat`
              : "No enabled MCP servers",
        },
      ];
      const hostItems = (harnessCommands ?? []).map((command) => ({
        id: `harness-command:${command.name}`,
        icon: <Zap color={theme.text} size={16} />,
        label: `/${command.name}`,
        onPress: () => {
          setPromptValue((current) => {
            const withoutTrigger = clearComposerTrigger(current);
            return `${withoutTrigger ? `${withoutTrigger} ` : ""}/${command.name} `;
          });
        },
        subtitle:
          command.description?.trim() ||
          (command.input?.hint
            ? `${command.name} ${command.input.hint}`
            : "Host command"),
      }));
      // Saved prompts stay first; host slash commands follow before the rest.
      return [...items.slice(0, 1), ...hostItems, ...items.slice(1)];
    },
    [
      activeMcpServerIds.size,
      canSend,
      clearTriggerText,
      conversationAgentName,
      currentExternalFolderSession,
      currentModelLabel,
      enabledMcpServers.length,
      harnessAgents,
      harnessCommands,
      loading,
      onSend,
      reasoningEffort,
      savedPrompts.length,
      selectedSkills.length,
      onOpenContext,
      setPromptValue,
      supportsTools,
      toolApprovalMode,
      theme.text,
    ],
  );
  const savedPromptMenuItems = useMemo(
    () => [
      {
        id: "saved-prompts-back",
        icon: <ChevronLeft color={theme.text} size={16} />,
        label: "Back",
        onPress: () => {
          setPromptValue((current) => {
            const withoutTrigger = clearComposerTrigger(current);
            return withoutTrigger ? `${withoutTrigger} /` : "/";
          });
          setSlashMenuView("commands");
        },
        subtitle: "All commands",
      },
      ...savedPrompts.map((savedPrompt) => ({
        id: `saved-prompt:${savedPrompt.id}`,
        icon: <Bookmark color={theme.text} size={16} />,
        label: savedPrompt.title,
        onPress: () => {
          setPromptValue((current) => {
            const withoutTrigger = clearComposerTrigger(current);
            return withoutTrigger
              ? `${withoutTrigger} ${savedPrompt.content}`
              : savedPrompt.content;
          });
        },
        subtitle: savedPrompt.content.replace(/\s+/g, " ").trim(),
      })),
    ],
    [savedPrompts, setPromptValue, theme.text],
  );
  const triggerMenuItems = useMemo(() => {
    if (!composerTrigger) {
      return [];
    }

    const source =
      composerTrigger.kind === "mention"
        ? mentionMenuItems
        : slashMenuView === "saved-prompts"
          ? savedPromptMenuItems
          : slashMenuItems;

    return source.filter(
      (item) =>
        item.id === "saved-prompts-back" ||
        matchesMenuQuery(composerTrigger.query, item.label, item.subtitle, [
          item.id,
        ]),
    );
  }, [
    composerTrigger,
    mentionMenuItems,
    savedPromptMenuItems,
    slashMenuItems,
    slashMenuView,
  ]);

  const attachmentStrip = selectedFiles.length > 0 ? (
          <View className="mx-3 mt-3 p-1">
            <FlatList
              horizontal
              style={{ height: 64 }}
              data={selectedFiles}
              keyExtractor={(file) => file.id}
              initialNumToRender={6}
              maxToRenderPerBatch={6}
              windowSize={3}
              extraData={selectedFileIds}
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{
                alignItems: "center",
                gap: 8,
                paddingHorizontal: 4,
              }}
              renderItem={({ item: file }) => (
                <FileAttachmentCard
                  disabled={
                    !isPreviewableAttachment(file) &&
                    !isVideoWorkspaceFile(file)
                  }
                  file={file}
                  onPress={() => {
                    KeyboardController.dismiss();
                    openAttachment(file);
                  }}
                  onRemove={() => {
                    setSelectedFileIds(
                      selectedFileIds.filter((id) => id !== file.id),
                    ).catch(console.error);
                  }}
                />
              )}
            />
          </View>
        ) : null;

  return (
    <View
      className={cn(
        "relative",
        expanded &&
          "absolute inset-0 z-10 bg-background dark:bg-background-dark",
      )}
    >
      {expanded ? (
        <View className="flex-row items-center justify-between pb-sp-2">
          <Button
            accessibilityLabel="Collapse composer"
            onPress={onCollapse}
            size="icon-xs"
            variant="ghost"
          >
            <Minimize2 color={theme.text} size={20} />
          </Button>
          <Button
            accessibilityLabel="New chat"
            onPress={() => {
              onCollapse();
              onCreateConversation().catch(console.error);
            }}
            size="icon-xs"
            variant="ghost"
          >
            <Edit color={theme.text} size={20} />
          </Button>
        </View>
      ) : null}
      <View className={cn("gap-sp-2", expanded && "flex-1")}>
        {activeFolderLabel ? (
          <View className="self-start rounded-full border border-border bg-card px-sp-3 py-2 dark:border-border-dark dark:bg-card-dark">
            <View className="flex-row items-center gap-sp-2">
              <FolderOpen color={theme.textSecondary} size={14} />
              <Text className="font-sans text-xs text-foreground dark:text-foreground-dark">
                {activeFolderLabel}
              </Text>
              <Pressable
                accessibilityLabel="Remove folder"
                accessibilityRole="button"
                onPress={() => {
                  clearConversationFolder().catch(console.error);
                }}
              >
                <X color={theme.textSecondary} size={14} />
              </Pressable>
            </View>
          </View>
        ) : null}

        {pendingInputs.length > 0 ? (
          <Animated.View
            entering={FadeIn.duration(150)}
            layout={LinearTransition.duration(220)}
            className="overflow-hidden rounded-card border border-border bg-card dark:border-border-dark dark:bg-card-dark"
          >
            {pendingInputs.map((item, index) => (
              <Animated.View
                key={item.id}
                exiting={FadeOut.duration(120)}
                layout={LinearTransition.duration(200)}
              >
                {index > 0 ? <Separator /> : null}
                <View className="flex-row items-center gap-2 px-3 py-2.5">
                  {item.delivery === "steer" ? (
                    <Zap color={theme.accent} size={14} />
                  ) : (
                    <Clock color={theme.textSecondary} size={14} />
                  )}
                  <Text
                    className="min-w-0 flex-1 font-sans text-sm text-foreground dark:text-foreground-dark"
                    numberOfLines={1}
                  >
                    {item.content}
                  </Text>
                  <Text className="font-sans text-xs text-muted-foreground dark:text-muted-foreground-dark">
                    {item.delivery === "steer" ? "Steering" : "Queued"}
                  </Text>
                  <Pressable
                    accessibilityHint="Removes the prompt before it is delivered"
                    accessibilityLabel={
                      item.delivery === "steer"
                        ? "Cancel steering prompt"
                        : "Cancel queued prompt"
                    }
                    accessibilityRole="button"
                    hitSlop={8}
                    onPress={() => {
                      onCancelPendingInput(item.id).catch(console.error);
                    }}
                    style={({ pressed }) =>
                      pressed ? { opacity: 0.6 } : null
                    }
                  >
                    <X color={theme.textSecondary} size={14} />
                  </Pressable>
                </View>
              </Animated.View>
            ))}
          </Animated.View>
        ) : null}

        {composerActionsOpen ? (
          <View className="overflow-hidden rounded-card border border-border bg-card dark:border-border-dark dark:bg-card-dark">
            <ScrollView
              style={{ maxHeight: composerMenuMaxHeight }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {[
                {
                  label: "Photos",
                  icon: <ImageIcon color={theme.text} size={18} />,
                  subtitle: supportsImageInput
                    ? "Choose photos from your library"
                    : "Select a model that supports images",
                  disabled: !supportsImageInput || !!busyAction || loading,
                  onPress: () => {
                    void handlePickPhotos();
                  },
                },
                {
                  label: "Files",
                  icon: <Paperclip color={theme.text} size={18} />,
                  subtitle: "Upload or select workspace files",
                  onPress: () => setFilesDrawerOpen(true),
                },
                ...mentionMenuItems
                  .filter((item) => item.id === "select-folder")
                  .map((item) => ({
                    ...item,
                    label: "Folder",
                    disabled: item.disabled || !!busyAction || loading,
                  })),
                {
                  label: "Skills",
                  icon: <Brain color={theme.text} size={18} />,
                  subtitle: `${selectedSkills.length} selected`,
                  onPress: () => setSkillsDrawerOpen(true),
                },
              ].map((item, index) => (
                <View key={item.label}>
                  {index > 0 ? <Separator /> : null}
                  <ComposerMenuRow
                    {...item}
                    onPress={() => {
                      setComposerActionsOpen(false);
                      item.onPress();
                    }}
                  />
                </View>
              ))}
            </ScrollView>
          </View>
        ) : null}

        {composerTrigger && !composerActionsOpen ? (
          <View className="overflow-hidden rounded-card border border-border bg-card dark:border-border-dark dark:bg-card-dark">
            <ScrollView
              style={{ maxHeight: composerMenuMaxHeight }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {triggerMenuItems.length > 0 ? (
                triggerMenuItems.map((item, index) => (
                  <View key={item.id}>
                    {index > 0 ? <Separator /> : null}
                    <ComposerMenuRow
                      icon={item.icon}
                      disabled={"disabled" in item && item.disabled === true}
                      label={item.label}
                      onPress={item.onPress}
                      subtitle={item.subtitle}
                    />
                  </View>
                ))
              ) : (
                <View className="px-sp-4 py-sp-3">
                  <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
                    No matches
                  </Text>
                </View>
              )}
            </ScrollView>
          </View>
        ) : null}

        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: -40,
            height: 40,
          }}
        >
          <Svg height={40} width="100%">
            <Defs>
              <LinearGradient id="fadeBottom" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={theme.background} stopOpacity={0} />
                <Stop offset="1" stopColor={theme.background} stopOpacity={1} />
              </LinearGradient>
            </Defs>
            <Rect width="100%" height={40} fill="url(#fadeBottom)" />
          </Svg>
        </View>
        <View
          className={cn(
            "relative rounded-3xl bg-white dark:bg-card-dark",
            expanded && "flex-1",
          )}
          style={{
            shadowColor: "#000000",
            shadowOffset: { width: 0, height: 1 },
            shadowOpacity: colorScheme === "dark" ? 0.12 : 0.04,
            shadowRadius: 4,
            elevation: 1,
          }}
        >
          <View
            className={cn(
              "overflow-hidden rounded-3xl",
              expanded && "flex-1",
            )}
          >
          <Animated.View
            key={voiceActive ? "voice" : "text"}
            entering={FadeIn.duration(180)}
            exiting={FadeOut.duration(120)}
            // Animate voice/text switches only. Animating every input height
            // update fights native text measurement and resizes the list again.
            style={{ width: "100%", ...(expanded ? { flex: 1 } : null) }}
          >
            {voiceActive ? (
              <VoiceInputBar
                level={currentLevel}
                onCancel={voiceInput.cancel}
                onConfirm={voiceInput.finish}
                processing={
                  voiceInput.status === "processing" ||
                  voiceInput.status === "starting"
                }
              />
            ) : (
              <>
                {attachmentStrip}
                {pendingQuote ? (
                  <View className="mx-3 mt-3 flex-row items-start gap-2 rounded-2xl border border-border bg-secondary px-3 py-2 dark:border-border-dark dark:bg-secondary-dark">
                    <Text
                      className="min-w-0 flex-1 font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark"
                      numberOfLines={3}
                    >
                      {pendingQuote.preview}
                    </Text>
                    <Pressable
                      accessibilityHint="Removes the quoted text"
                      accessibilityLabel="Remove quote"
                      accessibilityRole="button"
                      onPress={() => {
                        setPendingQuote(null);
                      }}
                      style={({ pressed }) =>
                        pressed ? { opacity: 0.6 } : null
                      }
                    >
                      <X color={theme.textSecondary} size={16} />
                    </Pressable>
                  </View>
                ) : null}
                <View
                  className="relative"
                  style={
                    expanded
                      ? { flex: 1, width: "100%" }
                      : { height: composerInputHeight, width: "100%" }
                  }
                >
                  {composerHasLinks ? (
                    <View
                      pointerEvents="none"
                      className="absolute inset-0 overflow-hidden"
                    >
                      <Animated.Text
                        className="font-sans"
                        style={[
                          {
                            paddingHorizontal: COMPOSER_HORIZONTAL_PADDING,
                            paddingVertical: COMPOSER_VERTICAL_PADDING,
                            ...CHAT_TEXT_STYLE,
                          },
                          composerLinkStyle,
                        ]}
                      >
                        {composerLinkSegments.map((segment, index) => (
                          <Text
                            key={`${index}:${segment.isLink ? "link" : "text"}`}
                            style={{
                              color: segment.isLink
                                ? theme.syntaxFunction
                                : theme.text,
                              textDecorationLine: segment.isLink
                                ? "underline"
                                : "none",
                            }}
                          >
                            {segment.text}
                          </Text>
                        ))}
                      </Animated.Text>
                    </View>
                  ) : null}
                  <TextInputWrapper
                    style={{ height: "100%", width: "100%" }}
                    onLayout={(event) => {
                      const width = Math.round(event.nativeEvent.layout.width);
                      setComposerWidth((current) =>
                        current === width ? current : width,
                      );
                    }}
                    onPaste={(payload) => {
                      if (payload.type === "text") {
                        scheduleComposerMeasure();
                      }
                      handlePaste(payload).catch(console.error);
                    }}
                  >
                    <Textarea
                      key={composerKey}
                      ref={composerRef}
                      className="min-h-0 rounded-full border-0 bg-transparent text-base dark:bg-transparent"
                      onChangeText={handlePromptChange}
                      onFocus={() => setComposerActionsOpen(false)}
                      onScroll={(event) => {
                        composerLinkScrollY.value =
                          event.nativeEvent.contentOffset.y;
                      }}
                      onContentSizeChange={(event) => {
                        // While a paste measurement is in flight (or after it has
                        // already measured this exact draft) the fixed-height
                        // field can still report the pre-edit layout. Ignore that
                        // stale value so it cannot shrink the composer again.
                        if (composerMeasurePendingRef.current) {
                          return;
                        }

                        const authoritative =
                          composerAuthoritativeRef.current;
                        if (
                          authoritative &&
                          authoritative.text === promptRef.current &&
                          authoritative.width === composerWidth
                        ) {
                          return;
                        }

                        applyComposerContentHeight(
                          event.nativeEvent.contentSize.height,
                        );
                      }}
                      placeholder={
                        loading && editDraft === null
                          ? "You can still send messages."
                          : "Type a message..."
                      }
                      returnKeyType="default"
                      scrollEnabled={expanded || composerScrollEnabled}
                      submitBehavior="newline"
                      style={{
                        height: "100%",
                        paddingHorizontal: COMPOSER_HORIZONTAL_PADDING,
                        paddingVertical: COMPOSER_VERTICAL_PADDING,
                        color: composerTextColor,
                        ...CHAT_TEXT_STYLE,
                      }}
                      value={prompt}
                    />
                  </TextInputWrapper>
                </View>
                {composerMeasureRequest ? (
                  <Textarea
                    key={composerMeasureRequest.id}
                    accessibilityElementsHidden
                    accessible={false}
                    autoCorrect={false}
                    className="absolute left-0 top-0 min-h-0 border-0 bg-transparent font-sans text-base dark:bg-transparent"
                    contextMenuHidden
                    importantForAccessibility="no-hide-descendants"
                    onContentSizeChange={(event) => {
                      const { height } = event.nativeEvent.contentSize;
                      const measuredText = composerMeasureRequest.text;
                      if (promptRef.current !== measuredText) {
                        // The draft changed while this mirror was laying out.
                        // Measure the current text instead of applying a stale
                        // height that could shrink or clip the composer.
                        scheduleComposerMeasure(promptRef.current);
                        return;
                      }
                      // This measurement is for exactly this draft and width.
                      // Keep it until the draft changes so a late stale event
                      // from the real field is discarded instead of applied.
                      composerAuthoritativeRef.current = {
                        text: measuredText,
                        width: composerWidth,
                      };
                      composerMeasurePendingRef.current = false;
                      clearComposerMeasureTimeout();
                      applyComposerContentHeight(height);
                      setComposerMeasureRequest(null);
                    }}
                    pointerEvents="none"
                    scrollEnabled={false}
                    showSoftInputOnFocus={false}
                    disabled
                    style={{
                      position: "absolute",
                      left: 0,
                      top: 0,
                      width: composerWidth,
                      opacity: 0,
                      paddingHorizontal: COMPOSER_HORIZONTAL_PADDING,
                      paddingVertical: COMPOSER_VERTICAL_PADDING,
                      ...CHAT_TEXT_STYLE,
                    }}
                    value={composerMeasureRequest.text}
                  />
                ) : null}

                <View className="h-[56px] flex-row items-center gap-2 px-2 pb-2">
                  <Pressable
                    accessibilityLabel={
                      composerActionsOpen
                        ? "Close chat options"
                        : "Add attachments and chat options"
                    }
                    accessibilityRole="button"
                    accessibilityState={{ expanded: composerActionsOpen }}
                    className="h-9 w-9 items-center justify-center rounded-full bg-[#F0F0F3] dark:bg-secondary-dark"
                    hitSlop={6}
                    onPress={() => {
                      KeyboardController.dismiss();
                      setComposerActionsOpen((open) => !open);
                    }}
                    style={({ pressed }) =>
                      pressed ? { opacity: 0.82 } : null
                    }
                  >
                    <Animated.View style={composerActionsIconStyle}>
                      <Plus color={theme.text} size={20} />
                    </Animated.View>
                  </Pressable>

                  <Pressable
                    accessibilityLabel="Select agent"
                    accessibilityRole="button"
                    className="flex-row items-center gap-1 rounded-full bg-[#F0F0F3] px-4 py-2 dark:bg-secondary-dark"
                    onPress={() => {
                      setAgentsDrawerOpen(true);
                    }}
                    style={({ pressed }) =>
                      pressed ? { opacity: 0.82 } : null
                    }
                  >
                    <ClipboardList color={theme.textSecondary} size={14} />
                    <Text
                      className="font-sans text-sm font-medium text-foreground dark:text-foreground-dark"
                      numberOfLines={1}
                    >
                      {conversationAgentName === "build"
                        ? "Build"
                        : conversationAgentName === "plan"
                          ? "Plan"
                          : conversationAgentName}
                    </Text>
                    <ChevronDown color={theme.textSecondary} size={14} />
                  </Pressable>

                  <View className="flex-1" />
                  {!expanded ? (
                    <Pressable
                      accessibilityLabel="Expand composer"
                      accessibilityRole="button"
                      className="h-9 w-9 items-center justify-center rounded-full"
                      hitSlop={8}
                      onPress={() => {
                        setComposerActionsOpen(false);
                        onExpand();
                      }}
                      style={({ pressed }) =>
                        pressed ? { opacity: 0.82 } : null
                      }
                    >
                      <Maximize2 color={theme.textSecondary} size={18} />
                    </Pressable>
                  ) : null}
                  {/* Mid-run sends always steer — no delivery-mode toggle
                      lives in this row. */}
                  {/* Voice stays available while a run is active so a steer
                      can be dictated hands-free. */}
                  <Pressable
                    accessibilityLabel="Start voice input"
                    accessibilityRole="button"
                    className="h-12 w-12 items-center justify-center rounded-full bg-[#F0F0F3] dark:bg-secondary-dark"
                    hitSlop={8}
                    onPress={() => {
                    KeyboardController.dismiss();
                    setComposerActionsOpen(false);
                    voiceInput.start().catch(console.error);
                    }}
                    style={({ pressed }) =>
                      pressed ? { opacity: 0.82 } : null
                    }
                  >
                    <Mic color={theme.text} size={20} />
                  </Pressable>
                  <Pressable
                    accessibilityLabel={
                      showStop
                        ? "Stop generating"
                        : loading ? "Send steering prompt" : "Send message"
                    }
                    accessibilityRole="button"
                    accessibilityState={{ disabled: primaryActionDisabled }}
                    className="h-12 w-12 items-center justify-center rounded-full bg-foreground dark:bg-foreground-dark"
                    disabled={primaryActionDisabled}
                    hitSlop={8}
                    onPress={() => {
                      if (showStop) {
                        KeyboardController.dismiss();
                        onStop().catch(console.error);
                        return;
                      }
                      if (sendDisabled) return;
                      if (editDraft !== null) {
                        const cleanEditPrompt = promptRef.current.trim();
                        if (!cleanEditPrompt) return;
                        KeyboardController.dismiss();
                        onEditSend(cleanEditPrompt).catch(console.error);
                        return;
                      }
                      handleGenerate().catch(console.error);
                    }}
                    style={({ pressed }) => ({
                      opacity: primaryActionDisabled ? 0.5 : pressed ? 0.85 : 1,
                    })}
                  >
                    {showStop ? (
                      <StopCircle color={theme.background} size={20} />
                    ) : (
                      <ArrowUp color={theme.background} size={18} />
                    )}
                  </Pressable>
                </View>
              </>
            )}
          </Animated.View>
          </View>
        </View>

        {expanded ? null : <ComposerTip />}
      </View>

      <FilePreviewDialog
        file={attachmentPreview}
        onDismiss={() => setAttachmentPreview(null)}
      />
      <ImagePreviewDrawer
        target={attachmentImage}
        onDismiss={() => setAttachmentImage(null)}
      />
      <VideoPlayerDialog
        onDismiss={() => setAttachmentVideo(null)}
        video={attachmentVideo}
      />
      <Drawer onOpenChange={setFilesDrawerOpen} open={filesDrawerOpen}>
        <DrawerContent showCloseButton showHandle size={filesDrawerSize}>
          <View className="min-h-0 flex-1 gap-sp-4 pb-sp-4">
            <SearchBox
              onChangeText={setFilesSearch}
              placeholder="Search files"
              value={filesSearch}
            />
            {mergedWorkspaceFiles.length > 0 ? (
              filteredWorkspaceFiles.length > 0 ? (
                <FlatList
                  data={filesDrawerOpen ? filteredWorkspaceFiles : []}
                  keyExtractor={(file) => file.id}
                  // Fill the flex-1 body so the footer stays pinned to the
                  // bottom of the panel. Without this the list is
                  // content-height and the footer floats up, leaving dead
                  // space below it (className isn't interop'd for FlatList).
                  style={{ flex: 1 }}
                  // Rows render flush against each other, which reads as one
                  // merged block. Separator matches the other drawers, which
                  // all use gap-sp-3 (16px) between their rows.
                  ItemSeparatorComponent={() => <View className="h-sp-3" />}
                  initialNumToRender={10}
                  maxToRenderPerBatch={8}
                  windowSize={3}
                  keyboardShouldPersistTaps="handled"
                  extraData={{ selectedFileIds, deletingFileId }}
                  renderItem={({ item: file }) => {
                  const selected = selectedFileIds.includes(file.id);
                  const { binaryFiles, imageFiles } = partitionSelectedFiles([
                    file,
                  ]);
                  const audioVideoFiles = binaryFiles.filter(
                    (entry) =>
                      isAudioMimeType(entry.mimeType) ||
                      isVideoMimeType(entry.mimeType),
                  );
                  const otherBinaryFiles = binaryFiles.filter(
                    (entry) =>
                      !isAudioMimeType(entry.mimeType) &&
                      !isVideoMimeType(entry.mimeType),
                  );
                  const supported =
                    (imageFiles.length === 0 || supportsImageInput) &&
                    (otherBinaryFiles.length === 0 || supportsTools) &&
                    (audioVideoFiles.length === 0 ||
                      supportsTools ||
                      audioVideoFiles.every((entry) =>
                        isAudioMimeType(entry.mimeType)
                          ? supportsAudioInput
                          : supportsVideoInput,
                      ));

                  return (
                    <DrawerSelectRow
                      disabled={!supported && !selected}
                      key={file.id}
                      leading={
                        file.mimeType?.startsWith("image/") ? (
                          <WorkspaceThumbnail
                            size={48}
                            uri={resolveWorkspaceFile(file.relativePath).uri}
                            style={{
                              borderRadius: 10,
                              height: 48,
                              width: 48,
                            }}
                          />
                        ) : (
                          <View className="h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-card bg-secondary dark:bg-secondary-dark">
                            <FileRowIcon
                              color={theme.text}
                              file={file}
                              size={20}
                            />
                          </View>
                        )
                      }
                      onPress={() => {
                        setFilesDrawerOpen(false);
                        setSelectedFileIds(
                          selectedFileIds.includes(file.id)
                            ? selectedFileIds.filter((id) => id !== file.id)
                            : [...selectedFileIds, file.id],
                        ).catch(console.error);
                      }}
                      deleting={deletingFileId === file.id}
                      onDelete={() => {
                        handleDeleteUploadedFile(file);
                      }}
                      selected={selected}
                      subtitle={
                        supported
                          ? formatFileKindLabel(file)
                          : "Not supported with current model"
                      }
                      title={file.displayName}
                    />
                  );
                  }}
                />
              ) : (
                <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
                  No files match “{filesSearch}”.
                </Text>
              )
            ) : (
              <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
                No files in the workspace yet. Upload one below to attach it.
              </Text>
            )}
          </View>
          <DrawerFooter>
            <Button
              leftIcon={<Upload color={theme.text} size={16} />}
              loading={busyAction === "import"}
              onPress={handleImportFiles}
              variant="secondary"
            >
              Upload new file
            </Button>
            <Button
              disabled={mergedWorkspaceFiles.length === 0 || loading}
              leftIcon={<Trash2 color={theme.destructive} size={16} />}
              loading={busyAction === "clear"}
              onPress={handleClearWorkspaceFiles}
              textClassName="text-destructive dark:text-destructive-dark"
              variant="ghost"
            >
              Clear all workspace files
            </Button>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>

      <Drawer
        onOpenChange={(open) => {
          setFolderDrawerOpen(open);

          if (!open) {
            setPendingFolderSend(null);
          }
        }}
        open={folderDrawerOpen}
      >
        <DrawerContent showCloseButton showHandle>
          <DrawerHeader>
            <DrawerTitle>Grant folder access</DrawerTitle>
            <DrawerDescription>
              Choose one folder for this chat only.
            </DrawerDescription>
          </DrawerHeader>

          <DrawerFooter className="border-t-0 pt-0">
            <Button
              loading={busyAction === "folder"}
              onPress={handleGrantFolderAccess}
            >
              Choose folder
            </Button>
            <Button
              onPress={() => {
                setFolderDrawerOpen(false);
                setPendingFolderSend(null);
              }}
              variant="outline"
            >
              Cancel
            </Button>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>

      <Drawer onOpenChange={setReasoningDrawerOpen} open={reasoningDrawerOpen}>
        <DrawerContent showCloseButton showHandle>
          <DrawerHeader>
            <DrawerTitle>Reasoning level</DrawerTitle>
            <DrawerDescription>
              Choose how much reasoning the model should use for this chat.
            </DrawerDescription>
          </DrawerHeader>
          <DrawerBody contentContainerClassName="gap-sp-2 pb-sp-4">
            {REASONING_EFFORT_OPTIONS.map((option) => (
              <DrawerSelectRow
                key={option.value}
                onPress={() => {
                  setReasoningEffort(option.value)
                    .then(() => {
                      setReasoningDrawerOpen(false);
                    })
                    .catch(console.error);
                }}
                selected={reasoningEffort === option.value}
                subtitle={option.description}
                title={option.label}
              />
            ))}
          </DrawerBody>
        </DrawerContent>
      </Drawer>

      <Drawer onOpenChange={setAgentsDrawerOpen} open={agentsDrawerOpen}>
        <DrawerContent showCloseButton showHandle>
          <DrawerHeader>
            <DrawerTitle>Select agent</DrawerTitle>
            <DrawerDescription>
              Choose the agent that runs this chat.
            </DrawerDescription>
          </DrawerHeader>
          <DrawerBody contentContainerClassName="gap-sp-2 pb-sp-4">
            {primaryAgents.map((agent) => (
              <DrawerSelectRow
                key={agent.id}
                onPress={() => {
                  if (!currentConversationId && !harnessAgents) return;
                  setConversationAgent(currentConversationId ?? "", agent.name)
                    .then(() => {
                      setAgentsDrawerOpen(false);
                    })
                    .catch(console.error);
                }}
                selected={
                  harnessAgents
                    ? agent.id === currentSelectedAgentId
                    : resolveAgent(agents, currentSelectedAgentId).name === agent.name
                }
                subtitle={agent.description ?? undefined}
                title={
                  agent.name === "build"
                    ? "Build"
                    : agent.name === "plan"
                      ? "Plan"
                      : agent.name
                }
              />
            ))}
            <DrawerSelectRow
              onPress={() => {
                setAgentsDrawerOpen(false);
                onOpenAgentSettings();
              }}
              selected={false}
              title={harnessAgents ? "Manage harness" : "Manage agents"}
            />
          </DrawerBody>
        </DrawerContent>
      </Drawer>

      <Drawer onOpenChange={setModelsDrawerOpen} open={modelsDrawerOpen}>
        <DrawerContent showCloseButton showHandle>
          <DrawerBody contentContainerClassName="gap-sp-2 pb-sp-4">
            <SearchBox
              onChangeText={setModelsSearch}
              placeholder="Search models"
              value={modelsSearch}
            />
            {activeModels.length > 0 ? (
              filteredModelGroups.length > 0 ? (
                filteredModelGroups.map(([providerLabel, models]) => (
                  <View className="gap-sp-2" key={providerLabel}>
                    <Text className="px-sp-1 pt-sp-2 font-sans text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground dark:text-muted-foreground-dark">
                      {providerLabel}
                    </Text>
                    {models.map((model) => (
                      <DrawerSelectRow
                        key={model.ref}
                        onPress={() => {
                          selectModel(model.ref)
                            .then(() => {
                              setModelsDrawerOpen(false);
                            })
                            .catch((error) => {
                              Alert.alert(
                                "Could not switch model",
                                error instanceof Error
                                  ? error.message
                                  : String(error),
                              );
                            });
                        }}
                        selected={currentModelRef === model.ref}
                        title={model.label}
                      />
                    ))}
                  </View>
                ))
              ) : (
                <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
                  No models match “{modelsSearch}”.
                </Text>
              )
            ) : (
              <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
                No active models
              </Text>
            )}
          </DrawerBody>
          <DrawerFooter>
            <Button
              onPress={() => {
                setModelsDrawerOpen(false);
                onOpenSettings();
              }}
              variant="outline"
            >
              Manage models
            </Button>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>

      <Drawer onOpenChange={setSkillsDrawerOpen} open={skillsDrawerOpen}>
        <DrawerContent showCloseButton showHandle>
          <DrawerBody contentContainerClassName="gap-sp-2 pb-sp-4">
            <SearchBox
              onChangeText={setSkillsSearch}
              placeholder="Search skills"
              value={skillsSearch}
            />
            {enabledSkills.length > 0 ? (
              filteredEnabledSkills.length > 0 ? (
                filteredEnabledSkills.map((skill) => {
                  const selected = selectedSkillIds.includes(skill.id);

                  return (
                    <DrawerSelectRow
                      key={skill.id}
                      onPress={() => {
                        setSelectedSkillIds(
                          selected
                            ? selectedSkillIds.filter((id) => id !== skill.id)
                            : [...selectedSkillIds, skill.id],
                        ).catch(console.error);
                      }}
                      selected={selected}
                      subtitle={
                        skill.autoMatch
                          ? skill.description
                            ? `Auto · ${skill.description}`
                            : "Auto"
                          : (skill.description ?? undefined)
                      }
                      title={skill.title}
                    />
                  );
                })
              ) : (
                <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
                  No skills match “{skillsSearch}”.
                </Text>
              )
            ) : (
              <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
                No enabled skills
              </Text>
            )}
          </DrawerBody>
          <DrawerFooter>
            <Button
              onPress={() => {
                setSkillsDrawerOpen(false);
                onOpenSettings();
              }}
              variant="outline"
            >
              Manage skills
            </Button>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>

      <Drawer
        onOpenChange={setMcpServersDrawerOpen}
        open={mcpServersDrawerOpen}
      >
        <DrawerContent showCloseButton showHandle>
          <DrawerBody contentContainerClassName="gap-sp-2 pb-sp-4">
            <SearchBox
              onChangeText={setMcpSearch}
              placeholder="Search MCP servers"
              value={mcpSearch}
            />
            {enabledMcpServers.length > 0 ? (
              filteredMcpServers.length > 0 ? (
                filteredMcpServers.map((server) => (
                  <DrawerSelectRow
                    key={server.id}
                    onPress={() => {
                      toggleMcpServer(server.id).catch(console.error);
                    }}
                    selected={activeMcpServerIds.has(server.id)}
                    subtitle={server.url}
                    title={server.label}
                  />
                ))
              ) : (
                <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
                  No MCP servers match “{mcpSearch}”.
                </Text>
              )
            ) : (
              <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
                No enabled MCP servers. Enable one in MCP servers settings.
              </Text>
            )}
          </DrawerBody>
          <DrawerFooter>
            <Button
              onPress={() => {
                setMcpServersDrawerOpen(false);
                onOpenMcpSettings();
              }}
              variant="outline"
            >
              Manage MCP servers
            </Button>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>

      <Drawer
        onOpenChange={setApprovalModeDrawerOpen}
        open={approvalModeDrawerOpen}
      >
        <DrawerContent showCloseButton showHandle>
          <DrawerHeader>
            <DrawerTitle>Tool approval</DrawerTitle>
            <DrawerDescription>
              Applies to chat tools and currently shared device tools. Device
              approval applies to all connected harnesses until sharing stops,
              access changes, or the app reloads.
            </DrawerDescription>
          </DrawerHeader>
          <DrawerBody contentContainerClassName="gap-sp-2 pb-sp-4">
            {deviceSharingApprovalMode !== null ? (
              <Text className="font-sans text-sm text-muted-foreground dark:text-muted-foreground-dark">
                Device access: {deviceSharingApprovalMode === "auto"
                  ? "Always allow"
                  : "Always ask"}
              </Text>
            ) : null}
            <DrawerSelectRow
              onPress={() => {
                updateToolApprovalMode("ask")
                  .then(() => {
                    setApprovalModeDrawerOpen(false);
                  })
                  .catch(console.error);
              }}
              selected={toolApprovalMode === "ask"}
              subtitle="Ask before every tool action"
              title="Always ask"
            />
            <DrawerSelectRow
              onPress={() => {
                updateToolApprovalMode("auto")
                  .then(() => {
                    setApprovalModeDrawerOpen(false);
                  })
                  .catch(console.error);
              }}
              selected={toolApprovalMode === "auto"}
              subtitle="Run chat and shared device tools without asking"
              title="Always allow"
            />
          </DrawerBody>
        </DrawerContent>
      </Drawer>
    </View>
  );
});

function ComposerMenuRow({
  icon,
  disabled = false,
  label,
  onPress,
  subtitle,
}: {
  icon: ReactNode;
  disabled?: boolean;
  label: string;
  onPress: () => void;
  subtitle?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      className={cn(
        "flex-row items-center gap-sp-3 px-sp-4 py-sp-3",
        disabled && "opacity-50",
      )}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => (pressed ? { opacity: 0.82 } : null)}
    >
      <View className="h-9 w-9 items-center justify-center rounded-full bg-background dark:bg-background-dark">
        {icon}
      </View>
      <View className="min-w-0 flex-1 gap-1">
        <Text className="font-sans text-sm font-medium text-foreground dark:text-foreground-dark">
          {label}
        </Text>
        {subtitle ? (
          <Text className="font-sans text-xs text-muted-foreground dark:text-muted-foreground-dark">
            {subtitle}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

function DrawerSelectRow({
  deleting = false,
  disabled = false,
  leading,
  onDelete,
  onPress,
  selected,
  subtitle,
  title,
}: {
  deleting?: boolean;
  disabled?: boolean;
  leading?: ReactNode;
  onDelete?: () => void;
  onPress: () => void;
  selected: boolean;
  subtitle?: string;
  title: string;
}) {
  const theme = useTheme();

  return (
    <View
      className={cn(
        "flex-row items-center gap-sp-3 rounded-ui border px-sp-4 py-sp-3",
        selected
          ? "border-foreground bg-secondary dark:border-foreground-dark dark:bg-secondary-dark"
          : "border-border bg-background dark:border-border-dark dark:bg-background-dark",
      )}
    >
      <Pressable
        accessibilityState={{ disabled }}
        accessibilityRole="button"
        className={cn(
          "min-w-0 flex-1 flex-row items-center gap-sp-3",
          disabled && "opacity-50",
        )}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => (pressed ? { opacity: 0.85 } : null)}
      >
        {/* Only reserve the 12×12 leading box when there's something to put
            in it. Rendering it unconditionally left an empty square (and the
            row gap) on rows without a leading icon, e.g. the skills list. */}
        {leading ? (
          <View className="h-12 w-12 shrink-0 overflow-hidden rounded-card">
            {leading}
          </View>
        ) : null}
        <View className="min-w-0 flex-1 gap-1">
          <Text className="font-sans text-base text-foreground dark:text-foreground-dark">
            {title}
          </Text>
          {subtitle ? (
            <Text className="font-sans text-xs text-muted-foreground dark:text-muted-foreground-dark">
              {subtitle}
            </Text>
          ) : null}
        </View>
      </Pressable>
      {onDelete ? (
        <Pressable
          accessibilityLabel={`Delete ${title}`}
          accessibilityRole="button"
          disabled={deleting}
          hitSlop={8}
          onPress={onDelete}
          style={({ pressed }) => ({
            opacity: deleting ? 0.45 : pressed ? 0.7 : 1,
          })}
        >
          <Trash2 color={theme.destructive} size={18} />
        </Pressable>
      ) : null}
    </View>
  );
}
