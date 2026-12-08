/**
 * Metro transformer that lets prompt text files (`.md` / `.txt`) be imported
 * as strings:
 *
 *   import workspacePrompt from "@/modules/prompts/text/workspace.md";
 *
 * Prompts live in text files so they are easy to search and edit without
 * touching TypeScript. Everything else is delegated to Expo's default
 * transformer.
 */
const path = require("path");

const PROMPT_EXTENSIONS = new Set([".md", ".txt"]);

// Babel is a transitive dependency of Expo's Metro config, so resolve it from
// there instead of adding another direct dependency just for this transform.
function resolveFromExpo(request) {
  const expoMetroConfigPath = require.resolve("expo/metro-config");
  return require.resolve(request, {
    paths: [path.dirname(expoMetroConfigPath)],
  });
}

const babel = require(resolveFromExpo("@babel/core"));

let upstreamTransformer = null;

function getUpstreamTransformer() {
  if (upstreamTransformer) {
    return upstreamTransformer;
  }

  const expoMetroConfigPath = require.resolve("expo/metro-config");
  const transformerPath = require.resolve(
    "@expo/metro-config/build/babel-transformer",
    { paths: [path.dirname(expoMetroConfigPath)] },
  );

  upstreamTransformer = require(transformerPath);
  return upstreamTransformer;
}

function promptToModule(source) {
  const text = typeof source === "string" ? source : source.toString("utf8");
  return `module.exports = ${JSON.stringify(text)};`;
}

module.exports = {
  async transform(input) {
    const filename = input.filename;
    const extension = path.extname(filename).toLowerCase();

    // Forward the entire input object. Metro passes `plugins` and other
    // resolver-relevant metadata (notably import/require detection) here;
    // rebuilding a partial object makes package-exports resolution fail.
    if (!PROMPT_EXTENSIONS.has(extension)) {
      return getUpstreamTransformer().transform(input);
    }

    const src = input.src;
    const result = await babel.transformAsync(promptToModule(src), {
      ast: true,
      babelrc: false,
      configFile: false,
      filename,
      sourceMaps: Boolean(input.options?.dev),
    });

    return {
      ast: result?.ast ?? null,
      code: result?.code ?? promptToModule(src),
      map: result?.map ?? null,
    };
  },

  getCacheKey(input) {
    // Include a version tag so edits to this transformer invalidate Metro's
    // cache even though the upstream key is unaware of prompt files.
    return `${getUpstreamTransformer().getCacheKey(input)}|prompt-text-v1`;
  },
};
