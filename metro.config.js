const { getDefaultConfig } = require("expo/metro-config");
const { withNativeWind } = require("nativewind/metro");

const config = getDefaultConfig(__dirname);

// Prompt text files import as strings (see scripts/metro-prompt-transformer.js).
config.resolver.sourceExts = [...config.resolver.sourceExts, "md", "txt"];
config.transformer.babelTransformerPath = require.resolve(
  "./scripts/metro-prompt-transformer.js",
);

module.exports = withNativeWind(config, { input: "./src/app/global.css" });
