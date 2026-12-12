import { describe, expect, it, vi } from "vitest";

import {
  MAX_SAVED_IMAGE_URI_CHARS,
  migrateInlinePreviewImages,
  persistInlineImage,
  resolveToolMediaUri,
} from "../tool-media";

const mocks = vi.hoisted(() => ({
  files: new Map<string, string>(),
  directories: new Set<string>(),
  failWrites: false,
}));

vi.mock("expo-file-system", () => ({
  Paths: { document: "file:///document" },
  Directory: class {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts
        .map((part) => (typeof part === "string" ? part : part.uri))
        .join("/");
    }
    get exists() {
      return mocks.directories.has(this.uri);
    }
    create() {
      mocks.directories.add(this.uri);
    }
  },
  File: class {
    uri: string;
    constructor(directory: { uri: string }, name: string) {
      this.uri = `${directory.uri}/${name}`;
    }
    get exists() {
      return mocks.files.has(this.uri);
    }
    write(value: string, options?: { encoding?: string }) {
      if (mocks.failWrites) throw new Error("disk full");
      mocks.files.set(this.uri, `${options?.encoding ?? "utf8"}:${value}`);
    }
  },
}));

const DIR = "file:///document/mobile-agent/tool-media";

describe("persistInlineImage", () => {
  it("writes inline images to the media directory and returns a reference", () => {
    mocks.files.clear();
    mocks.directories.clear();

    const reference = persistInlineImage("data:image/png;base64,AAAA");

    expect(reference).toMatch(/^media:\/\/[0-9a-f]+-4\.png$/);
    expect(mocks.files.get(`${DIR}/${reference.slice("media://".length)}`)).toBe(
      "base64:AAAA",
    );
  });

  it("reuses the same file when the image arrives again", () => {
    mocks.files.clear();
    mocks.directories.clear();

    const first = persistInlineImage("data:image/jpeg;base64,BBBB");
    const second = persistInlineImage("data:image/jpeg;base64,BBBB");

    expect(second).toBe(first);
    expect(mocks.files.size).toBe(1);
  });

  it("leaves URIs that are not inline images alone", () => {
    expect(persistInlineImage("https://example.com/a.png")).toBe(
      "https://example.com/a.png",
    );
    expect(persistInlineImage("media://a.png")).toBe("media://a.png");
    expect(
      persistInlineImage("data:text/plain;base64,AAAA"),
    ).toBe("data:text/plain;base64,AAAA");
  });

  it("keeps an oversized image inline rather than blowing up the decode", () => {
    const huge = `data:image/png;base64,${"A".repeat(MAX_SAVED_IMAGE_URI_CHARS)}`;
    expect(persistInlineImage(huge)).toBe(huge);
  });

  it("falls back to the original URI when the write fails", () => {
    mocks.files.clear();
    mocks.directories.clear();
    mocks.failWrites = true;
    const inline = "data:image/png;base64,CCCC";

    expect(persistInlineImage(inline)).toBe(inline);
    mocks.failWrites = false;
  });
});

describe("migrateInlinePreviewImages", () => {
  it("replaces inline preview images with media references", () => {
    mocks.files.clear();
    mocks.directories.clear();
    const metadata: {
      toolExecutions: {
        preview: {
          uri?: string;
          mimeType?: string;
          images?: { uri: string; title: string }[];
        };
      }[];
    } = {
      toolExecutions: [
        { preview: { uri: "data:image/png;base64,DDDD", mimeType: "image/png" } },
        {
          preview: {
            images: [
              { uri: "data:image/jpeg;base64,EEEE", title: "one" },
              { uri: "https://example.com/two.png", title: "two" },
            ],
          },
        },
      ],
    };

    expect(migrateInlinePreviewImages(metadata)).toBe(true);
    expect(metadata.toolExecutions[0]?.preview.uri).toMatch(/^media:\/\//);
    expect(metadata.toolExecutions[1]?.preview.images?.[0]?.uri).toMatch(
      /^media:\/\//,
    );
    expect(metadata.toolExecutions[1]?.preview.images?.[1]?.uri).toBe(
      "https://example.com/two.png",
    );
    expect(mocks.files.size).toBe(2);
  });

  it("reports nothing to do for metadata without inline images", () => {
    expect(migrateInlinePreviewImages(null)).toBe(false);
    expect(migrateInlinePreviewImages({ toolExecutions: [] })).toBe(false);
    expect(
      migrateInlinePreviewImages({
        toolExecutions: [{ preview: { uri: "workspace://file_1" } }],
      }),
    ).toBe(false);
  });
});

describe("resolveToolMediaUri", () => {
  it("maps a reference into the app's media directory", () => {
    expect(resolveToolMediaUri("media://abc.png")).toBe(`${DIR}/abc.png`);
  });

  it("leaves other URIs untouched", () => {
    expect(resolveToolMediaUri("https://example.com/a.png")).toBe(
      "https://example.com/a.png",
    );
    expect(resolveToolMediaUri("workspace://file_1")).toBe("workspace://file_1");
  });

  it("refuses references that walk out of the media directory", () => {
    expect(resolveToolMediaUri("media://../secret.png")).toBe(
      "media://../secret.png",
    );
    expect(resolveToolMediaUri("media://..")).toBe("media://..");
  });
});
