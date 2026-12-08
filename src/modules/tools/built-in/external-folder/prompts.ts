import type { ExternalFolderSession } from "@/core/types/app-state";
import { renderPrompt } from "@/modules/prompts";
import externalFolderPrompt from "@/modules/prompts/text/external-folder.md";

export function buildExternalFolderSystemPrompt(session: ExternalFolderSession) {
  return renderPrompt(externalFolderPrompt, {
    folder: session.displayName,
  }).trim();
}
