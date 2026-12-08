import { cleanPrompt, renderPrompt } from "@/modules/prompts";
import agentGeneratePrompt from "@/modules/prompts/text/agent-generate.md";

export const DEFAULT_AGENT_SYSTEM_PROMPT_PLACEHOLDER =
  "Empty uses the default system prompt. Describe how this agent should behave, its tone, and any workflow rules.";

export type GeneratedAgentDraft = {
  description: string | null;
  name: string | null;
  systemPrompt: string | null;
};

const RESERVED_NAMES = ["build", "plan", "general", "task", "title", "summary"];

export function buildAgentGeneratePrompt(input: {
  description: string;
  existingNames: string[];
  hasPrompt: boolean;
}) {
  return cleanPrompt(
    renderPrompt(agentGeneratePrompt, {
      description: input.description,
      existingClause: input.hasPrompt
        ? "Keep the existing name and description unless they clearly conflict with the request."
        : "",
      existingNames:
        input.existingNames.length > 0
          ? input.existingNames.join(", ")
          : "(none)",
      reservedNames: RESERVED_NAMES.join(", "),
    }),
  );
}

function extractJsonCandidate(text: string) {
  const trimmed = text.trim();

  if (!trimmed) {
    throw new Error("The model returned an empty response.");
  }

  if (!trimmed.includes("{")) {
    throw new Error(
      "The model response did not contain JSON. Try generating again.",
    );
  }

  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");

  if (end <= start) {
    throw new Error("The model response contained incomplete JSON.");
  }

  return trimmed.slice(start, end + 1);
}

export function parseAgentJsonDraft(text: string): GeneratedAgentDraft {
  let parsed: unknown;

  try {
    parsed = JSON.parse(extractJsonCandidate(text));
  } catch {
    throw new Error("Could not parse the generated agent as JSON.");
  }

  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("The generated agent was not a JSON object.");
  }

  const record = parsed as Record<string, unknown>;
  const readString = (key: string) => {
    const value = record[key];

    return typeof value === "string" && value.trim()
      ? value.trim()
      : null;
  };

  return {
    description: readString("description"),
    name: readString("name") ?? readString("identifier"),
    systemPrompt: readString("systemPrompt"),
  };
}
