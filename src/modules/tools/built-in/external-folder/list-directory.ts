import { tool } from "ai";
import { z } from "zod";

import { createExternalFolderService } from "@/core/services/external-folder/external-folder-service";
import { createRecord, summarizeValue, TOOL_PREVIEW_TEXT_LIMIT } from "@/modules/tools/built-in/shared";
import type { ExternalFolderToolFactoryParams } from "@/modules/tools/built-in/external-folder/types";

const DEFAULT_MAX_ENTRIES = 200;
const MAX_ENTRIES_LIMIT = 1000;

export function createListDirectoryTool({
  onRecord,
  session,
}: ExternalFolderToolFactoryParams) {
  const service = createExternalFolderService();

  return tool({
    description:
      "List files and folders inside the granted external folder. Directories are listed first and the result is capped (200 by default) so a large folder cannot flood the response; use glob or grep to search deeper.",
    inputSchema: z.object({
      path: z.string().trim().optional(),
      maxEntries: z
        .number()
        .int()
        .positive()
        .max(MAX_ENTRIES_LIMIT)
        .optional()
        .describe("Maximum entries to return. Defaults to 200."),
    }),
    execute: async ({ path, maxEntries }) => {
      const inputSummary = summarizeValue({ path: path ?? "" });

      try {
        const allEntries = service.listEntries(session, path ?? "");
        const limit = maxEntries ?? DEFAULT_MAX_ENTRIES;
        const entries = [...allEntries]
          .sort((left, right) =>
            left.kind === right.kind
              ? left.name.localeCompare(right.name)
              : left.kind === "directory"
                ? -1
                : 1,
          )
          .slice(0, limit);
        const truncated = entries.length < allEntries.length;
        const output = { entries, total: allEntries.length, truncated };
        const previewText = entries.map((entry) => entry.path).join("\n");
        // Keep the hint visible: reserve its length before clipping the body.
        const hint = truncated
          ? `\n… ${allEntries.length - entries.length} more entries not shown. Use glob or grep to search.`
          : "";
        const previewBody = previewText.slice(
          0,
          Math.max(0, TOOL_PREVIEW_TEXT_LIMIT - hint.length),
        );

        onRecord?.(
          createRecord({
            toolName: "listDirectory",
            status: "completed",
            inputSummary,
            outputSummary: summarizeValue(output),
            preview: {
              title: truncated
                ? `${entries.length} of ${allEntries.length} entries`
                : `${entries.length} ${entries.length === 1 ? "entry" : "entries"}`,
              text: `${previewBody}${hint}`,
              truncated:
                truncated || previewText.length > previewBody.length,
            },
          }),
        );

        return output;
      } catch (error) {
        onRecord?.(
          createRecord({
            toolName: "listDirectory",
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
