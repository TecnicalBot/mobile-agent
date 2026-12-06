const DEFAULT_MAX_LINE_LENGTH = 500;

/** Directories that make a folder walk expensive without useful results. */
export const DEFAULT_IGNORED_DIR_NAMES = new Set([
  ".git",
  ".expo",
  ".next",
  ".turbo",
  "build",
  "coverage",
  "dist",
  "node_modules",
  "Pods",
  "target",
  "vendor",
  "__pycache__",
]);

export type GrepLineMatch = {
  content: string | null;
  line: number;
};

export type GrepMatch = GrepLineMatch & {
  path: string;
};

export function matchTextLines(input: {
  content: string;
  includeContent?: boolean;
  maxLineLength?: number;
  query: string;
}): GrepLineMatch[] {
  const query = input.query.trim().toLowerCase();

  if (!query) {
    return [];
  }

  const maxLineLength = input.maxLineLength ?? DEFAULT_MAX_LINE_LENGTH;
  const lines = input.content.split("\n");
  const matches: GrepLineMatch[] = [];

  for (let index = 0; index < lines.length; index += 1) {
    if (!lines[index].toLowerCase().includes(query)) {
      continue;
    }

    matches.push({
      content: input.includeContent
        ? lines[index].trim().slice(0, maxLineLength)
        : null,
      line: index + 1,
    });
  }

  return matches;
}

export function globToRegExp(pattern: string): RegExp {
  const trimmed = pattern.trim();
  const source = trimmed
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*\/\*/g, "__GLOB_DOUBLE_STAR_SLASH_STAR__")
    .replace(/\*\*\//g, "__GLOB_DOUBLE_STAR_SLASH__")
    .replace(/\/\*\*/g, "__GLOB_SLASH_DOUBLE_STAR__")
    .replace(/\*\*/g, "__GLOB_DOUBLE_STAR__")
    .replace(/\*/g, "[^/]*")
    .replace(/\?/g, "[^/]")
    .replace(/__GLOB_DOUBLE_STAR_SLASH_STAR__/g, "(?:.*\\/)?[^/]*")
    .replace(/__GLOB_DOUBLE_STAR_SLASH__/g, "(?:.*\\/)?")
    .replace(/__GLOB_SLASH_DOUBLE_STAR__/g, "(?:\\/.*)?")
    .replace(/__GLOB_DOUBLE_STAR__/g, ".*");

  return new RegExp(`^${source}$`, "i");
}

export function matchesGlob(relativePath: string, patterns?: string[]) {
  if (!patterns || patterns.length === 0) {
    return true;
  }

  const normalized = relativePath.replace(/^\/+/, "");
  const baseName = normalized.split("/").pop() ?? normalized;

  return patterns.some((pattern) => {
    const trimmed = pattern.trim();
    const regex = globToRegExp(trimmed);

    if (regex.test(normalized)) {
      return true;
    }

    if (!trimmed.includes("/") && regex.test(baseName)) {
      return true;
    }

    return false;
  });
}

export function scanFilesForQuery(input: {
  files: { fileId?: string; path: string }[];
  includeContent?: boolean;
  limit: number;
  maxCharsPerFile?: number;
  maxLineLength?: number;
  query: string;
  readTextFile: (path: string) => Promise<string>;
}): Promise<{ matches: GrepMatch[]; truncated: boolean }> {
  const query = input.query.trim().toLowerCase();

  if (!query) {
    return Promise.resolve({ matches: [], truncated: false });
  }

  const maxCharsPerFile = input.maxCharsPerFile ?? 20_000;
  const matches: GrepMatch[] = [];
  // Read in small batches so a big folder is not scanned one file at a time,
  // while keeping the result order (and the early-exit limit) deterministic.
  const READ_CONCURRENCY = 8;

  return (async () => {
    for (let start = 0; start < input.files.length; start += READ_CONCURRENCY) {
      if (matches.length >= input.limit) {
        break;
      }

      const batch = input.files.slice(start, start + READ_CONCURRENCY);
      const texts = await Promise.all(
        batch.map(async (file) => {
          try {
            return await input.readTextFile(file.path);
          } catch {
            return null;
          }
        }),
      );

      for (let index = 0; index < batch.length; index += 1) {
        const text = texts[index];

        if (text === null) {
          continue;
        }

        const file = batch[index];
        const lineMatches = matchTextLines({
          content: text.slice(0, maxCharsPerFile),
          includeContent: input.includeContent,
          maxLineLength: input.maxLineLength,
          query,
        });

        for (const lineMatch of lineMatches) {
          matches.push({
            content: lineMatch.content,
            line: lineMatch.line,
            path: file.path,
          });

          if (input.limit > 0 && matches.length >= input.limit) {
            break;
          }
        }

        if (input.limit > 0 && matches.length >= input.limit) {
          break;
        }
      }
    }

    return {
      matches,
      truncated: matches.length >= input.limit,
    };
  })();
}

export function formatGrepMatches(
  matches: GrepMatch[],
  includeContent?: boolean,
) {
  if (matches.length === 0) {
    return "No matches found.";
  }

  const lines = matches.map((match) => {
    const location = `${match.path}:${match.line}`;

    if (!includeContent || match.content === null) {
      return location;
    }

    return `${location}: ${match.content}`;
  });

  return lines.join("\n");
}

export function formatGlobFiles(paths: string[]) {
  if (paths.length === 0) {
    return "No files found";
  }

  return paths.join("\n");
}
