# Editor exports and limitations

Use `exportEditorPackage` instead of `renderVideo` when the user wants editing assets. It renders the same scene and returns a full MP4 plus a ZIP, standalone Alight XML, and best-effort gallery/Downloads copies.

## What each editor receives

| Destination | Output |
| --- | --- |
| Alight Motion | `timeline-alight.xml`; native text/image/shape layers and original video windows only when declared and resolved |
| Final Cut Pro / DaVinci Resolve | `timeline.fcpxml` referencing flattened shot MP4s |
| Premiere Pro / Resolve | `timeline-fcp7.xml` referencing flattened shot MP4s |
| Other timeline workflows | OTIO, EDL fallback, `shots.csv`, README |
| CapCut / KineMaster / VN / InShot | Media clips to import and arrange manually, not a native project |

`shots` separate story beats, not the objects inside them. Without declarations, the Alight fallback is one flattened MP4 layer per shot/gap. A package does not make text inside an MP4 editable. Desktop timelines do not gain native text/image layers from Alight declarations.

## Declare the editable composition

For editable Alight delivery, declare every visible photo, text/caption, title, and solid overlay in `layers`, and every original video window in `clips`. Even the background must be declared if it must appear in the reconstructed composition. Unsupported canvas drawings/effects do not automatically transfer; disclose them.

For an existing canvas-only scene, read the saved source and rebuild declarations from original media and timing. Do not substitute the rendered montage for original photos/videos. Image/text-only scenes need no artificial video clips.

```js
layers: [
  { type: "shape", id: "background", start: 0, end: 10,
    x: 0, y: 0, w: 1280, h: 720, z: 0, fill: "#101820" },
  { type: "text", id: "title", start: 0, end: 4,
    x: 80, y: 460, w: 1120, h: 140, z: 1,
    text: "An original explainer", fontSize: 72,
    fontFamily: "Roboto", fontWeight: 700,
    color: "#FFFFFF", align: "center" },
  { type: "image", id: "photo", el: "#photo", start: 4, end: 10,
    x: 160, y: 120, w: 960, h: 540, z: 1, fit: "fit" }
]
```

Use `fileId: "<plain-workspace-id>"` or an `el` selector resolving to a workspace-backed image. Clips use workspace-backed video elements plus their declared start/end/from and geometry. The exporter resolves original files and copies them to the gallery.

The canvas still draws the composition; `layers` is export data, not an automatic renderer. Use that data as the source of truth when painting, implementing the same windows, stacking, geometry, and supported motion. Shared layer edits invalidate shared shot caches.

### Geometry, colors, and animation

- `x, y, w, h` are canvas-pixel boxes with a top-left origin.
- `start/end` are video seconds. `rotation` is degrees, `opacity` is 0–1, `scale` defaults to 1, and higher `z` is in front.
- Prefer six-digit RGB colors for plain fills. Alight eight-digit colors are **`#AARRGGBB`**, but canvas CSS uses **`#RRGGBBAA`**. Convert through `layerColorToCanvas` from `templates/scene-helpers.js` before assigning an eight-digit layer color to `ctx.fillStyle`. Do not share the raw string.
- `fontFamily` is mapped to a shipped Alight family and supported weight. Prefer Roboto, Montserrat, Lato, Poppins, Playfair Display, Barlow, Work Sans, Oswald, or Arimo. WebView fonts may still differ; do not promise exact typography.
- `keys` animate `x, y, w, h, rotation, opacity, scale`. Each key has normalized `t` in 0–1 within its layer window; sort keys.
- Key `easing` controls the following segment: `linear`, `ease`, `ease-in`, `ease-out`, `ease-in-out`, or Alight `cubicBezier ...`. Other native easing families are editor-specific; verify support rather than guessing.
- `blend` supports native modes such as multiply, screen, overlay, soft-light, hard-light, difference, exclusion, hue, saturation, color, luminance.
- `gradient` replaces solid color: `{ type: "linear", startColor: "#17467A", endColor: "#00FFB5", start: [0, 0], end: [1, 1] }`. Types: linear/radial/sweep; positions are normalized to the box.

Native Alight fields do not create equivalent canvas effects automatically:

```js
effects: [
  { effect: "blur", params: { strength: 12 } }
],
animators: [
  { target: "location", frequency: 1.5, magnitudeX: 10, magnitudeY: 5 }
]
```

Effects accept friendly aliases (blur/glow/shadow/brightness/saturation/vignette/chromakey/pixelate/shake) or full native IDs. Parameter names/types are Alight-specific. `types` overrides inference (`float/int/bool/color/vec2/vec3/vec4/uri/string`); `local: true` follows the layer transform. Animate effect parameters with `keys: { parameter: [{ t: 0, value: 0 }, { t: 1, value: 1 }] }`.

Animator targets are location/scale/rotation/opacity; frequency is oscillations per second, magnitudes use property units. Clip export supports fewer fields than native layers; do not promise arbitrary clip transforms, looping/hold, chroma key, or soundtrack-schedule fidelity without checking the imported project.

## Packaging and delivery

The ZIP includes rendered shot/gap MP4s, timeline files, and README. The finished full MP4 is delivered **separately**. Original Alight layer media is copied to the device gallery, not bundled as a portable original-media archive. The XML may depend on that device's gallery URIs.

If gallery copying fails, inspect warnings and report the actual failure; `galleryAlbum: null` is not proof the user denied permission. Layers may need relinking. Downloads copies are best-effort too: only claim them when the returned URI exists.

Embed `videoFileId` inline and link the ZIP (`fileId`). For Alight, also link standalone `alightFileId`; explain importing via Templates → Upload or sharing the XML to Alight Motion, and keeping the gallery media intact. Include limitations rather than claiming successful import was tested when it was not.

Check `warnings`, `visualWarnings`, `audioWarnings`, `hasAudio`, `videoDuration`, and actual declared layer/media coverage. The full MP4 is the visual reference, but success there does not prove the editable project preserved all objects, effects, or soundtrack.
