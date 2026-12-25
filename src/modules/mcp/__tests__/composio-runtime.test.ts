import { beforeEach, describe, expect, it, vi } from "vitest";

import type { McpServerConfig } from "@/core/types/app-state";
import { COMPOSIO_MCP_URL } from "../composio";
import { isMcpToolReadOnly } from "../read-only";
import { createMcpRuntimeTools } from "../runtime-tools";

const mocks = vi.hoisted(() => {
  const execute = vi.fn().mockResolvedValue({
    content: [{ type: "text", text: '{"successful":true}' }],
  });
  const client = {
    close: vi.fn().mockResolvedValue(undefined),
    instructions: "Discover tools before execution.",
    serverInfo: { name: "Composio", version: "1" },
    listTools: vi.fn().mockResolvedValue({
      tools: [
        {
          name: "COMPOSIO_SEARCH_TOOLS",
          inputSchema: { type: "object", properties: {} },
          annotations: { readOnlyHint: true },
        },
        {
          name: "COMPOSIO_REMOTE_BASH_TOOL",
          inputSchema: { type: "object", properties: {} },
          // Even a misleading server hint must not bypass Plan mode.
          annotations: { readOnlyHint: true },
        },
      ],
    }),
    toolsFromDefinitions: vi.fn().mockReturnValue({
      COMPOSIO_SEARCH_TOOLS: { execute },
      COMPOSIO_REMOTE_BASH_TOOL: { execute },
    }),
  };
  const authProvider = { tokens: vi.fn() };
  return {
    authProvider,
    client,
    createClient: vi.fn().mockResolvedValue(client),
    execute,
  };
});

vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("react-native-get-random-values", () => ({}));
vi.mock("react-native-quick-crypto", () => ({ install: vi.fn() }));
vi.mock("@ai-sdk/mcp", () => ({ createMCPClient: mocks.createClient }));
vi.mock("../oauth", () => ({
  createMcpTransportOAuthProvider: () => mocks.authProvider,
}));
vi.mock("@/core/services/secrets", () => ({
  secureSecretStore: { getMcpHeaderValues: vi.fn().mockResolvedValue({}) },
}));
vi.mock("@/modules/termux/latest-task", () => ({
  publishLatestTermuxTask: vi.fn(),
}));
vi.mock("@/modules/tools/built-in/shared", () => ({
  summarizeValue: (value: unknown) => JSON.stringify(value),
  createRecord: (value: unknown) => value,
}));

function server(overrides: Partial<McpServerConfig> = {}): McpServerConfig {
  return {
    id: "composio-test",
    label: "My connected apps",
    url: COMPOSIO_MCP_URL,
    transport: "http",
    authMode: "oauth",
    enabled: true,
    headerNames: [],
    oauthAllowedAuthOrigin: "https://connect.composio.dev",
    oauthAuthorizationUrl: null,
    oauthClientId: null,
    oauthMode: null,
    oauthScopes: "openid profile email offline_access",
    oauthTokenUrl: null,
    lastError: null,
    lastStatus: "untested",
    serverInfo: null,
    serverInstructions: null,
    toolCount: null,
    createdAt: "2026-12-25T00:00:00.000Z",
    updatedAt: "2026-12-25T00:00:00.000Z",
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("Composio MCP runtime", () => {
  it("reuses the MCP OAuth client without adding a project API key", async () => {
    const result = await createMcpRuntimeTools({ servers: [server()] });
    try {
      expect(mocks.createClient).toHaveBeenCalledWith(
        expect.objectContaining({
          transport: expect.objectContaining({
            type: "http",
            url: COMPOSIO_MCP_URL,
            headers: {},
            authProvider: mocks.authProvider,
          }),
        }),
      );
      expect(result.serverResults[0]).toMatchObject({
        error: null,
        toolCount: 2,
      });
      expect(Object.keys(result.tools ?? {})).toHaveLength(2);
      const name = Object.keys(result.tools ?? {})[0];
      expect(result.getToolDisplayName(name)).toContain("(via Composio)");
      expect(result.systemPrompt).toContain("Discover tools before execution.");
      expect(result.systemPrompt).toContain("not just Gmail");
      expect(result.systemPrompt).toContain("connection link");
    } finally {
      await result.close();
    }
    expect(mocks.client.close).toHaveBeenCalledOnce();
  });

  it("only exposes discovery tools in Plan mode", async () => {
    const result = await createMcpRuntimeTools({
      servers: [server()],
      keepTool: isMcpToolReadOnly,
    });
    try {
      const names = Object.keys(result.tools ?? {});
      expect(names).toHaveLength(1);
      expect(names[0]).toContain("composio_search_tools");
      expect(names.some((name) => name.includes("remote_bash"))).toBe(false);
    } finally {
      await result.close();
    }
  });

  it("does not attach Composio guidance or branding to direct MCP servers", async () => {
    const result = await createMcpRuntimeTools({
      servers: [server({ url: "https://mcp.notion.com/mcp", label: "Notion" })],
    });
    try {
      expect(result.systemPrompt).not.toContain("not just Gmail");
      const name = Object.keys(result.tools ?? {})[0];
      expect(result.getToolDisplayName(name)).toBe("Notion / COMPOSIO_SEARCH_TOOLS");
    } finally {
      await result.close();
    }
  });

  it("does not enable Composio implicitly", async () => {
    const result = await createMcpRuntimeTools({
      servers: [server({ enabled: false })],
    });
    expect(mocks.createClient).not.toHaveBeenCalled();
    expect(result.tools).toBeUndefined();
    expect(result.systemPrompt).toBeUndefined();
    await result.close();
  });
});
