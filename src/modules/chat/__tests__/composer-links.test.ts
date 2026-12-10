import { describe, expect, it } from "vitest";

import { splitComposerLinks } from "@/modules/chat/composer-links";

describe("composer link segments", () => {
  it("returns plain text when there are no URLs", () => {
    expect(splitComposerLinks("hello there")).toEqual([
      { text: "hello there", isLink: false },
    ]);
    expect(splitComposerLinks("")).toEqual([]);
  });

  it("splits http and https links out of surrounding prose", () => {
    expect(
      splitComposerLinks("See https://example.com/a and http://foo.dev."),
    ).toEqual([
      { text: "See ", isLink: false },
      { text: "https://example.com/a", isLink: true },
      { text: " and ", isLink: false },
      { text: "http://foo.dev", isLink: true },
      { text: ".", isLink: false },
    ]);
  });

  it("trims sentence punctuation and unbalanced brackets", () => {
    expect(splitComposerLinks("(see https://example.com)")).toEqual([
      { text: "(see ", isLink: false },
      { text: "https://example.com", isLink: true },
      { text: ")", isLink: false },
    ]);
    expect(splitComposerLinks("https://example.com, next")).toEqual([
      { text: "https://example.com", isLink: true },
      { text: ", next", isLink: false },
    ]);
  });

  it("keeps balanced parentheses inside a URL", () => {
    expect(
      splitComposerLinks(
        "https://en.wikipedia.org/wiki/Foo_(bar) is the page",
      ),
    ).toEqual([
      {
        text: "https://en.wikipedia.org/wiki/Foo_(bar)",
        isLink: true,
      },
      { text: " is the page", isLink: false },
    ]);
  });

  it("highlights www links", () => {
    expect(splitComposerLinks("www.example.com/path")).toEqual([
      { text: "www.example.com/path", isLink: true },
    ]);
  });
});
