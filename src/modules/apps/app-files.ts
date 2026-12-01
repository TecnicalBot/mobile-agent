import { Directory, File } from "expo-file-system";

import { getWorkspaceDirectory } from "@/core/services/workspace-file-service";
import {
  APPS_FOLDER,
  APP_ENTRY_FILE,
  APP_ICON_FILE,
  APP_MANIFEST_FILE,
  APP_METADATA_FILE,
  DEFAULT_BACKGROUND_COLOR,
  DEFAULT_THEME_COLOR,
  buildIconSvg,
  buildWebAppManifest,
  coerceAppId,
  ensureHtmlDocument,
  normalizeAppIcon,
  normalizeAppId,
  normalizeAppName,
  normalizeAssetFiles,
  normalizeDescription,
  normalizeHexColor,
  parseInstalledApp,
  slugifyAppName,
  uniqueAppId,
  type CreateAppInput,
  type InstalledApp,
} from "@/modules/apps/app-manifest";

export function appsRootDirectory(): Directory {
  return new Directory(getWorkspaceDirectory(), APPS_FOLDER);
}

type AppChangeListener = () => void;
const listeners = new Set<AppChangeListener>();

/** Notifies the launcher when the agent (or another screen) changes an app. */
export function subscribeToAppChanges(listener: AppChangeListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notifyAppChanges() {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // A broken listener must not fail the write that triggered it.
    }
  }
}

export function appDirectory(appId: string): Directory {
  return new Directory(appsRootDirectory(), normalizeAppId(appId));
}

function ensureAppsRoot(): Directory {
  const root = appsRootDirectory();

  if (!root.exists) {
    root.create({ idempotent: true, intermediates: true });
  }

  return root;
}

function existingAppIds(): Set<string> {
  const root = appsRootDirectory();

  if (!root.exists) return new Set();

  return new Set(
    root
      .list()
      .filter((entry): entry is Directory => entry instanceof Directory)
      .map((entry) => entry.name),
  );
}

function readMetadata(directory: Directory): InstalledApp | null {
  const metadata = new File(directory, APP_METADATA_FILE);

  if (!metadata.exists) return null;

  try {
    return parseInstalledApp(JSON.parse(metadata.textSync()));
  } catch {
    return null;
  }
}

function writeFile(directory: Directory, path: string, content: string) {
  const file = new File(directory, ...path.split("/"));

  if (!file.exists) {
    file.create({ intermediates: true, overwrite: true });
  }
  file.write(content);
}

function writeMetadata(directory: Directory, app: InstalledApp) {
  writeFile(directory, APP_METADATA_FILE, `${JSON.stringify(app, null, 2)}\n`);
}

/**
 * Applies the page, assets, manifest and metadata for an app. Updates merge
 * into the existing directory (unchanged assets stay in place) and bump the
 * version; the launcher's pinned state and creation time are preserved.
 */
export function saveApp(input: CreateAppInput): InstalledApp {
  const name = normalizeAppName(input.name);
  const description = normalizeDescription(input.description);
  const icon = normalizeAppIcon(input.icon);
  const themeColor = normalizeHexColor(input.themeColor, DEFAULT_THEME_COLOR);
  const backgroundColor = normalizeHexColor(
    input.backgroundColor,
    DEFAULT_BACKGROUND_COLOR,
  );
  const files = normalizeAssetFiles(input.files);
  const html = ensureHtmlDocument(input.html, name);

  const root = ensureAppsRoot();
  const now = new Date().toISOString();
  const requestedId = coerceAppId(input.appId);

  let appId: string;
  let previous: InstalledApp | null = null;

  if (requestedId) {
    const directory = new Directory(root, requestedId);

    if (directory.exists) {
      // An existing app id means "update that app".
      previous = readMetadata(directory);
      appId = requestedId;
    } else {
      // Otherwise the model is naming a new app. Keep its id if possible so
      // the app:// link it reports back stays correct.
      appId = uniqueAppId(requestedId, existingAppIds());
    }
  } else {
    appId = uniqueAppId(slugifyAppName(name), existingAppIds());
  }

  const directory = new Directory(root, appId);

  if (!directory.exists) {
    directory.create({ idempotent: true, intermediates: true });
  }

  const app: InstalledApp = {
    id: appId,
    name,
    description,
    icon,
    themeColor,
    backgroundColor,
    version: (previous?.version ?? 0) + 1,
    pinned: previous?.pinned === true,
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
    sourceConversationId:
      input.sourceConversationId ?? previous?.sourceConversationId ?? null,
  };

  writeFile(directory, APP_ENTRY_FILE, html);
  for (const file of files) {
    writeFile(directory, file.path, file.content);
  }
  writeFile(
    directory,
    APP_MANIFEST_FILE,
    `${JSON.stringify(buildWebAppManifest(app), null, 2)}\n`,
  );
  writeFile(directory, APP_ICON_FILE, buildIconSvg(app));
  writeMetadata(directory, app);
  notifyAppChanges();

  return app;
}

export function readApp(appId: string): InstalledApp | null {
  const directory = appDirectory(appId);

  if (!directory.exists) return null;

  return readMetadata(directory);
}

export function listApps(): InstalledApp[] {
  const root = appsRootDirectory();

  if (!root.exists) return [];

  return root
    .list()
    .filter((entry): entry is Directory => entry instanceof Directory)
    .map(readMetadata)
    .filter((app): app is InstalledApp => app !== null)
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}

export function setAppPinned(appId: string, pinned: boolean): InstalledApp | null {
  const directory = appDirectory(appId);

  if (!directory.exists) return null;

  const app = readMetadata(directory);

  if (!app) return null;

  const next: InstalledApp = {
    ...app,
    pinned,
  };
  writeMetadata(directory, next);
  notifyAppChanges();

  return next;
}

export function deleteApp(appId: string): boolean {
  const directory = appDirectory(appId);

  if (!directory.exists) return false;

  directory.delete();
  notifyAppChanges();
  return true;
}
