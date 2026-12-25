---
name: html-video
description: Create or revise canvas animations and MP4 videos with renderVideo, or export shot media and editor timelines with exportEditorPackage. Use for "make a video", "animate this", "edit this video", "add captions", and "export to Alight Motion/CapCut/Premiere/Resolve/Final Cut".
keywords:
  - video
  - mp4
  - animation
  - animate
  - canvas
  - render video
  - editable video
  - alight motion
  - capcut
  - kinemaster
  - premiere
  - davinci resolve
  - final cut
allowed-tools:
  - RenderVideo
  - Read
  - Create
  - Edit
files:
  - references/contract.md
  - references/clips-and-keying.md
  - references/audio-and-captions.md
  - references/editor-export.md
  - references/webgl.md
  - templates/canvas.html
  - templates/webgl.html
  - templates/scene-helpers.js
---

# HTML video

Create one self-contained HTML canvas scene, check it, then deliver an MP4 or an editor package. The app drives the timeline and provides playback controls. Do not add a scrubber, debug UI, or a self-driven animation loop.

## Choose the workflow

| Request | Read before authoring |
| --- | --- |
| New canvas animation or MP4 | [Contract and shot caching](references/contract.md), [canvas starter](templates/canvas.html) |
| Images, video edits, overlays, green screen | [Clips and compositing](references/clips-and-keying.md) |
| Sound, narration, audio-reactive visuals, captions | [Audio and captions](references/audio-and-captions.md) |
| Editable/importable project | [Editor exports and limitations](references/editor-export.md) |
| WebGL or Three.js | [WebGL requirements](references/webgl.md), [dependency-free WebGL starter](templates/webgl.html) |
| Transcript serialization, caption shifts, layer colors | [Copyable helpers](templates/scene-helpers.js) |

Load only the references needed for the task with `skillReadFile`. Match each link above to the loaded skill's `files` list and pass the exact returned `path`; GitHub imports may prefix paths with `skills/html-video/`. Copy required helpers and assets into the finished HTML; relative script files do not load automatically. If a reference is genuinely missing, report that and ask to sync the skill rather than guessing advanced APIs.

## How it works

1. **Reuse evidence.** Load this skill once per conversation. On follow-ups, reuse prior inspections, saved transcript/analysis JSON (`resultFileId`), and the exact `.source.html`. Reinspect only new or missing coverage. Preserving audio or changing layout does not require transcription.
2. **Set the scope.** Honor the requested duration, aspect ratio, soundtrack, captions, and output type. If unspecified, use 10 seconds, 1280 × 720, 30 fps for a new animation. Do not shorten an existing video or replace its soundtrack without approval. Ask only about choices that materially affect the result.
3. **Inspect relevant media.** Use actual workspace IDs, never invented ones. Batch `getVideoFrame({ fileId, times: [...] })` for source framing. Import external-folder media with `importFolderFileToWorkspace` before using workspace-only media tools.
4. **Author the scene.** Define `window.MOBILE_AGENT_VIDEO` before body load finishes. Start from the canvas template. Declare 2–8 stable, non-overlapping shots when there are multiple story beats. Declare every video window in `clips`; declare editable elements in `layers` when required.
5. **Check before export.** Call `previewScene` with the exact HTML and expected `duration`, batching up to 12 timestamps. Inspect opening, middle, closing, shot edges, and overlay windows. Use `end - 1/fps` for the last active frame of a half-open window. Long shots split at most every 45 seconds; inspect actual shot/sub-window boundaries, not a fixed 30-second grid. If sound is scheduled, run `previewMix` and address actionable warnings.
6. **Export once ready.** Use `renderVideo` for MP4 delivery or `exportEditorPackage` for an editor package. Pass `duration` matching the contract. Neither needs manual preview taps or export confirmation after the user requested the file.
7. **Verify and deliver.** Check returned duration, `hasAudio`, and all warning fields. Batch `getVideoFrame` on the finished MP4 at first/middle/last and any suspicious moments. A still proves only that frame, not motion, intelligibility, or sound quality. State any unverified limitations.

## Essential contract

The full runnable document is in `templates/canvas.html`. The minimum configuration is:

```js
window.MOBILE_AGENT_VIDEO = {
  duration: 10,
  fps: 30,
  width: 1280,
  height: 720,
  canvasId: "scene",
  audio: false, // Explicitly silent starter; replace for requested sound.
  render: function (t, canvas, ctx, audio, speech) {
    ctx.fillStyle = "#101820";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    // Draw the complete frame from absolute scene time t.
  }
};
```

