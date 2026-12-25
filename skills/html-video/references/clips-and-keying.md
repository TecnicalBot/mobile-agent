# Images, video clips, and compositing

Use real workspace URLs in DOM media elements. Images support JPEG/PNG/WebP/GIF; clips support MP4/WebM/MOV. Loopback serving normally supports images up to 100 MB and clips up to 1 GB. Older builds without the asset server use a 15 MB data-URI fallback. Codec support and decoding memory still depend on the device. Report any returned conversion/compression warning; do not promise every file will decode.

```html
<img id="photo" src="workspace://<actual-image-id>" hidden>
<video id="base" src="workspace://<actual-video-id>"
  muted playsinline preload="auto"
  style="position:absolute;opacity:0;width:1px;height:1px"></video>
```

Keep videos in the DOM, not `display:none`. Resolve elements once outside `render`. Guard image draws with `image.complete && image.naturalWidth`, and video draws with `video.readyState >= 2 && video.videoWidth`. Decode failures should be reported, not silently replaced with a supposedly completed edit.

Center cover-fit for an image or video:

```js
var sw = media.videoWidth || media.naturalWidth;
var sh = media.videoHeight || media.naturalHeight;
var scale = Math.max(w / sw, h / sh);
ctx.drawImage(media, x + (w - sw * scale) / 2,
  y + (h - sh * scale) / 2, sw * scale, sh * scale);
```

Use the nine-argument `drawImage` overload for a source crop. Animated crops must be functions of `t`; they do not modify the original.

## Declare every clip

```js
clips: [
  { el: "#base", start: 0, end: 20, from: 0 },
  { el: "#person", start: 4, end: 8, from: 0 },
  { el: "#person", start: 12, end: 16, from: 0 }
]
```

- Windows are half-open `[start, end)`. Source time is `from + t - start`.
- Reuse one element for non-overlapping appearances. Separate elements are needed for overlapping appearances.
- `from` defaults to 0. `hold: true` (default) holds the last source frame if the window outlives it; `loop: true` repeats instead. Review warnings for either.
- The runtime seeks and awaits decoding before `render`, in export and previews. Do not set `currentTime`, call `play()`, or start media work inside `render`. Avoid scene animation loops entirely.
- Visibility is separate from preparation: draw only while the clip's window is active. Never infer visibility from currentTime equality.
- Optional `x, y, w, h, alpha` allow `window.__mobileAgentClips.timeline().draw(ctx, t)` for plain clips. Custom compositing can draw prepared elements directly.
- `prepareFrame(t)` is an advanced async escape hatch for mappings the data cannot express. Without a declared timeline it must prepare every source video; omitted elements remain stale. Prefer `clips`.

Preserve source sound explicitly through an audio file track referencing the original main video. Muted DOM elements never contribute soundtrack audio.

## Chroma key without erasing the background

The injected helper clears its **destination rectangle** before writing keyed pixels. Do not call it on a canvas that already contains the composition background.

Create a dedicated transparent output layer once. Pass the original video directly as key input, with source crop options if needed. Then composite the keyed layer onto the freshly painted main frame:

```js
var keyedLayer = document.createElement("canvas");
keyedLayer.width = 480;
keyedLayer.height = 270;
var keyedCtx = keyedLayer.getContext("2d");
var person = document.getElementById("person");

function paintPerson(t, ctx) {
  if (t < 4 || t >= 8) return;
  if (person.readyState < 2 || !person.videoWidth) {
    throw new Error("Person clip is not ready");
  }
  keyedCtx.clearRect(0, 0, 480, 270);
  var helper = window.__mobileAgentChromaKey;
  if (!helper || !helper.drawKeyed(keyedCtx, person, 0, 0, 480, 270,
    { key: "#00ff00", similarity: 0.35, smoothness: 0.1, spill: 0.15 })) {
    throw new Error("Chroma key failed; inspect the clip and key settings");
  }
  ctx.drawImage(keyedLayer, 700, 40);
}
```

Call `paintPerson` after drawing the background in each applicable shot. This output-layer canvas is not a pre-blit input: never draw the raw video into a temporary canvas and then key that resampled canvas. Never draw unkeyed video beneath the keyed result.

The helper uses WebGL when possible and a CPU fallback otherwise. Inspect its `backend` after a real render; do not promise a fixed frame cost.

### Key options

- Default UV-distance mode: `key` is a six-digit RGB hex color. `similarity` raises the cut threshold, `smoothness` softens the edge, and `spill` desaturates fringes.
- `mode: "excess"` keys green dominance, ignoring `key`; useful for footage tuned to that behavior.
- `sx, sy, sw, sh` crop the original source in source pixels.

Inspect source frames, preview the result, tune, and recheck. Shadows, compression, fine hair, and clothing matching the screen can prevent a clean key. Do not ship holes or a glowing fringe while claiming a clean removal. Start with one keyed clip; additional layers require sustained device measurement.

For half-open windows inspect `start`, midpoint, `end - 1/fps`, and `end`. Batch up to 12 timestamps per call. Stills cannot verify smoothness or full coverage.
