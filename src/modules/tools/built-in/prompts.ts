import type { WorkspaceRepository } from "@/core/db/database";
import workspacePrompt from "@/modules/prompts/text/workspace.md";
import {
  createWorkspaceFileService,
  isDocumentWorkspaceFile,
  isTextWorkspaceFile,
} from "@/core/services/workspace-file-service";

function buildFullWorkspaceSystemPrompt() {
  return workspacePrompt.trim();
}

/**
 * Workspace instructions scoped to the tools the model can actually see.
 * Document paragraphs are long; leaving them in a core-only chat wastes
 * thousands of tokens, so each is dropped when its tool family is off.
 */
export function buildWorkspaceSystemPrompt(input?: { tools?: string[] }) {
  const prompt = buildFullWorkspaceSystemPrompt();

  if (!input?.tools) {
    return prompt;
  }

  const tools = new Set(input.tools);
  const hasAny = (names: string[]) => names.some((name) => tools.has(name));

  return prompt
    .split("\n")
    .filter((line) => {
      if (line.includes("call createFile") && !tools.has("createFile")) {
        return false;
      }

      if (
        line.startsWith("To build an interactive app") &&
        !tools.has("createApp")
      ) {
        return false;
      }

      if (
        line.startsWith("To update an existing document") &&
        !tools.has("updateDocument")
      ) {
        return false;
      }

      if (line.startsWith("grep searches") && !tools.has("grep")) {
        return false;
      }

      if (
        line.startsWith("To split a pdf") &&
        !hasAny([
          "splitPdf",
          "mergePdfs",
          "splitDocument",
          "mergeDocuments",
        ])
      ) {
        return false;
      }

      if (line.startsWith("To read text that is locked") && !tools.has("ocr")) {
        return false;
      }

      if (line.startsWith("To look at any file") && !tools.has("viewFile")) {
        return false;
      }

      if (
        line.startsWith("When the user asks to download") &&
        !tools.has("downloadFile")
      ) {
        return false;
      }

      return true;
    })
    .join("\n");
}

export async function buildSelectedFilesInlineContext(input: {
  repository: WorkspaceRepository;
  selectedFileIds: string[];
}) {
  const workspaceService = createWorkspaceFileService(input.repository);
  const selectedFiles = await input.repository.getByIds(input.selectedFileIds);

  if (selectedFiles.length === 0) {
    return [
      "The user intended to share files, but no selected workspace files were found.",
      "Answer normally and mention that no file content was available.",
    ].join("\n\n");
  }

  const sections: string[] = [
    "Files attached by the user for this turn:",
    "Use the following file contents as user-provided context.",
    "If a file is binary or unreadable as text, do not invent its contents.",
  ];

  let remainingBudget = 12000;

  for (const file of selectedFiles) {
    if (remainingBudget <= 0) {
      sections.push(
        "Additional selected files were omitted because the inline context budget was reached.",
      );
      break;
    }

    if (!isTextWorkspaceFile(file) && !isDocumentWorkspaceFile(file)) {
      const mimeType = file.mimeType?.toLowerCase() ?? "";

      if (mimeType.startsWith("image/")) {
        sections.push(
          `File: ${file.displayName} (${file.id})\nThis image is already included as image input for this turn. Describe what you see directly; do not claim it is unreadable and do not ask the user to show it on screen.`,
        );
        continue;
      }

      sections.push(
        `File: ${file.displayName} (${file.id})\nThis file is binary or non-text and could not be inlined.`,
      );
      continue;
    }

    try {
      const text = await workspaceService.readWorkspaceFileText(file);
      const sliceLength = Math.min(remainingBudget, 6000);
      const excerpt = text.slice(0, sliceLength);
      remainingBudget -= excerpt.length;

      sections.push(
        [
          `File: ${file.displayName} (${file.id})`,
          "Content:",
          "```",
          excerpt,
          text.length > excerpt.length ? "\n[truncated]" : "",
          "```",
        ].join("\n"),
      );
    } catch (error) {
      sections.push(
        `File: ${file.displayName} (${file.id})\nThe file could not be read: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  return sections.join("\n\n");
}
