/**
 * Pure model for agent-generated apps.
 *
 * An "installed app" is just a directory under `<workspace>/apps/<id>/` with an
 * `index.html` entry point and an `app.json` record. Keeping the model in plain
 * functions makes the agent tool, the launcher UI, and tests agree on ids,
 * manifests, and what counts as a safe asset path.
 */

export const APPS_FOLDER = "apps";
export const APP_METADATA_FILE = "app.json";
export const APP_MANIFEST_FILE = "manifest.webmanifest";
export const APP_ICON_FILE = "icon.svg";
export const APP_ENTRY_FILE = "index.html";

export const DEFAULT_ICON = "🧩";
export const DEFAULT_THEME_COLOR = "#5996FF";
export const DEFAULT_BACKGROUND_COLOR = "#FFFFFF";

/** A generated app should stay small enough to write and parse on a phone. */
export const MAX_APP_HTML_CHARS = 2_000_000;
export const MAX_APP_FILE_CHARS = 1_000_000;
export const MAX_APP_FILES = 40;
export const MAX_APP_DESCRIPTION_CHARS = 200;

const RESERVED_ASSET_PATHS = new Set([
  APP_METADATA_FILE,
  APP_MANIFEST_FILE,
  APP_ICON_FILE,
  APP_ENTRY_FILE,
]);

export type AppAssetFile = {
  path: string;
  content: string;
};

export type InstalledApp = {
  id: string;
  name: string;
  description: string | null;
  /** A short emoji/glyph shown in the launcher and on the pinned icon. */
  icon: string;
  themeColor: string;
  backgroundColor: string;
  version: number;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
  sourceConversationId: string | null;
};

export type CreateAppInput = {
  name: string;
  html: string;
  description?: string | null;
  icon?: string | null;
  themeColor?: string | null;
  backgroundColor?: string | null;
  files?: AppAssetFile[] | null;
  /** Pass an existing id to update a previously installed app. */
  appId?: string | null;
  sourceConversationId?: string | null;
};

const APP_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

export function isValidAppId(value: unknown): value is string {
  return typeof value === "string" && APP_ID_PATTERN.test(value);
}

export function normalizeAppId(value: string): string {
  const trimmed = value.trim().toLowerCase();

  if (!isValidAppId(trimmed)) {
    throw new Error(
      "App id must be lowercase letters, numbers and dashes (max 64 characters).",
    );
  }

  return trimmed;
}

/**
 * Lenient id for a caller-supplied value. Models often send a name-like or
 * mixed-case id ("Simple Calculator", "simple_calculator") for a brand-new
 * app, so treat those as a preferred id instead of rejecting the run.
 */
export function coerceAppId(value: unknown): string | null {
  if (typeof value !== "string") return null;

  const trimmed = value.trim();
  if (!trimmed) return null;

  if (APP_ID_PATTERN.test(trimmed)) return trimmed;

  const lower = trimmed.toLowerCase();
  if (APP_ID_PATTERN.test(lower)) return lower;

  return slugifyAppName(trimmed);
}

/**
 * Turns a human name into a URL-safe id. Accents are folded so "Café Notes"
 * becomes "cafe-notes" instead of losing the whole word.
 */
export function slugifyAppName(name: string): string {
  const slug = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");

  if (!slug) return "app";
  return /^[a-z0-9]/.test(slug) ? slug : `app-${slug}`.slice(0, 64);
}

