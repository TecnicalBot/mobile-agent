import { describe, expect, it } from "vitest";

import {
  MAX_APP_HTML_CHARS,
  buildIconSvg,
  buildWebAppManifest,
  coerceAppId,
  ensureHtmlDocument,
  normalizeAppIcon,
  normalizeAssetFiles,
  normalizeHexColor,
  parseInstalledApp,
  slugifyAppName,
  uniqueAppId,
} from "@/modules/apps/app-manifest";

describe("slugifyAppName", () => {
  it("folds accents and keeps dashes", () => {
    expect(slugifyAppName("Café Notes")).toBe("cafe-notes");
    expect(slugifyAppName("  My   Big  App! ")).toBe("my-big-app");
    expect(slugifyAppName("🔥")).toBe("app");
  });

  it("truncates very long names", () => {
    expect(slugifyAppName("a".repeat(120)).length).toBeLessThanOrEqual(48);
  });
});

describe("uniqueAppId", () => {
  it("suffixes collisions", () => {
    expect(uniqueAppId("notes", new Set())).toBe("notes");
    expect(uniqueAppId("notes", new Set(["notes"]))).toBe("notes-2");
    expect(uniqueAppId("notes", new Set(["notes", "notes-2"]))).toBe("notes-3");
  });
});

describe("coerceAppId", () => {
  it("keeps a valid id", () => {
    expect(coerceAppId("simple-calculator")).toBe("simple-calculator");
  });

  it("lowercases mixed-case ids", () => {
    expect(coerceAppId("Simple-Calculator")).toBe("simple-calculator");
  });

  it("turns name-like ids into slugs", () => {
    expect(coerceAppId("Simple Calculator")).toBe("simple-calculator");
    expect(coerceAppId("simple_calculator")).toBe("simple-calculator");
  });

  it("ignores missing ids", () => {
    expect(coerceAppId(undefined)).toBeNull();
    expect(coerceAppId(null)).toBeNull();
    expect(coerceAppId("   ")).toBeNull();
    expect(coerceAppId(42)).toBeNull();
  });
});

describe("ensureHtmlDocument", () => {
  it("wraps fragments in a mobile document", () => {
    const html = ensureHtmlDocument("<h1>Hi</h1>", "Test");

    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain('name="viewport"');
    expect(html).toContain("<h1>Hi</h1>");
    expect(html).toContain("<title>Test</title>");
  });

  it("injects missing head tags into full documents", () => {
    const html = ensureHtmlDocument(
      "<html><body><p>x</p></body></html>",
      "Test",
    );

    expect(html.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(html).toContain("<head>");
    expect(html).toContain("charset");
    expect(html).toContain("viewport");
  });

  it("keeps an existing viewport", () => {
    const source =
      '<html><head><meta name="viewport" content="width=1024"></head><body></body></html>';
    const html = ensureHtmlDocument(source, "Test");

    expect(html.match(/name="viewport"/g)).toHaveLength(1);
    expect(html).toContain("width=1024");
  });

  it("links the generated manifest", () => {
    const html = ensureHtmlDocument("<h1>Hi</h1>", "Test");

    expect(html).toContain('rel="manifest"');
    expect(html).toContain("manifest.webmanifest");
  });

  it("rejects empty or oversized documents", () => {
    expect(() => ensureHtmlDocument("   ", "Test")).toThrow();
    expect(() =>
      ensureHtmlDocument("<p>x</p>".repeat(MAX_APP_HTML_CHARS), "Test"),
    ).toThrow(/too large/);
  });
});

describe("assets", () => {
  it("accepts nested relative paths", () => {
    expect(
      normalizeAssetFiles([{ path: "assets/app.js", content: "x" }]),
    ).toEqual([{ path: "assets/app.js", content: "x" }]);
  });

  it.each([
    "../secret.js",
    "/etc/passwd",
    "assets/../../x.js",
    "C:\\x.js",
    "app.json",
    "index.html",
  ])("rejects %s", (path) => {
    expect(() => normalizeAssetFiles([{ path, content: "" }])).toThrow();
  });

  it("rejects duplicates", () => {
    expect(() =>
      normalizeAssetFiles([
        { path: "a.js", content: "" },
        { path: "a.js", content: "" },
      ]),
    ).toThrow(/Duplicate/);
  });
});

describe("manifest and icon", () => {
  it("builds an installable manifest scoped to the app", () => {
    const manifest = buildWebAppManifest({
      id: "notes",
      name: "Notes",
      description: "A notes app",
      themeColor: "#112233",
      backgroundColor: "#ffffff",
    });

    expect(manifest.start_url).toBe("./");
    expect(manifest.scope).toBe("./");
    expect(manifest.display).toBe("standalone");
    expect(manifest.prefer_related_applications).toBe(false);
    expect(manifest.icons[0]?.sizes).toBe("any");
  });

  it("escapes the emoji in the SVG icon", () => {
    expect(buildIconSvg({ icon: "<&>", themeColor: "#000000" })).toContain(
      "&lt;&amp;&gt;",
    );
  });
});

describe("normalizers", () => {
  it("validates colors and icons", () => {
    expect(normalizeHexColor("#AABBCC", "#000000")).toBe("#aabbcc");
    expect(normalizeHexColor("red", "#000000")).toBe("#000000");
    expect(normalizeAppIcon("  ")).toBe("🧩");
    expect(normalizeAppIcon("🚀")).toBe("🚀");
  });

  it("parses stored metadata defensively", () => {
    const app = parseInstalledApp({
      id: "valid-id",
      name: "Valid",
      version: 3,
      pinned: true,
      themeColor: "nope",
      createdAt: "2026-01-01T00:00:00.000Z",
    });

    expect(app?.themeColor).toBe("#5996FF");
    expect(app?.version).toBe(3);
    expect(app?.pinned).toBe(true);
    expect(parseInstalledApp({ id: "Not Valid", name: "x" })).toBeNull();
    expect(parseInstalledApp(null)).toBeNull();
  });
});
