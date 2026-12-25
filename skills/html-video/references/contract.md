# Contract and shot caching

Define the contract before body load finishes:

```js
window.MOBILE_AGENT_VIDEO = {
  duration: 10, fps: 30, width: 1280, height: 720, canvasId: "scene",
  audio: false,
  render: function (t, canvas, ctx, audio, speech) { /* Complete gap frame. */ },
  shots: [
    { id: "intro", start: 0, end: 4,
      render: function (t, canvas, ctx, audio, speech) { /* Complete frame. */ } },
    { id: "detail", start: 4, end: 10,
      render: function (t, canvas, ctx, audio, speech) { /* Complete frame. */ } }
  ]
};
```

`t` is absolute scene time, including inside shots. Use `t - shot.start` for local animation progress. A shot owns `[start, end)`; the top-level renderer draws only gaps, not a background pass beneath shots. Every renderer must paint its complete frame and restore any canvas state it changes.

The recorder chooses `canvasId` or the first visible canvas. Use exactly one recorded canvas; hidden layer canvases are allowed with an explicit `canvasId`. `render` may receive a null 2D context for a WebGL scene, which must draw through its own WebGL context.

## Revisions and reuse

Use 2–8 shots for distinct story beats, not one shot per object or frame. Shots may leave gaps but cannot overlap. Keep IDs and time windows stable across visual-only revisions.

The runtime fingerprints each shot's ID, window, and function source separately. The remaining document contributes a shared hash:

- Changing only one shot function can reuse footage outside segments containing that shot.
- Changing shared constants/helpers, layers, CSS, assets, clips, audio, or top-level render invalidates the shared cache.
- Changing shot windows also changes the shared document. Do not retime as an incidental cleanup.
- Adding shots to an old flat scene requires a full render once.
- Reuse is bounded by cache availability and the encoder/backend profile; check returned `incremental` rather than guaranteeing it.

Segments are at most 45 seconds. Shot edges guide segmentation; a longer shot splits into bounded sub-windows. Short adjacent shots may share a segment. Exporter clip packaging creates one deliverable clip per shot/gap even when encoding segmentation differs.

For a revision, read the saved `.source.html`, preserve unaffected content, and export again. The baked MP4 does not change just because HTML was edited.

## Preview and performance

Use the exact intended scene for preview, mix check, and export, with matching expected duration. Preview defaults to a timestamp-labeled contact sheet; use `layout: "frames"` for fine detail. Its media settles and no sound plays. Audio features can be approximate: previews analyze file tracks over a bounded initial interval and do not analyze synth tracks or reproduce the full exported FX/ducking mix.

Frame stepping uses `t = segmentOffset + frameIndex / fps`, not wall time. Slow preparation delays export rather than intentionally skipping timeline frames. Audio is mixed offline and muxed with frame timestamps. Do not describe this as live capture with a fixed audio-picture drift, or promise lip-sync from source inspection.

Allocate reusable geometry, paths, gradients, and layer buffers outside render where practical. Avoid unnecessary readback, huge source images, and heavy blur/shadows. The performance result distinguishes preparation, capture, bridge, and audio prep; use those measurements before suggesting a change. A device/backend may be slower or faster than real time.
