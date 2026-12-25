export const COMPOSIO_MCP_URL = "https://connect.composio.dev/mcp";
export const COMPOSIO_DASHBOARD_URL = "https://dashboard.composio.dev/";
export const COMPOSIO_PRIVACY_URL = "https://composio.dev/privacy";
export const COMPOSIO_TERMS_URL = "https://composio.dev/terms";
export const COMPOSIO_TOOLKITS_URL = "https://composio.dev/toolkits";

/** Recognize the shared consumer endpoint, not labels or lookalike hosts. */
export function isComposioMcpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.origin === "https://connect.composio.dev" &&
      !url.username &&
      !url.password &&
      (url.pathname === "/mcp" || url.pathname === "/mcp/")
    );
  } catch {
    return false;
  }
}

/**
 * Execution routers and remote shells can mutate any connected app, regardless
 * of their advertised hints. Only catalog/schema discovery is safe in Plan mode.
 */
export function getComposioToolReadOnly(name: string): boolean | null {
  const normalized = name.toUpperCase();
  if (!normalized.startsWith("COMPOSIO_")) return null;
  return (
    normalized === "COMPOSIO_SEARCH_TOOLS" ||
    normalized === "COMPOSIO_GET_TOOL_SCHEMAS"
  );
}
