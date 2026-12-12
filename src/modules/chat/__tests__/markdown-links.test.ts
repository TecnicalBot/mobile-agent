import { describe, expect, it } from "vitest";

import {
  linkHost,
  readSourceLink,
  type MarkdownAstNode,
} from "@/modules/chat/markdown-links";

function link(href: string, ...children: MarkdownAstNode[]): MarkdownAstNode {
  return { type: "link", attributes: { href }, children };
}

function text(content: string): MarkdownAstNode {
  return { type: "text", content };
}

function paragraph(...children: MarkdownAstNode[]): MarkdownAstNode {
  return { type: "paragraph", children };
}

function bullet(...children: MarkdownAstNode[]): MarkdownAstNode {
  return { type: "list_item", children: [paragraph(...children)] };
}

describe("readSourceLink", () => {
  it("reads a bullet that is only a link", () => {
    expect(
      readSourceLink(bullet(link("https://www.anthropic.com/claude", text("Claude")))),
    ).toEqual({ href: "https://www.anthropic.com/claude", label: "Claude" });
  });

  it("reads a paragraph that is only a link", () => {
    expect(
      readSourceLink(paragraph(link("https://expo.dev", text("Expo")))),
    ).toEqual({ href: "https://expo.dev", label: "Expo" });
  });

  it("ignores punctuation around the link", () => {
    expect(
      readSourceLink(
        bullet(text("– "), link("https://expo.dev", text("Expo")), text(" —")),
      ),
    ).toEqual({ href: "https://expo.dev", label: "Expo" });
  });

  it("flattens inline formatting into the label", () => {
    expect(
      readSourceLink(
        bullet(
          link("https://rn.docs", {
            type: "strong",
            children: [text("React Native")],
          }),
        ),
      ),
    ).toEqual({ href: "https://rn.docs", label: "React Native" });
  });

  it("rejects a line that carries prose next to the link", () => {
    expect(
      readSourceLink(
        bullet(link("https://expo.dev", text("Expo")), text(" is the docs")),
      ),
    ).toBeNull();
  });

  it("rejects a sentence with several links", () => {
    expect(
      readSourceLink(
        paragraph(
          link("https://a.dev", text("A")),
          text(" and "),
          link("https://b.dev", text("B")),
        ),
      ),
    ).toBeNull();
  });

  it("rejects non-http links", () => {
    expect(readSourceLink(bullet(link("workspace://file.md", text("File"))))).toBeNull();
  });

  it("rejects bullets that contain a block such as an image", () => {
    expect(
      readSourceLink(
        bullet({ type: "image", attributes: { src: "https://a.dev/x.png" } }),
      ),
    ).toBeNull();
  });

  it("rejects a bullet with no link at all", () => {
    expect(readSourceLink(bullet(text("Just a note")))).toBeNull();
  });
});

describe("linkHost", () => {
  it("drops the scheme, www and path", () => {
    expect(linkHost("https://www.Example.com/a/b?q=1")).toBe("example.com");
  });

  it("keeps a subdomain", () => {
    expect(linkHost("http://docs.expo.dev/versions")).toBe("docs.expo.dev");
  });

  it("returns null for links that are not http(s)", () => {
    expect(linkHost("workspace://file.md")).toBeNull();
  });
});
