/**
 * Recognizes a bullet whose entire content is one external link, e.g.
 *
 *   - [Anthropic — Claude](https://www.anthropic.com/claude)
 *
 * Those are how answers list the sources they used, and they render as source
 * cards rather than a bullet with an underlined URL.
 */

export type MarkdownAstNode = {
  type: string;
  content?: string;
  children?: MarkdownAstNode[] | null;
  attributes?: Record<string, unknown>;
};

export type SourceLink = { href: string; label: string };

/** Punctuation that may surround a lone link without making it prose. */
const IGNORABLE_TEXT = /[\s\-–—•·|/:,]+/g;

function inlineText(node: MarkdownAstNode): string {
  if (node.type === "text" || node.type === "code_inline") {
    return node.content ?? "";
  }

  return (node.children ?? []).map(inlineText).join("");
}

export function readSourceLink(node: MarkdownAstNode): SourceLink | null {
  const links: SourceLink[] = [];
  let otherText = "";
  let hasBlockContent = false;

  const visit = (current: MarkdownAstNode) => {
    if (current.type === "link") {
      const href = current.attributes?.href;
      links.push({
        href: typeof href === "string" ? href : "",
        label: inlineText(current).trim(),
      });
      return;
    }

    if (
      current.type === "image" ||
      current.type === "fence" ||
      current.type === "code_block" ||
      current.type === "table" ||
      current.type === "html_block" ||
      current.type === "blockquote"
    ) {
      hasBlockContent = true;
      return;
    }

    if (current.type === "text" || current.type === "code_inline") {
      otherText += current.content ?? "";
      return;
    }

    (current.children ?? []).forEach(visit);
  };

  visit(node);

  // More than one link is a sentence with citations, not a source card.
  if (links.length !== 1 || hasBlockContent) {
    return null;
  }

  const [link] = links;
  if (!/^https?:\/\//i.test(link.href)) {
    return null;
  }

  return otherText.replace(IGNORABLE_TEXT, "") ? null : link;
}

/** `https://www.example.com/a/b?q=1` → `example.com`. */
export function linkHost(href: string): string | null {
  const match = /^https?:\/\/([^/?#]+)/i.exec(href);
  if (!match) {
    return null;
  }

  return match[1].replace(/^www\./i, "").toLowerCase();
}
