import { describe, expect, it } from "vitest";

import { mergeReleaseNotes } from "./merge-release-notes.mjs";

describe("mergeReleaseNotes", () => {
  it("prepends new items under matching sections and adds new sections", () => {
    const existing = `## What's new

- Old feature

## Fixes

- Old fix
`;
    const incoming = `## What's new

- New feature

## Improvements

- Faster

## Fixes

- New fix
- Old fix
`;

    expect(mergeReleaseNotes(existing, incoming)).toBe(
      `## What's new

- New feature
- Old feature

## Fixes

- New fix
- Old fix

## Improvements

- Faster
`,
    );
  });

  it("is idempotent when the same notes are published twice", () => {
    const existing = `## What's new

- Old feature
`;
    const incoming = `## What's new

- New feature

## Fixes

- New fix
`;
    const first = mergeReleaseNotes(existing, incoming);

    expect(mergeReleaseNotes(first, incoming)).toBe(first);
  });

  it("uses the incoming notes when there is no existing release body", () => {
    const incoming = `## What's new

- New feature

## Fixes

- New fix
`;

    expect(mergeReleaseNotes("", incoming)).toBe(incoming);
  });

  it("keeps the newest publish at the top across repeated updates", () => {
    const first = mergeReleaseNotes(
      `## Fixes

- First fix
`,
      `## Fixes

- Second fix
`,
    );

    expect(first).toBe(
      `## Fixes

- Second fix
- First fix
`,
    );

    expect(
      mergeReleaseNotes(
        first,
        `## Fixes

- Third fix
`,
      ),
    ).toBe(
      `## Fixes

- Third fix
- Second fix
- First fix
`,
    );
  });

  it("matches headings case-insensitively and ignores curly apostrophes", () => {
    const existing = `## What’s new

- Old feature
`;
    const incoming = `## What's new

- New feature
`;

    expect(mergeReleaseNotes(existing, incoming)).toBe(
      `## What’s new

- New feature
- Old feature
`,
    );
  });
});
