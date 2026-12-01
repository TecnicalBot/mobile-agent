import { tool } from "ai";
import { z } from "zod";
import { getWorkspaceDirectory } from "@/core/services/workspace-file-service";
import { appEntryUrl, ensureAppServer, removeAppShortcut } from "local-apps";
import {
  deleteApp,
  listApps,
  saveApp,
} from "@/modules/apps/app-files";
import { appInstallHint } from "@/modules/apps/app-manifest";
import {
  createRecord,
  summarizeValue,
} from "@/modules/tools/built-in/shared";
import type { WorkspaceToolFactoryParams } from "@/modules/tools/built-in/types";

const APP_DESCRIPTION = `Build and install a small web app that lives inside Mobile Agent.

Call this when the user asks for an app, a tool, a game, a dashboard, a tracker or any interactive UI that should be used repeatedly — not for a one-off document or a chat-only answer. The app is written to the workspace, served from a local origin, and appears immediately in the Apps tab. It works offline, keeps its state in localStorage, and can be pinned to the Android home screen like a real app.

Write ONE self-contained index.html with inline CSS and JavaScript. It must be mobile-first: fill the viewport (html,body{height:100%}), respect safe areas with env(safe-area-inset-top/bottom), use large touch targets, and avoid hover-only interactions. Use localStorage for data that should survive restarts, and namespace its keys with the app id (for example "workout:entries") because installed apps share one storage origin. External CDN scripts work but need a network connection; prefer writing the logic yourself. Never write app.json, manifest.webmanifest or icon.svg — the runtime generates them.

To update an installed app, pass its appId and resend index.html plus only the files that changed; unchanged files stay in place and the app version is bumped. For a new app you may pass a lowercase id, or omit appId and one is derived from the name. Prefer one HTML file; use files for assets that are genuinely separate (large JS/CSS, images as data URLs are not needed). After creating, tell the user the app is installed and how to open or pin it.`;

export function createCreateAppTool({ onRecord }: WorkspaceToolFactoryParams) {
  return tool({
    description: APP_DESCRIPTION,
    inputSchema: z.object({
      name: z
        .string()
        .min(1)
        .describe("Human name shown on the launcher card and home-screen icon."),
      html: z
        .string()
        .min(1)
        .describe(
          "Full index.html source, or a fragment that will be wrapped in a document. Inline CSS/JS. Mobile-first and self-contained.",
        ),
      description: z
        .string()
        .optional()
        .describe("One short sentence shown under the app name."),
      icon: z
        .string()
        .optional()
        .describe("A single emoji used as the app icon, e.g. 🧮 or 📝."),
      themeColor: z
        .string()
        .optional()
        .describe("Hex accent color for the icon and manifest, e.g. #5996FF."),
      backgroundColor: z
        .string()
        .optional()
        .describe("Hex splash/background color for the manifest."),
      appId: z
        .string()
        .optional()
        .describe(
          "Optional id. If an app with this id exists it is updated; otherwise the new app uses it. Omit to derive one from the name.",
        ),
      files: z
        .array(
          z.object({
            path: z
              .string()
              .describe('Relative path inside the app, e.g. "assets/app.js".'),
            content: z.string().describe("UTF-8 file content."),
          }),
        )
        .max(40)
        .optional()
        .describe("Extra files (JS, CSS, JSON) served next to index.html."),
    }),
    execute: async ({
      appId,
      backgroundColor,
      description,
      files,
      html,
      icon,
      name,
      themeColor,
    }) => {
      const inputSummary = summarizeValue({
        name,
        appId: appId ?? null,
        icon: icon ?? null,
        files: (files ?? []).map((file) => file.path),
        htmlChars: html.length,
      });

      try {
        const app = saveApp({
          appId,
          backgroundColor,
          description,
          files,
          html,
          icon,
          name,
          themeColor,
        });

        // Start the loopback origin so the returned URL is live right away.
        // Failure is non-fatal: the viewer starts it when the user opens the app.
        let url: string | null = null;
        try {
          const server = await ensureAppServer(getWorkspaceDirectory().uri);
          if (server) url = appEntryUrl(server.baseUrl, app.id);
        } catch {
          // Keep the app usable; the UI retries on open.
        }

        const output = {
          appId: app.id,
          name: app.name,
          version: app.version,
          url,
          link: `app://${app.id}`,
          installed: true,
          hint: appInstallHint(app.id),
        };

        onRecord?.(
          createRecord({
            toolName: "createApp",
            status: "completed",
            inputSummary,
            outputSummary: summarizeValue({
              appId: app.id,
              version: app.version,
              url: url ?? "starts on open",
            }),
            preview: {
              title: `${app.name} · v${app.version}`,
              text:
                (app.description ?? "Installed in the Apps tab.") +
                `\n${appNameLine(app)}`,
              truncated: false,
            },
            outputData: output,
          }),
        );

        return output;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);

        onRecord?.(
          createRecord({
            toolName: "createApp",
            status: "failed",
            inputSummary,
            error: message,
          }),
        );
        throw error;
      }
    },
  });
}

function appNameLine(app: { icon: string; id: string }) {
  return `${app.icon} ${app.id}`;
}

export function createListAppsTool({ onRecord }: WorkspaceToolFactoryParams) {
  return tool({
    description:
      "List the web apps installed inside Mobile Agent, with their ids, versions and pinned state. Read-only. Use before updating an app when you do not already know its id.",
    inputSchema: z.object({}),
    execute: async () => {
      const apps = listApps().map((app) => ({
        appId: app.id,
        name: app.name,
        description: app.description,
        version: app.version,
        pinned: app.pinned,
        updatedAt: app.updatedAt,
      }));
      const output = { apps };

      onRecord?.(
        createRecord({
          toolName: "listApps",
          status: "completed",
          inputSummary: summarizeValue({}),
          outputSummary: summarizeValue({
            count: apps.length,
            ids: apps.map((app) => app.appId),
          }),
          preview: {
            title: `${apps.length} installed app${apps.length === 1 ? "" : "s"}`,
            text:
              apps.length === 0
                ? "No apps yet."
                : apps.map((app) => `${app.name} (${app.appId})`).join("\n"),
            truncated: false,
          },
        }),
      );

      return output;
    },
  });
}

export function createDeleteAppTool({ onRecord }: WorkspaceToolFactoryParams) {
  return tool({
    description:
      "Uninstall an app created with createApp: deletes its files, its launcher entry, and its home-screen shortcut. Only use when the user explicitly asks to remove an app.",
    inputSchema: z.object({
      appId: z.string().min(1).describe("Exact app id from createApp or listApps."),
    }),
    execute: async ({ appId }) => {
      const inputSummary = summarizeValue({ appId });

      try {
        const removed = deleteApp(appId);
        if (!removed) {
          throw new Error(`No installed app with id "${appId}".`);
        }
        await removeAppShortcut(appId);

        const output = { appId, removed: true };
        onRecord?.(
          createRecord({
            toolName: "deleteApp",
            status: "completed",
            inputSummary,
            outputSummary: summarizeValue(output),
            preview: {
              title: `Removed ${appId}`,
              text: "The app and its home-screen shortcut were removed.",
              truncated: false,
            },
          }),
        );

        return output;
      } catch (error) {
        onRecord?.(
          createRecord({
            toolName: "deleteApp",
            status: "failed",
            inputSummary,
            error: error instanceof Error ? error.message : String(error),
          }),
        );
        throw error;
      }
    },
  });
}
