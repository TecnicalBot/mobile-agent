import type { SupportedProviderDefinition } from "@/modules/providers/types";

type OpenAICompatibleProfile = readonly [
  id: string,
  label: string,
  baseUrl: string,
  authType?: "apiKey" | "none",
];

const OPENAI_COMPATIBLE_PROFILES = [
  ["baseten", "Baseten", "https://inference.baseten.co/v1"],
  ["cerebras", "Cerebras", "https://api.cerebras.ai/v1"],
  ["deepinfra", "DeepInfra", "https://api.deepinfra.com/v1/openai"],
  ["deepseek", "DeepSeek", "https://api.deepseek.com/v1"],
  ["fireworks", "Fireworks AI", "https://api.fireworks.ai/inference/v1"],
  ["groq", "Groq", "https://api.groq.com/openai/v1"],
  ["opencode", "OpenCode Zen", "https://opencode.ai/zen/v1"],
  ["togetherai", "Together AI", "https://api.together.xyz/v1"],
  ["vercel", "Vercel AI Gateway", "https://ai-gateway.vercel.sh/v1"],
  ["mistral", "Mistral", "https://api.mistral.ai/v1"],
  ["nvidia", "NVIDIA NIM", "https://integrate.api.nvidia.com/v1"],
  ["zai", "Z.AI", "https://api.z.ai/api/paas/v4"],
  ["zhipuai", "Zhipu AI", "https://open.bigmodel.cn/api/paas/v4"],
  ["moonshotai", "Moonshot AI", "https://api.moonshot.ai/v1"],
  ["minimax", "MiniMax", "https://api.minimax.io/v1"],
  ["ollama-cloud", "Ollama Cloud", "https://ollama.com/v1"],
  ["lmstudio", "LM Studio", "http://127.0.0.1:1234/v1", "none"],
  ["huggingface", "Hugging Face", "https://router.huggingface.co/v1"],
  ["nebius", "Nebius Token Factory", "https://api.tokenfactory.nebius.com/v1"],
  ["siliconflow", "SiliconFlow", "https://api.siliconflow.com/v1"],
  ["requesty", "Requesty", "https://router.requesty.ai/v1"],
  ["kilo", "Kilo Gateway", "https://api.kilo.ai/api/gateway"],
  ["poe", "Poe", "https://api.poe.com/v1"],
  ["venice", "Venice AI", "https://api.venice.ai/api/v1"],
  ["302ai", "302.AI", "https://api.302.ai/v1"],
  ["novita-ai", "Novita AI", "https://api.novita.ai/openai"],
] as const satisfies readonly OpenAICompatibleProfile[];

export const OPENAI_COMPATIBLE_PROFILE_PROVIDERS =
  OPENAI_COMPATIBLE_PROFILES.map(
    ([id, label, baseUrl, authType = "apiKey"]): SupportedProviderDefinition => ({
      config: {
        id,
        family: "openai-compatible",
        label,
        authType: authType === "none" ? "none" : "apiKey",
        baseUrl,
        enabled: false,
        oauthAccountEmail: null,
      },
    }),
  );
