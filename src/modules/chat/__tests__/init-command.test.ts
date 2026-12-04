import { describe, expect, it } from "vitest";

import {
  buildInitPrompt,
  isInitCommandInput,
  parseInitCommandInput,
} from "@/modules/chat/init-command";

describe("init command", () => {
  it("ignores ordinary prompts and lookalike commands", () => {
    expect(parseInitCommandInput("initialize the project")).toBeNull();
    expect(isInitCommandInput("/initiate")).toBe(false);
    expect(isInitCommandInput("/inits")).toBe(false);
  });

  it("matches /init with and without focus text", () => {
    expect(parseInitCommandInput("/init")).toEqual({ focus: "" });
    expect(parseInitCommandInput("  /INIT  ")).toEqual({ focus: "" });
    expect(parseInitCommandInput("/init focus on the test setup")).toEqual({
      focus: "focus on the test setup",
    });
  });

  it("keeps multi-line focus text", () => {
    expect(parseInitCommandInput("/init\nPrefer pnpm.\nMention CI.")).toEqual({
      focus: "Prefer pnpm.\nMention CI.",
    });
  });

  it("fills the prompt arguments and folder path", () => {
    const prompt = buildInitPrompt({
      focus: "Mention the release flow.",
      folderName: "my-app",
    });

    expect(prompt).toContain("Mention the release flow.");
    expect(prompt).toContain('the root of the granted folder "my-app"');
    expect(prompt).not.toContain("$ARGUMENTS");
    expect(prompt).not.toContain("{{path}}");
  });

  it("uses a neutral focus and path when they are missing", () => {
    const prompt = buildInitPrompt();

    expect(prompt).toContain("(none)");
    expect(prompt).toContain("the project root");
  });

  it("treats replacement-like text in the focus literally", () => {
    const prompt = buildInitPrompt({
      focus: "Keep $& and {{path}} as written.",
    });

    expect(prompt).toContain("Keep $& and {{path}} as written.");
  });
});
