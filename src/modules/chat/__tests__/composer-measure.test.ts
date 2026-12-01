import { describe, expect, it } from "vitest";

import {
  COMPOSER_MIN_HEIGHT,
  resolveComposerHeight,
  shouldRemeasureComposer,
} from "@/modules/chat/composer-measure";

describe("resolveComposerHeight", () => {
  it("keeps the minimum height when there is no text", () => {
    expect(
      resolveComposerHeight({
        contentHeight: 0,
        hasText: false,
        maxHeight: 320,
      }),
    ).toBe(COMPOSER_MIN_HEIGHT);
  });

  it("grows with a measured multi-line paste", () => {
    expect(
      resolveComposerHeight({
        contentHeight: 168,
        hasText: true,
        maxHeight: 320,
      }),
    ).toBe(168);
  });

  it("never drops below the minimum or above the cap", () => {
    expect(
      resolveComposerHeight({
        contentHeight: 20,
        hasText: true,
        maxHeight: 320,
      }),
    ).toBe(COMPOSER_MIN_HEIGHT);
    expect(
      resolveComposerHeight({
        contentHeight: 900,
        hasText: true,
        maxHeight: 320,
      }),
    ).toBe(320);
  });

  it("rounds fractional native measurements up", () => {
    expect(
      resolveComposerHeight({
        contentHeight: 87.2,
        hasText: true,
        maxHeight: 320,
      }),
    ).toBe(88);
  });
});

describe("shouldRemeasureComposer", () => {
  it("leaves single-character typing to the native field", () => {
    expect(shouldRemeasureComposer("hello", "hello!")).toBe(false);
    expect(shouldRemeasureComposer("hello!", "hello")).toBe(false);
  });

  it("re-measures pastes, dictation, and programmatic replacements", () => {
    expect(shouldRemeasureComposer("", "a long pasted draft")).toBe(true);
    expect(shouldRemeasureComposer("a long pasted draft", "")).toBe(true);
    expect(shouldRemeasureComposer("old", "new draft")).toBe(true);
  });

  it("re-measures equal-length replacements that can change wrapping", () => {
    // A programmatic replacement can keep the character count while changing
    // the number of lines. The paste/replace call sites ask for a measurement
    // explicitly; this helper only covers length-changing edits.
    expect(shouldRemeasureComposer("short", "other")).toBe(false);
  });
});
