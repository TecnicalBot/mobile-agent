import type {
    AppSettings,
    AppStateSnapshot,
    ResolvedConfig,
} from "@/core/types/app-state";
import { DEFAULT_BUILT_IN_TOOL_SETTINGS } from "@/modules/config/built-in-tools";
import { DEFAULT_NOTIFICATION_SETTINGS } from "@/modules/notifications/settings";
import { DEFAULT_REMOTE_RENDER_SETTINGS } from "@/modules/preview/remote-render-settings";
import baseAgentSystemPrompt from "@/modules/prompts/text/base-agent.md";

export const REQUEST_INACTIVITY_TIMEOUT_MS = 5 * 60_000;

export const STREAMING_SNAPSHOT_INTERVAL_MS = 96;

/** Messages loaded per page; older history is fetched on demand. */
export const MESSAGE_PAGE_SIZE = 60;

export const BASE_AGENT_SYSTEM_PROMPT = baseAgentSystemPrompt.trim();

export function buildCurrentDateTimeSystemPrompt() {
    const now = new Date();
    return `Current date and time: ${now.toLocaleString()}.`;
}

export function buildConversationTitle(input: string) {
    const normalized = input.replace(/\s+/g, " ").trim();

    if (!normalized) {
        return "New chat";
    }

    return normalized.length > 48
        ? `${normalized.slice(0, 48).trim()}...`
        : normalized;
}

export function normalizeGeneratedConversationTitle(
    text: string,
    fallback: string,
) {
    const title = text
        .split("\n")
        .map((line) => line.trim())
        .find(Boolean)
        ?.replace(/^[#*\-\s"'`]+|[#*\-\s"'`]+$/g, "")
        .replace(/\s+/g, " ")
        .trim();

    if (!title) return fallback;
    return title.length > 60 ? `${title.slice(0, 57).trim()}...` : title;
}

export const EMPTY_SETTINGS: AppSettings = {
    activeConversationId: null,
    activeModelRef: null,
    builtInToolSettings: DEFAULT_BUILT_IN_TOOL_SETTINGS,
    databaseMode: "local",
    databaseUrl: null,
    memoryEnabled: true,
    schedulingEnabled: true,
    themeMode: "system",
    notificationSettings: {
        ...DEFAULT_NOTIFICATION_SETTINGS,
    },
    remoteRender: {
        ...DEFAULT_REMOTE_RENDER_SETTINGS,
    },
};

export const EMPTY_RESOLVED_CONFIG: ResolvedConfig = {
    activeProviderIds: [],
    providers: [],
    modelPresets: [],
    suggestedModelsByProvider: {},
    providerModelDiscovery: {},
    availableModels: [],
    activeModels: [],
    currentModel: null,
    currentModelSupportsImageGeneration: false,
    currentModelSupportsImageInput: false,
    currentModelSupportsAudioInput: false,
    currentModelSupportsVideoInput: false,
    currentModelSupportsTools: false,
    databaseMode: "local",
    databaseUrl: null,
};

export const EMPTY_SNAPSHOT: AppStateSnapshot = {
    activeProviderAccountIds: {},
    agentRuns: [],
    agents: [],
    conversations: [],
    conversationApprovalModes: {},
    conversationApprovedTools: {},
    currentConversation: null,
    currentSelectedAgentId: null,
    currentSelectedFileIds: [],
    currentSelectedMcpServerIds: null,
    currentSelectedSkillIds: [],
    memory: null,
    mcpServers: [],
    messages: [],
    messagesHasMore: false,
    pendingInputs: [],
    plugins: [],
    providerAccounts: [],
    savedPrompts: [],
    schedules: [],
    skills: [],
    workspaceFiles: [],
    resolvedConfig: EMPTY_RESOLVED_CONFIG,
    settings: EMPTY_SETTINGS,
};
