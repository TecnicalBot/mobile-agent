/**
 * Splits the chat draft into plain and URL segments so the composer can draw
 * link styling behind its native text field. The input stays a normal
 * `TextInput`; only the visual overlay uses these ranges.
 */

export type ComposerLinkSegment = {
  text: string;
  isLink: boolean;
};

// `www.` is included because people paste it without a scheme, while bare
// domains such as `example.com` are too ambiguous to linkify automatically.
const URL_PATTERN = /(?:https?:\/\/|www\.)[^\s<>"'`]+/gi;

const TRAILING_PUNCTUATION = new Set([".", ",", ";", ":", "!", "?", "'", '"']);

function countCharacter(value: string, character: string) {
  let count = 0;
  for (const current of value) {
    if (current === character) count += 1;
  }
  return count;
}

/** Sentence punctuation and unbalanced closing brackets are not part of a URL. */
function trimUrlEnd(candidate: string) {
  let end = candidate.length;

  while (end > 0) {
    const last = candidate[end - 1];

    if (TRAILING_PUNCTUATION.has(last)) {
      end -= 1;
      continue;
    }

    const prefix = candidate.slice(0, end);
    if (last === ")" && countCharacter(prefix, "(") < countCharacter(prefix, ")")) {
      end -= 1;
      continue;
    }
    if (last === "]" && countCharacter(prefix, "[") < countCharacter(prefix, "]")) {
      end -= 1;
      continue;
    }

    break;
  }

  return end;
}

export function splitComposerLinks(text: string): ComposerLinkSegment[] {
  if (!text) {
    return [];
  }

  const segments: ComposerLinkSegment[] = [];
  let cursor = 0;

  for (const match of text.matchAll(URL_PATTERN)) {
    const start = match.index ?? 0;
    const end = start + trimUrlEnd(match[0]);

    if (start > cursor) {
      segments.push({ text: text.slice(cursor, start), isLink: false });
    }
    if (end > start) {
      segments.push({ text: text.slice(start, end), isLink: true });
    }
    cursor = end;
  }

  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), isLink: false });
  }

  return segments;
}
