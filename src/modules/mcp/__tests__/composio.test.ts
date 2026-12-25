import { describe, expect, it } from "vitest";

import {
  COMPOSIO_MCP_URL,
  getComposioToolReadOnly,
  isComposioMcpUrl,
} from "../composio";
import { isMcpToolReadOnly } from "../read-only";

describe("Composio endpoint recognition", () => {
  it.each([
    COMPOSIO_MCP_URL,
    `${COMPOSIO_MCP_URL}/`,
    `${COMPOSIO_MCP_URL}?client=mobile-agent`,
    "https://CONNECT.COMPOSIO.DEV:443/mcp",
  ])("recognizes the shared consumer MCP endpoint: %s", (url) => {
    expect(isComposioMcpUrl(url)).toBe(true);
  });

  it.each([
    "not a URL",
    "http://connect.composio.dev/mcp",
    "https://connect.composio.dev.evil.example/mcp",
    "https://evil.example/connect.composio.dev/mcp",
    "https://connect.composio.dev@evil.example/mcp",
    "https://user:secret@connect.composio.dev/mcp",
    "https://connect.composio.dev:8443/mcp",
    "https://connect.composio.dev/",
    "https://connect.composio.dev/mcp/other",
    "https://backend.composio.dev/mcp",
    "https://mcp.notion.com/mcp",
  ])("does not apply trusted Composio branding to %s", (url) => {
    expect(isComposioMcpUrl(url)).toBe(false);
  });
});

describe("Composio Plan-mode tool filtering", () => {
  it.each(["COMPOSIO_SEARCH_TOOLS", "COMPOSIO_GET_TOOL_SCHEMAS"])(
    "allows catalog/schema discovery: %s",
    (name) => {
      expect(getComposioToolReadOnly(name)).toBe(true);
      expect(isMcpToolReadOnly({ name })).toBe(true);
    },
  );

  it.each([
    "COMPOSIO_MULTI_EXECUTE_TOOL",
    "COMPOSIO_MANAGE_CONNECTIONS",
    "COMPOSIO_WAIT_FOR_CONNECTIONS",
    "COMPOSIO_REMOTE_WORKBENCH",
    "COMPOSIO_REMOTE_BASH_TOOL",
    "COMPOSIO_UNKNOWN_FUTURE_ROUTER",
    "composio_remote_bash_tool",
  ])("blocks execution/connection routers even with read-only hints: %s", (name) => {
    expect(getComposioToolReadOnly(name)).toBe(false);
    expect(
      isMcpToolReadOnly({ name, annotations: { readOnlyHint: true } }),
    ).toBe(false);
  });

  it("keeps normal MCP classification unchanged", () => {
    expect(getComposioToolReadOnly("search_issues")).toBeNull();
    expect(isMcpToolReadOnly({ name: "search_issues" })).toBe(true);
    expect(isMcpToolReadOnly({ name: "send_email" })).toBe(false);
    expect(
      isMcpToolReadOnly({
        name: "custom_tool",
        annotations: { readOnlyHint: true },
      }),
    ).toBe(true);
  });
});