/** Returns `base`, `base-2`, … until it is not in `taken`. */
export function uniqueAppId(base: string, taken: ReadonlySet<string>): string {
  const normalized = isValidAppId(base)
    ? base
    : slugifyAppName(base);

  if (!taken.has(normalized)) return normalized;

  for (let suffix = 2; suffix < 1000; suffix += 1) {
    const candidate = `${normalized.slice(0, 58)}-${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }

  throw new Error("Too many apps with this name. Pick a different name.");
}

export function normalizeAppName(value: unknown): string {
  const name = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";

  if (!name) {
    throw new Error("An app needs a name.");
  }

  return name.slice(0, 80);
}

export function normalizeDescription(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const description = value.trim().replace(/\s+/g, " ");

  return description ? description.slice(0, MAX_APP_DESCRIPTION_CHARS) : null;
}

/** A short emoji/glyph. Empty input falls back to the puzzle piece. */
export function normalizeAppIcon(value: unknown): string {
  if (typeof value !== "string") return DEFAULT_ICON;
  const icon = value.replace(/[\u0000-\u001f\u007f]/g, "").trim();

  return icon ? icon.slice(0, 16) : DEFAULT_ICON;
}

export function normalizeHexColor(value: unknown, fallback: string): string {
  if (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value.trim())) {
    return value.trim().toLowerCase();
  }

  return fallback;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeXml(value: string): string {
  return escapeHtml(value).replace(/'/g, "&apos;");
}

const VIEWPORT_TAG =
  '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">';

/**
 * Makes model output a valid mobile document: wraps bare fragments, adds the
 * doctype/charset/viewport when missing, and refuses empty pages. A page that
 * already has a viewport is left alone so apps can opt into a fixed layout.
 */
export function ensureHtmlDocument(html: string, name: string): string {
  const source = html.trim();

  if (!source) {
    throw new Error("An app needs an index.html document.");
  }

  if (source.length > MAX_APP_HTML_CHARS) {
    throw new Error(
      `index.html is too large (${source.length} chars; limit ${MAX_APP_HTML_CHARS}). Split assets into files instead.`,
    );
  }

  const isFullDocument = /<html[\s>]/i.test(source);
  let document = isFullDocument
    ? source
    : `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(
        name,
      )}</title></head><body>${source}</body></html>`;

  if (!/^<!doctype\s+html>/i.test(document)) {
    document = `<!DOCTYPE html>${document}`;
  }

  document = ensureHeadTag(document);

  if (!/<meta\b[^>]*charset\s*=/i.test(document)) {
    document = document.replace(
      /<head(\s[^>]*)?>/i,
      (head) => `${head}<meta charset="utf-8">`,
    );
  }

  if (!/<meta\b[^>]*name\s*=\s*["']viewport["']/i.test(document)) {
    document = document.replace(
      /<head(\s[^>]*)?>/i,
      (head) => `${head}${VIEWPORT_TAG}`,
    );
  }

  if (
    !/<link\b[^>]*rel\s*=\s*["']manifest["']/i.test(document) &&
    /<head[\s>]/i.test(document)
  ) {
    document = document.replace(
      /<head(\s[^>]*)?>/i,
      (head) => `${head}<link rel="manifest" href="${APP_MANIFEST_FILE}">`,
    );
  }

  return document;
}

function ensureHeadTag(document: string): string {
  if (/<head[\s>]/i.test(document)) return document;

  if (/<html[\s>]/i.test(document)) {
    return document.replace(
      /<html(\s[^>]*)?>/i,
      (html) => `${html}<head></head>`,
    );
  }

  return `<!DOCTYPE html><html><head></head><body>${document}</body></html>`;
}

/**
 * Asset paths must stay inside the app directory. Reject absolute paths,
 * traversal, Windows separators, and files the runtime owns.
 */
export function normalizeAssetPath(value: unknown): string {
  if (typeof value !== "string") {
    throw new Error("Each app file needs a path.");
  }

  const path = value.trim().replace(/\\/g, "/").replace(/^\.\//, "");
  const segments = path.split("/");

  if (
    !path ||
    path.length > 200 ||
    path.startsWith("/") ||
    /^[a-z]:/i.test(path) ||
    segments.some(
      (segment) =>
        !segment || segment === "." || segment === ".." || segment.includes("\u0000"),
    )
  ) {
    throw new Error(
      `Unsafe app file path "${value}". Use a relative path like "assets/app.js".`,
    );
  }

  if (RESERVED_ASSET_PATHS.has(path)) {
    throw new Error(
      `"${path}" is managed by the app runtime. Pass the page as html and the icon as icon.`,
    );
  }

  return path;
}

export function normalizeAssetFiles(files: unknown): AppAssetFile[] {
  if (files === null || files === undefined) return [];
  if (!Array.isArray(files)) {
    throw new Error("files must be an array of { path, content } objects.");
  }
  if (files.length > MAX_APP_FILES) {
    throw new Error(`An app can have at most ${MAX_APP_FILES} files.`);
  }

  const seen = new Set<string>();
  const normalized: AppAssetFile[] = [];

  for (const entry of files) {
    if (!entry || typeof entry !== "object") {
      throw new Error("Each app file needs a path and content.");
    }

    const record = entry as { content?: unknown; path?: unknown };
    const path = normalizeAssetPath(record.path);

    if (seen.has(path)) {
      throw new Error(`Duplicate app file path "${path}".`);
    }
    seen.add(path);

    if (typeof record.content !== "string") {
      throw new Error(`App file "${path}" needs string content.`);
    }
    if (record.content.length > MAX_APP_FILE_CHARS) {
      throw new Error(
        `App file "${path}" is too large (${record.content.length} chars; limit ${MAX_APP_FILE_CHARS}).`,
      );
    }

    normalized.push({ path, content: record.content });
  }

  return normalized;
}

/**
 * The PWA manifest served alongside the page (also used on export).
 *
 * All URLs are relative so the same manifest works whether the app is served
 * from the loopback runtime (`/<id>/`) or exported to a static host
 * (`/apps/<id>/`).
 */
export function buildWebAppManifest(app: {
  id: string;
  name: string;
  description: string | null;
  themeColor: string;
  backgroundColor: string;
}) {
  return {
    name: app.name,
    short_name: Array.from(app.name).slice(0, 12).join(""),
    description: app.description ?? undefined,
    start_url: "./",
    scope: "./",
    display: "standalone",
    background_color: app.backgroundColor,
    theme_color: app.themeColor,
    prefer_related_applications: false,
    icons: [
      {
        src: APP_ICON_FILE,
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}

/** A self-contained SVG icon so exports and previews have a real image. */
export function buildIconSvg(app: {
  icon: string;
  themeColor: string;
}): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="${escapeXml(
    app.themeColor,
  )}"/><text x="256" y="256" font-family="system-ui, -apple-system, Segoe UI, Roboto, sans-serif" font-size="236" text-anchor="middle" dominant-baseline="central">${escapeXml(
    app.icon,
  )}</text></svg>`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** Defensive parse of an `app.json` on disk (an app may have been hand-edited). */
export function parseInstalledApp(value: unknown): InstalledApp | null {
  if (!isRecord(value) || !isValidAppId(value.id)) return null;
  if (typeof value.name !== "string" || !value.name.trim()) return null;

  return {
    id: value.id,
    name: value.name.trim().slice(0, 80),
    description:
      typeof value.description === "string" ? value.description : null,
    icon: normalizeAppIcon(value.icon),
    themeColor: normalizeHexColor(value.themeColor, DEFAULT_THEME_COLOR),
    backgroundColor: normalizeHexColor(
      value.backgroundColor,
      DEFAULT_BACKGROUND_COLOR,
    ),
    version:
      typeof value.version === "number" && Number.isFinite(value.version)
        ? Math.max(1, Math.floor(value.version))
        : 1,
    pinned: value.pinned === true,
    createdAt:
      typeof value.createdAt === "string" ? value.createdAt : new Date(0).toISOString(),
    updatedAt:
      typeof value.updatedAt === "string" ? value.updatedAt : new Date(0).toISOString(),
    sourceConversationId:
      typeof value.sourceConversationId === "string"
        ? value.sourceConversationId
        : null,
  };
}

export function appInstallHint(appId: string): string {
  return `Installed. Open it from Apps, or tap "Add to home screen" to pin it (app://${appId}).`;
}
