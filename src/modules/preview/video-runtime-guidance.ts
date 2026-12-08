import videoRuntimeGuidance from "@/modules/prompts/text/video-runtime-guidance.md";

/** Shipped with the renderer, not downloaded: old installed skills cannot
 * teach a media contract that conflicts with the running app. Never rewrites
 * the user's installed/customized skill document. */
export const VIDEO_RUNTIME_GUIDANCE = videoRuntimeGuidance.trim();

export function withVideoRuntimeGuidance(skill: {
  title: string;
  instructions: string;
}): string {
  const title = skill.title.trim().toLowerCase().replace(/[ _]+/g, "-");
  if (title !== "html-video" && !skill.instructions.includes("MOBILE_AGENT_VIDEO")) {
    return skill.instructions;
  }
  return `${VIDEO_RUNTIME_GUIDANCE}\n---\n\n${skill.instructions}`;
}