- Duration: 1–600 seconds. FPS: 5–60. Width/height: even integers, 160–1920 each.
- `render` is synchronous and deterministic for any timestamp, including seeks out of order. No randomness, wall clocks, incremental simulation, network work, or async drawing inside it.
- Paint the entire background every frame. The MP4 is opaque.
- The recorder owns video preparation. Do not seek or play clips in `render`.
- `audio` and `speech` arguments are objects; check `.ready`. A scene without sound may use `audio: false`; never leave an empty `tracks` array.
- Audio supports **8 tracks total**, including sequential narration chunks, not 8 simultaneous tracks. Plan before generating narration.
- Inline CSS/JS and any required library. Workspace media is resolved by the app. Avoid remote dependencies that can fail offline or taint the canvas.

## Usage

Finished video:

```js
renderVideo({ fileId: "<saved-scene-id>", name: "explainer.mp4", duration: 10 })
```

Editable package:

```js
exportEditorPackage({ fileId: "<saved-scene-id>", name: "explainer", duration: 10 })
```

Both tools also accept `html` containing the complete document instead of `fileId`. Pass plain workspace IDs in tool `fileId` fields; use `workspace://<id>` only for media URLs or chat links.

For revisions, read the previous result's `sourceFileId`, edit only the requested details, preview, then export again. Preserve shot IDs/windows unless retiming is requested. Inspect `incremental` to see actual reuse; do not promise reuse after shared helpers, layers, assets, clips, or audio change.

## Output and presentation

Embed the returned video inline where you describe it:

```md
![explainer.mp4](workspace://<returned-file-id>)
```

For `renderVideo`, use `fileId`. For `exportEditorPackage`, use `videoFileId`, then link the ZIP (`fileId`) and, for Alight Motion, standalone XML (`alightFileId`). Do not embed the ZIP.

Report the returned `duration` or `videoDuration`, not just the requested length. Mention relevant warnings, silent/missing audio, flattened elements, media relinking, and failed Downloads/gallery copies. Never claim separate editable layers just because export succeeded. CapCut and KineMaster receive importable media, not native editable project files.

When the user wants only an interactive preview, return the scene in an HTML code block. Do not claim an MP4 exists until an export tool returns it.

## Troubleshooting

- **Failed or stalled export/join:** report the actual error and ask before restarting. Keep the saved source and completed segments. Do not silently retry, reset progress, or shrink duration/resolution/fps. A crash alone does not establish the cause.
- **Missing/empty soundtrack:** video elements are muted and contribute no export audio. Preserve the main source through an explicit file track, or use `audio: false` only for intentional silence. Empty schedules fail validation.
- **Too many audio tracks:** the renderer rejects more than 8. Use a supported existing continuous narration file or ask to combine/provide fewer parts. Do not omit later parts or pretend a merge tool exists.
- **Blank or mistimed media:** inspect warnings and preview the affected timestamps. Confirm workspace IDs, readiness guards, declared clip windows, and that scene code does not own seeks.
- **Captions stop early:** check `truncated`, `sourceDuration`, `maxSeconds`, and trimmed/shifted timeline mappings. Do not invent missing words or timings.
- **Render seems slow:** inspect returned `timings`, `phases`, encoder, and performance warnings. Decode, paint, JPEG capture, bridge, encoding, and backend all affect wall time. Do not promise real-time export or FPS improvements without device measurements.
- **External TTS/network fallback:** obtain explicit consent before sending narration text off-device. Do not change language without approval.

## Content boundaries

Preserve and edit user-provided music without reconstructing missing portions. Do not reproduce unprovided protected melodies, hooks, or instrumental passages, including a supposedly simplified synth cover. Offer original music, non-reproducing analysis, or visuals using audio the user provides. For original music use the Sound plugin when available; if unavailable, the scene's original synth workflow is supported. Do not fetch protected recordings.

## Completion check

- Correct source, duration/aspect ratio, soundtrack choice, and output format.
- Deterministic complete frames, stable shots where useful, all clips declared.
- Caption coverage/mapping checked; script data safely serialized.
- Preview and mix warnings reviewed; no unsupported editability claims.
- Export returned successfully; output duration/audio/warnings checked.
- Returned video embedded inline; package/XML links and limitations included.
