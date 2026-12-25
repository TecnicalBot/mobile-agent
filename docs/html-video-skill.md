# Maintaining the HTML video skill

The entry point is `skills/html-video/SKILL.md`. Its structure follows [Vercel's skill-authoring guidance](https://github.com/vercel-labs/agent-skills/blob/main/AGENTS.md): a short workflow, specific activation description, direct references loaded on demand, output instructions, and troubleshooting. Keep the entry point under 500 lines and below the app's 40,000-character `manageSkill` limit.

Every reference/template must be directly listed in the entry point so imports and syncs can discover it without following nested links. GitHub discovery can store repository-prefixed paths; the agent must use the exact returned file metadata path with `skillReadFile`, not assume bare relative paths. Templates are source for the agent to read/copy, not scripts automatically served by the scene host. Existing installed skills need a sync to receive new reference files.

`src/modules/prompts/text/video-runtime-guidance.md` protects older installed skills with critical current-runtime requirements. Keep it consistent with the skill, tool behavior, and renderer. Do not expand the eight-track audio budget without measuring memory/decoder pressure; reject excess tracks rather than truncating them silently.

Run the relevant regression tests:

```bash
pnpm exec vitest run src/modules/skills/__tests__/html-video-skill.test.ts src/modules/preview/__tests__/video-recorder-native.test.ts src/modules/preview/__tests__/video-recorder-audio.test.ts src/modules/preview/__tests__/video-preview-script.test.ts src/modules/preview/__tests__/video-mix-script.test.ts src/modules/preview/__tests__/scene-player.test.ts src/modules/preview/__tests__/video-runtime-guidance.test.ts
```

These Node tests execute the shipped examples/helpers and renderer strings with browser/native mocks. They check contracts, deterministic call sequences, caption window mapping, script-safe data, layer color conversion, isolated key compositing, and fail-fast audio limits. They do **not** validate actual browser pixels, codecs, sound, GPU support, imported editor projects, or device performance.

Before claiming device validation, render both starters, inspect first/middle/last frames, play a multi-part narration, inspect keying over a visible background, and import a layered Alight project with gallery media. Confirm excess tracks produce an actionable error in preview, mix check, and export; live playback should retain visual controls while reporting the invalid soundtrack.
