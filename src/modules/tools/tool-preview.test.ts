import { describe, expect, it } from "vitest";
import {
  buildToolPreview,
  MAX_INLINE_IMAGE_URI_CHARS,
  TOOL_PREVIEW_IMAGE_LIMIT,
  TOOL_PREVIEW_TEXT_LIMIT,
} from "./tool-preview";

describe("shared tool trace previews", () => {
  it("picks the useful object from tool input", () => {
    expect(
      buildToolPreview({
        fallbackTitle: "read",
        input: { filePath: "/repo/src/app.ts" },
      }).title,
    ).toBe("/repo/src/app.ts");
    expect(
      buildToolPreview({
        fallbackTitle: "grep",
        input: { pattern: "needle", path: "/repo" },
      }).title,
    ).toBe("needle");
    expect(
      buildToolPreview({
        fallbackTitle: "shell",
        input: { command: "npm test", description: "Run tests" },
      }).title,
    ).toBe("npm test");
  });

  it("captures text content and marks truncated previews", () => {
    expect(
      buildToolPreview({
        fallbackTitle: "read",
        input: { filePath: "/repo/a.ts" },
        content: [
          { type: "text", text: "line one" },
          { type: "text", text: "line two" },
        ],
      }),
    ).toMatchObject({
      title: "/repo/a.ts",
      text: "line one\nline two",
      truncated: false,
    });

    const long = "x".repeat(TOOL_PREVIEW_TEXT_LIMIT + 1);
    expect(
      buildToolPreview({
        fallbackTitle: "shell",
        input: { command: "cat big.log" },
        content: [{ type: "text", text: long }],
      }),
    ).toMatchObject({
      text: long.slice(0, TOOL_PREVIEW_TEXT_LIMIT),
      truncated: true,
    });
  });

  it("only renders images that are safe for this device", () => {
    expect(
      buildToolPreview({
        fallbackTitle: "read",
        input: { filePath: "/repo/photo.png" },
        content: [
          {
            type: "file",
            uri: "https://example.com/photo.png",
            mime: "image/png",
            name: "photo.png",
          },
        ],
      }),
    ).toMatchObject({
      uri: "https://example.com/photo.png",
      mimeType: "image/png",
    });

    const inline = `data:image/png;base64,${"A".repeat(64)}`;
    expect(
      buildToolPreview({
        fallbackTitle: "read",
        input: { filePath: "/repo/inline.png" },
        content: [
          { type: "file", uri: inline, mime: "image/png", name: "inline.png" },
        ],
      }),
    ).toMatchObject({ uri: inline, mimeType: "image/png" });

    const oversized = `data:image/png;base64,${"A".repeat(MAX_INLINE_IMAGE_URI_CHARS)}`;
    expect(
      buildToolPreview({
        fallbackTitle: "read",
        input: { filePath: "/repo/huge.png" },
        content: [
          { type: "file", uri: oversized, mime: "image/png", name: "huge.png" },
        ],
      }),
    ).toMatchObject({ text: "[file] huge.png" });

    expect(
      buildToolPreview({
        fallbackTitle: "read",
        input: { filePath: "/repo/secret.png" },
        content: [
          {
            type: "file",
            uri: "file:///repo/secret.png",
            mime: "image/png",
          },
        ],
      }),
    ).toMatchObject({ text: "[file] image/png" });

    expect(
      buildToolPreview({
        fallbackTitle: "read",
        input: { filePath: "/repo/local.png" },
        content: [
          {
            type: "file",
            uri: "file:///repo/local.png",
            mime: "image/png",
          },
        ],
        allowFileImages: true,
      }),
    ).toMatchObject({ uri: "file:///repo/local.png" });
  });

  it("stops persisting inline images past the per-record cap", () => {
    const content = Array.from({ length: TOOL_PREVIEW_IMAGE_LIMIT + 2 }, (_, index) => ({
      type: "file" as const,
      uri: `data:image/png;base64,${"A".repeat(64)}`,
      mime: "image/png",
      name: `frame-${index}.png`,
    }));

    const preview = buildToolPreview({
      fallbackTitle: "preview",
      input: { scene: "demo" },
      content,
    });

    expect(preview.images).toHaveLength(TOOL_PREVIEW_IMAGE_LIMIT);
    expect(preview.text).toContain(`[file] frame-${TOOL_PREVIEW_IMAGE_LIMIT}.png`);
    expect(preview.text).toContain(`[file] frame-${TOOL_PREVIEW_IMAGE_LIMIT + 1}.png`);
  });

  it("still gives running/empty tool calls a trace-row title", () => {
    expect(
      buildToolPreview({ fallbackTitle: "shell", input: { command: "pwd" } }),
    ).toEqual({ title: "pwd" });
  });

  it("never uses a pasted blob as a trace-row title", () => {
    expect(
      buildToolPreview({
        fallbackTitle: "write",
        input: { content: "x".repeat(500), path: "/repo/long.txt" },
      }).title,
    ).toBe("/repo/long.txt");
    expect(
      buildToolPreview({
        fallbackTitle: "write",
        input: { content: "x".repeat(500) },
      }).title,
    ).toBe("write");
  });
});
