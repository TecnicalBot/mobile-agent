import { describe, expect, it } from "vitest";

import { hasStreamedTextBeforeSteer } from "../helpers";

describe("hasStreamedTextBeforeSteer", () => {
  it("treats trim-empty text as no pre-steer segment", () => {
    expect(hasStreamedTextBeforeSteer("")).toBe(false);
    expect(hasStreamedTextBeforeSteer("   \n\t ")).toBe(false);
  });

  it("detects text that must stay on the pre-split row", () => {
    expect(hasStreamedTextBeforeSteer("Working on it")).toBe(true);
    expect(hasStreamedTextBeforeSteer("  partial reply  ")).toBe(true);
  });
});
