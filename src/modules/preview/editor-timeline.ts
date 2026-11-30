import type { EditorClipRenderResult } from "@/modules/preview/render-segments";
import type {
  VideoClipLayerPlan,
  VideoLayerEffectType,
  VideoLayerEffectValue,
  VideoLayerGradient,
  VideoLayerPlan,
} from "@/modules/preview/video-render";

/**
 * Portable timeline files for an editor export package.
 *
 * Alight Motion is the one mobile editor that imports an editable project: it
 * reads its own `<scene>` XML. When the scene declares `layers` and `clips`,
 * each text/image/shape and each video window becomes its own editable layer;
 * otherwise the export falls back to one flattened video layer per shot, which
 * still opens as a correctly timed project but cannot be un-baked.
 *
 *  - Alight XML   Alight Motion project (editable layers)
 *  - FCPXML       Final Cut Pro, DaVinci Resolve
 *  - FCP7 XML     Premiere Pro, DaVinci Resolve
 *  - OTIO         Resolve, newer Premiere versions
 *  - CMX3600 EDL  last-resort cut list (media must be relinked)
 *  - shots.csv    human/machine-readable shot list
 *
 * Every media reference is relative (`clips/...`) so the package survives a
 * move; NLEs that cannot resolve relative paths prompt for relinking, which
 * the README explains. The Alight timeline prefers the gallery URIs because
 * Alight Motion cannot read media out of the package ZIP.
 */

export type EditorTimelineClip = EditorClipRenderResult & {
  /** Device media-store URI of the gallery copy, when the album save succeeded. */
  mediaUri?: string | null;
  /** Byte size of the rendered clip, when known. */
  mediaSize?: number | null;
};

/** A source file copied to the gallery for an editable Alight layer. */
export type EditorAlightMedia = {
  fileId?: string | null;
  uri: string;
  name: string;
  mimeType: string;
  size?: number | null;
  width?: number | null;
  height?: number | null;
  /** Source length in seconds, when known. */
  duration?: number | null;
};

export type EditorTimelineInput = {
  name: string;
  fps: number;
  width: number;
  height: number;
  duration: number;
  clips: EditorTimelineClip[];
  /** Declarative text/image/shape layers, rendered as editable Alight layers. */
  alightLayers?: VideoLayerPlan[];
  /** Declared video windows; replaces the flattened shot layers when resolved. */
  alightClips?: VideoClipLayerPlan[];
  /** Gallery copies of the original clips/images referenced above. */
  alightMedia?: EditorAlightMedia[];
  /** Album the clips were copied into, when the gallery save succeeded. */
  galleryAlbum?: string | null;
};

export type EditorTimelineFiles = {
  alightXml: string;
  fcpxml: string;
  fcp7Xml: string;
  otio: string;
  edl: string;
  csv: string;
  readme: string;
};

const EPSILON = 1e-6;

/** Frame duration of `fps` as a rational number of seconds. */
function frameDuration(fps: number): { num: number; den: number } {
  if (Math.abs(fps - 29.97) < 0.01) return { num: 1001, den: 30000 };
  if (Math.abs(fps - 59.94) < 0.01) return { num: 1001, den: 60000 };
  if (Math.abs(fps - 23.976) < 0.01) return { num: 1001, den: 24000 };
  if (Number.isInteger(fps)) return { num: 1, den: fps };
  // Keep a useful exact-ish rate for uncommon fractional contracts.
  return { num: 1000, den: Math.round(fps * 1000) };
}

function frameCount(seconds: number, fps: number) {
  const { num, den } = frameDuration(fps);
  return Math.max(0, Math.round((seconds * den) / num));
}

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y) {
    const next = x % y;
    x = y;
    y = next;
  }
  return x || 1;
}

/** `900` at 30 fps -> `30/1s`; always a valid FCPXML rational time. */
function fcpxTime(frames: number, fps: number) {
  const { num, den } = frameDuration(fps);
  const numerator = frames * num;
  const divisor = gcd(numerator, den);
  return `${numerator / divisor}/${den / divisor}s`;
}

function fcp7Rate(fps: number) {
  if (Math.abs(fps - 29.97) < 0.01) return { timebase: 30, ntsc: true };
  if (Math.abs(fps - 59.94) < 0.01) return { timebase: 60, ntsc: true };
  if (Math.abs(fps - 23.976) < 0.01) return { timebase: 24, ntsc: true };
  return { timebase: Math.max(1, Math.round(fps)), ntsc: false };
}

function fcp7Frames(seconds: number, fps: number) {
  return Math.max(0, Math.round(seconds * fcp7Rate(fps).timebase));
}

function timecode(frames: number, timebase: number) {
  const total = Math.max(0, Math.round(frames));
  const ff = total % timebase;
  const totalSeconds = Math.floor(total / timebase);
  const ss = totalSeconds % 60;
  const mm = Math.floor(totalSeconds / 60) % 60;
  const hh = Math.floor(totalSeconds / 3600);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}:${pad(ff)}`;
}

function xml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function csvCell(value: string | number | boolean) {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Alight Motion reads its own `<scene>` XML, not FCPXML/FCP7 XML. */
const ALIGHT_APP = "com.alightcreative.motion/5.0.273.1028425";

function coord(value: number) {
  return value.toFixed(6);
}

/**
 * The gallery copy is the only clip location Alight Motion can read: files
 * inside the delivered ZIP are not on the device, and app-internal paths are
 * outside its storage scope. Fall back to the package-relative path so the
 * import still shows correctly timed placeholder layers the user can relink.
 */
function alightMediaUri(clip: EditorTimelineClip) {
  return clip.mediaUri?.trim() || `clips/${clip.fileName}`;
}

type AlightKey = {
  t: number;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  opacity: number;
  scale: number;
  /** Easing from this key to the next, in Alight's serialized form. */
  easing?: string;
};

/** Alight wants `#AARRGGBB`; accept `#RRGGBB` and default to opaque white. */
function alightColor(value: string | undefined, fallback = "#FFFFFFFF") {
  const match = /^#([0-9a-f]{6}|[0-9a-f]{8})$/i.exec((value ?? "").trim());
  if (!match) return fallback;
  return match[1].length === 6
    ? `#FF${match[1].toUpperCase()}`
    : `#${match[1].toUpperCase()}`;
}

/**
 * Fonts Alight Motion actually ships, with the weights each family provides
 * (from the app's own `res/raw/fontdb.json`). A family or weight outside this
 * set is reported by the app as "Missing Fonts" and replaced with a fallback,
 * so unsupported names are mapped onto a shipped family and the requested
 * weight is snapped to one that exists.
 */
const ALIGHT_FONT_WEIGHTS: Record<string, readonly number[]> = {
  "Abril Fatface": [400],
  Anton: [400],
  Archivo: [400, 500, 600, 700],
  "Archivo Black": [400],
  Arimo: [400, 700],
  Barlow: [100, 200, 300, 400, 500, 600, 700, 800, 900],
  Cabin: [400, 500, 600, 700],
  "Cormorant Garamond": [300, 400, 500, 600, 700],
  "Crimson Text": [400, 600, 700],
  "EB Garamond": [400, 500, 600, 700, 800],
  "Fira Sans": [100, 200, 300, 400, 500, 600, 700, 800, 900],
  "IBM Plex Sans": [100, 200, 300, 400, 500, 600, 700],
  "Josefin Sans": [100, 300, 400, 600, 700],
  Karla: [400, 700],
  Lato: [100, 300, 400, 700, 900],
  "Libre Baskerville": [400, 700],
  Lobster: [400],
  Lora: [400, 700],
  Merriweather: [300, 400, 700, 900],
  "Merriweather Sans": [300, 400, 700, 800],
  Montserrat: [100, 200, 300, 400, 500, 600, 700, 800, 900],
  Muli: [200, 300, 400, 600, 700, 800, 900],
  "Nanum Gothic": [400, 700, 800],
  "Noto Sans": [400, 700],
  Nunito: [200, 300, 400, 600, 700, 800, 900],
  "Nunito Sans": [200, 300, 400, 600, 700, 800, 900],
  "Open Sans": [300, 400, 600, 700, 800],
  "Open Sans Condensed": [300, 700],
  Oswald: [200, 300, 400, 500, 600, 700],
  Pacifico: [400],
  "Playfair Display": [400, 700, 900],
  Poppins: [100, 200, 300, 400, 500, 600, 700, 800, 900],
  "PT Sans": [400, 700],
  "PT Sans Narrow": [400, 700],
  "PT Serif": [400, 700],
  Raleway: [100, 200, 300, 400, 500, 600, 700, 800, 900],
  Roboto: [100, 300, 400, 500, 700, 900],
  "Roboto Condensed": [300, 400, 700],
  "Roboto Mono": [100, 300, 400, 500, 700],
  "Roboto Slab": [100, 300, 400, 700],
  Rubik: [300, 400, 500, 700, 900],
  "Slabo 27px": [400],
  "Source Sans Pro": [200, 300, 400, 600, 700, 900],
  "Titillium Web": [200, 300, 400, 600, 700, 900],
  Ubuntu: [300, 400, 500, 700],
  "Work Sans": [100, 200, 300, 400, 500, 600, 700, 800, 900],
};

/** Common CSS families Alight does not ship, mapped onto one that it does. */
const ALIGHT_FONT_SUBSTITUTES: Record<string, string> = {
  arial: "Arimo",
  "arial black": "Archivo Black",
  helvetica: "Arimo",
  "helvetica neue": "Arimo",
  impact: "Oswald",
  "liberation sans": "Arimo",
  sans: "Arimo",
  "sans-serif": "Arimo",
  "segoe ui": "Open Sans",
  "system-ui": "Arimo",
  "-apple-system": "Arimo",
  "sf pro": "Roboto",
  "sf pro display": "Roboto",
  "sf pro text": "Roboto",
  tahoma: "Open Sans",
  "trebuchet ms": "Lato",
  verdana: "Open Sans",
  georgia: "Lora",
  "liberation serif": "Lora",
  serif: "Lora",
  "times new roman": "Lora",
  times: "Lora",
  courier: "Roboto Mono",
  "courier new": "Roboto Mono",
  monospace: "Roboto Mono",
  inter: "Roboto",
  "dm sans": "Work Sans",
  figtree: "Work Sans",
  manrope: "Work Sans",
  "plus jakarta sans": "Work Sans",
  "space grotesk": "Work Sans",
  mulish: "Muli",
  outfit: "Poppins",
  sora: "Poppins",
  "bebas neue": "Oswald",
  fraunces: "Playfair Display",
  "source sans 3": "Source Sans Pro",
};

const ALIGHT_FONT_FAMILIES = new Map(
  Object.keys(ALIGHT_FONT_WEIGHTS).map((family) => [
    family.toLowerCase(),
    family,
  ]),
);

/** Resolve a CSS family to one Alight ships, defaulting to Roboto. */
function alightFontFamily(family: string) {
  const key = family.trim().replace(/\s+/g, " ").toLowerCase();
  return (
    ALIGHT_FONT_FAMILIES.get(key) ??
    ALIGHT_FONT_SUBSTITUTES[key] ??
    "Roboto"
  );
}

/** Snap to the closest weight the resolved family actually provides. */
function alightFontWeight(family: string, weight: number | undefined) {
  const target = Number.isFinite(weight) ? (weight as number) : 400;
  const weights = ALIGHT_FONT_WEIGHTS[family] ?? [400, 700];
  // Ties go to the heavier weight, so 600 renders as bold rather than medium.
  return weights.reduce((best, candidate) =>
    Math.abs(candidate - target) <= Math.abs(best - target) ? candidate : best,
  );
}

/**
 * A bare family name becomes an Alight font descriptor. Alight parses the
 * query string itself (`name` / `weight` / `italic`) and does not decode
 * percent escapes, so the family is emitted verbatim and only XML-escaped.
 */
function alightFont(family: string | undefined, weight: number | undefined) {
  const raw = (family ?? "").trim();
  if (!raw) return null;

  // Already an Alight descriptor: keep imported/system fonts, but normalize a
  // google-fonts descriptor so an unsupported name or weight cannot slip
  // through and show up in the app's "Missing Fonts" list.
  let requested = raw;
  let requestedWeight = weight;
  const query = raw.indexOf("?");
  if (query >= 0) {
    const scheme = raw.slice(0, query);
    if (scheme !== "googlefonts") return raw;
    const params = new Map(
      raw
        .slice(query + 1)
        .split("&")
        .map((pair) => {
          const eq = pair.indexOf("=");
          return eq < 0
            ? [pair.trim(), ""]
            : [pair.slice(0, eq).trim(), pair.slice(eq + 1).trim()];
        }),
    );
    const name = params.get("name") ?? "";
    if (!name) return null;
    requested = name;
    const parsed = Number(params.get("weight"));
    if (Number.isFinite(parsed)) requestedWeight = parsed;
  }

  const resolved = alightFontFamily(requested);
  return `googlefonts?name=${resolved}&weight=${alightFontWeight(resolved, requestedWeight)}`;
}

/** Friendly easing names mapped to Alight's serialized easing strings. */
const ALIGHT_EASING_PRESETS: Record<string, string | null> = {
  linear: null,
  none: null,
  ease: "cubicBezier 0.25 0.1 0.25 1",
  easeinout: "cubicBezier 0.42 0 0.58 1",
  easein: "cubicBezier 0.42 0 1 1",
  easeout: "cubicBezier 0 0 0.58 1",
};

/** Easing families the app's parser accepts as a raw `e` attribute. */
const ALIGHT_EASING_FAMILIES = new Set([
  "cubicBezier",
  "elastic",
  "bounce",
  "cyclic",
  "random",
  "step",
  "elasticStep",
  "reverse",
  "local",
]);

/**
 * Resolve a keyframe easing to Alight's serialized form. Friendly names cover
 * the common CSS curves; a raw Alight easing string passes through. Unknown
 * names fall back to linear rather than producing an invalid attribute.
 */
function alightEasing(value: string | undefined): string | null {
  const raw = (value ?? "").trim();
  if (!raw) return null;
  const compact = raw.toLowerCase().replace(/[^a-z]/g, "");
  if (compact in ALIGHT_EASING_PRESETS) {
    return ALIGHT_EASING_PRESETS[compact];
  }
  const head = raw.split(/\s+/)[0];
  if (!ALIGHT_EASING_FAMILIES.has(head)) return null;
  return raw.replace(/\s+/g, " ").slice(0, 160);
}

/**
 * Expands a layer's transform keys, anchoring the animation to the layer
 * window. Missing fields fall back to the layer's static value, and the first
 * and last frames are always present so Alight interpolates the full window.
 */
function alightKeys(layer: VideoLayerPlan): AlightKey[] {
  const base: AlightKey = {
    t: 0,
    x: layer.x,
    y: layer.y,
    w: layer.w,
    h: layer.h,
    rotation: layer.rotation,
    opacity: layer.opacity,
    scale: layer.scale ?? 1,
  };
  const raw = (layer.keys ?? []).map((key) => {
    const next: AlightKey = { ...base, t: key.t };
    if (key.x != null) next.x = key.x;
    if (key.y != null) next.y = key.y;
    if (key.w != null) next.w = key.w;
    if (key.h != null) next.h = key.h;
    if (key.rotation != null) next.rotation = key.rotation;
    if (key.opacity != null) next.opacity = key.opacity;
    if (key.scale != null) next.scale = key.scale;
    const easing = alightEasing(key.easing);
    if (easing) next.easing = easing;
    return next;
  });
  if (raw.length === 0) return [];
  const keys = raw.sort((a, b) => a.t - b.t);
  if (keys[0].t > 0) keys.unshift({ ...base, t: 0 });
  if (keys[keys.length - 1].t < 1) {
    const last = { ...keys[keys.length - 1], t: 1 };
    delete last.easing;
    keys.push(last);
  }
  const out: AlightKey[] = [];
  for (const key of keys) {
    const t = Math.min(1, Math.max(0, key.t));
    if (out.length > 0 && Math.abs(t - out[out.length - 1].t) < 1e-6) {
      out[out.length - 1] = { ...key, t };
    } else {
      out.push({ ...key, t });
    }
  }
  return out.length > 1 ? out : [];
}

type AlightKeyValue = { t: number; v: string; e?: string | null };

/** A keyable Alight value: one static attribute, or `<kf>` children. */
function alightKeyed(
  tag: string,
  values: AlightKeyValue[],
  indent: string,
  attributes = "",
  animators: string[] = [],
) {
  const distinct = new Set(values.map((value) => value.v));
  const hasEasing = values.some((value) => value.e);
  if (distinct.size <= 1 && !hasEasing && animators.length === 0) {
    return `${indent}<${tag}${attributes} value="${values[0]?.v ?? ""}"/>`;
  }
  return [
    `${indent}<${tag}${attributes}>`,
    ...animators.map((animator) => `${indent}  ${animator}`),
    ...values.map((value) => {
      const easing = value.e ? ` e="${xml(value.e)}"` : "";
      return `${indent}  <kf t="${coord(value.t)}" v="${value.v}"${easing}/>`;
    }),
    `${indent}</${tag}>`,
  ].join("\n");
}

/**
 * Native procedural animators for one transform property. `v2d.sine` animates
 * location/scale; `float.sine` animates rotation/opacity. Only the sine
 * animator attributes are emitted because those are the ones the bundled app
 * declares; an explicit `type` passes through for advanced use.
 */
function alightAnimatorTags(
  layer: VideoLayerPlan,
  target: "location" | "rotation" | "opacity" | "scale",
) {
  const tags: string[] = [];
  for (const animator of layer.animators ?? []) {
    if (animator.target !== target) continue;
    const vec = target === "location" || target === "scale";
    const type = animator.type ?? (vec ? "v2d.sine" : "float.sine");
    const frequency = animator.frequency ?? 2;
    if (vec) {
      const magnitudeX = animator.magnitudeX ?? animator.magnitude ?? 0;
      const magnitudeY = animator.magnitudeY ?? animator.magnitude ?? 0;
      tags.push(
        `<animator type="${xml(type)}" frequencyX="${coord(frequency)}" frequencyY="${coord(frequency)}" magnitudeX="${coord(magnitudeX)}" magnitudeY="${coord(magnitudeY)}"/>`,
      );
    } else {
      tags.push(
        `<animator type="${xml(type)}" frequency="${coord(frequency)}" magnitude="${coord(animator.magnitude ?? 0)}"/>`,
      );
    }
  }
  return tags;
}

function alightTransform(layer: VideoLayerPlan, indent: string) {
  const keys = alightKeys(layer);
  const values: AlightKey[] =
    keys.length > 0
      ? keys
      : [
          {
            t: 0,
            x: layer.x,
            y: layer.y,
            w: layer.w,
            h: layer.h,
            rotation: layer.rotation,
            opacity: layer.opacity,
            scale: layer.scale ?? 1,
          },
        ];
  const scaleAnimators = alightAnimatorTags(layer, "scale");
  const hasScale =
    scaleAnimators.length > 0 || values.some((key) => key.scale !== 1);
  return [
    `${indent}<transform>`,
    alightKeyed(
      "location",
      values.map((key) => ({
        t: key.t,
        v: `${coord(key.x + key.w / 2)},${coord(key.y + key.h / 2)},0.000000`,
        e: key.easing,
      })),
      `${indent}  `,
      "",
      alightAnimatorTags(layer, "location"),
    ),
    ...(hasScale
      ? [
          alightKeyed(
            "scale",
            values.map((key) => ({
              t: key.t,
              v: `${coord(key.scale)},${coord(key.scale)}`,
              e: key.easing,
            })),
            `${indent}  `,
            "",
            scaleAnimators,
          ),
        ]
      : []),
    alightKeyed(
      "rotation",
      values.map((key) => ({
        t: key.t,
        v: coord(key.rotation),
        e: key.easing,
      })),
      `${indent}  `,
      "",
      alightAnimatorTags(layer, "rotation"),
    ),
    alightKeyed(
      "opacity",
      values.map((key) => ({
        t: key.t,
        v: coord(key.opacity),
        e: key.easing,
      })),
      `${indent}  `,
      "",
      alightAnimatorTags(layer, "opacity"),
    ),
    `${indent}</transform>`,
  ].join("\n");
}

/** `.rect` spans ±size, so half the box in each axis is the layer's size. */
function alightSizeProperty(layer: VideoLayerPlan, indent: string) {
  const keys = alightKeys(layer);
  const values =
    keys.length > 0
      ? keys
      : [
          {
            t: 0,
            x: layer.x,
            y: layer.y,
            w: layer.w,
            h: layer.h,
            rotation: layer.rotation,
            opacity: layer.opacity,
            scale: layer.scale ?? 1,
          },
        ];
  return alightKeyed(
    "property",
    values.map((key) => ({
      t: key.t,
      v: `${coord(key.w / 2)},${coord(key.h / 2)}`,
      e: key.easing,
    })),
    indent,
    ' name="size" type="vec2"',
  );
}

/** Friendly effect names mapped to the ids bundled with Alight Motion. */
const ALIGHT_EFFECT_ALIASES: Record<string, string> = {
  blur: "com.alightcreative.effects.gaussianblur",
  "gaussian-blur": "com.alightcreative.effects.gaussianblur",
  "motion-blur": "com.alightcreative.effects.motionblur2",
  glow: "com.alightcreative.glow",
  "inner-glow": "com.alightcreative.inner-glow",
  shadow: "com.alightcreative.effects.shadow",
  "inner-shadow": "com.alightcreative.internal.shadow",
  outline: "com.alightcreative.effects.outlinebasic",
  brightness: "com.alightcreative.effects.brightcont",
  "brightness-contrast": "com.alightcreative.effects.brightcont",
  saturation: "com.alightcreative.effects.satvib",
  vibrance: "com.alightcreative.effects.satvib",
  exposure: "com.alightcreative.effects.exposure",
  sharpen: "com.alightcreative.effects.sharpen",
  vignette: "com.alightcreative.effects.vignette",
  chromakey: "com.alightcreative.effects.chromakey",
  "chroma-key": "com.alightcreative.effects.chromakey",
  fillbehind: "com.alightcreative.effects.fillbehind",
  "fill-behind": "com.alightcreative.effects.fillbehind",
  pixelate: "com.alightcreative.effects.pixelate",
  mosaic: "com.alightcreative.effects.mosaic",
  invert: "com.alightcreative.effects.invert",
  posterize: "com.alightcreative.effects.posterize",
  threshold: "com.alightcreative.effects.threshold",
  hue: "com.alightcreative.effects.hueshift",
  "hue-shift": "com.alightcreative.effects.hueshift",
  shake: "com.alightcreative.effects.shake2",
  oscillate: "com.alightcreative.effects.oscillate3",
  transform: "com.alightcreative.effects.transform",
  fade: "com.alightcreative.effects.fade",
};

function alightEffectId(effect: string) {
  const raw = effect.trim();
  const alias = ALIGHT_EFFECT_ALIASES[raw.toLowerCase()];
  return alias ?? raw.slice(0, 160);
}

function alightEffectType(
  name: string,
  value: VideoLayerEffectValue,
  explicit: VideoLayerEffectType | undefined,
): VideoLayerEffectType {
  if (explicit) return explicit;
  if (typeof value === "boolean") return "bool";
  if (typeof value === "number") return "float";
  if (Array.isArray(value)) {
    return value.length === 3 ? "vec3" : value.length === 4 ? "vec4" : "vec2";
  }
  if (typeof value === "string") {
    return /^#([0-9a-f]{6}|[0-9a-f]{8})$/i.test(value.trim())
      ? "color"
      : "string";
  }
  return "float";
}

function alightEffectValue(type: VideoLayerEffectType, value: VideoLayerEffectValue) {
  if (type === "bool") return value === true ? "true" : "false";
  if (type === "int") {
    const number = Number(value);
    return Number.isFinite(number) ? String(Math.round(number)) : "0";
  }
  if (type === "color") return alightColor(String(value));
  if (type === "vec2" || type === "vec3" || type === "vec4") {
    const expected = type === "vec2" ? 2 : type === "vec3" ? 3 : 4;
    if (Array.isArray(value) && value.length === expected) {
      return value.map((entry) => coord(entry)).join(",");
    }
    return Array.from({ length: expected }, () => "0.000000").join(",");
  }
  if (type === "string" || type === "uri") return String(value);
  const number = Number(value);
  return coord(Number.isFinite(number) ? number : 0);
}

/** Native Alight visual effects, serialized with static or keyed params. */
function alightEffects(layer: VideoLayerPlan, indent: string) {
  const blocks: string[] = [];
  for (const effect of layer.effects ?? []) {
    const id = alightEffectId(effect.effect);
    if (!id) continue;
    const lines = [
      `${indent}<effect id="${xml(id)}" locallyApplied="${effect.local ? "true" : "false"}">`,
    ];
    const names = new Set([
      ...Object.keys(effect.params ?? {}),
      ...Object.keys(effect.keys ?? {}),
    ]);
    for (const name of names) {
      const keyed = effect.keys?.[name];
      if (keyed && keyed.length > 0) {
        const type = alightEffectType(
          name,
          keyed[0].value,
          effect.types?.[name],
        );
        lines.push(`${indent}  <property name="${xml(name)}" type="${type}">`);
        for (const key of keyed) {
          const easing = alightEasing(key.easing);
          const e = easing ? ` e="${xml(easing)}"` : "";
          lines.push(
            `${indent}    <kf t="${coord(key.t)}" v="${xml(alightEffectValue(type, key.value))}"${e}/>`,
          );
        }
        lines.push(`${indent}  </property>`);
        continue;
      }
      const value = effect.params?.[name];
      if (value === undefined) continue;
      const type = alightEffectType(name, value, effect.types?.[name]);
      if (type === "string") {
        lines.push(
          `${indent}  <property name="${xml(name)}" type="string">${xml(String(value))}</property>`,
        );
      } else {
        lines.push(
          `${indent}  <property name="${xml(name)}" type="${type}" value="${xml(alightEffectValue(type, value))}"/>`,
        );
      }
    }
    lines.push(`${indent}</effect>`);
    blocks.push(lines.join("\n"));
  }
  return blocks;
}

/** Gradient child. Alight positions are normalized to the layer bounds. */
function alightGradient(gradient: VideoLayerGradient, indent: string) {
  const type = gradient.type ?? "linear";
  const start = gradient.start ?? [0, 0];
  const end = gradient.end ?? [1, 1];
  return `${indent}<gradient type="${type}" startColor="${alightColor(gradient.startColor)}" endColor="${alightColor(gradient.endColor)}" start="${coord(start[0])},${coord(start[1])}" end="${coord(end[0])},${coord(end[1])}"/>`;
}

/** `blending` is only emitted when the layer is not in normal mode. */
function alightBlendAttribute(layer: VideoLayerPlan) {
  if (!layer.blend || layer.blend === "normal") return "";
  return ` blending="${xml(layer.blend)}"`;
}

function alightMediaElement(media: {
  uri: string;
  name: string;
  title?: string;
  mimeType: string;
  size?: number | null;
  width?: number | null;
  height?: number | null;
  duration?: number | null;
}) {
  const attributes = [
    `uri="${xml(media.uri)}"`,
    `filename="${xml(media.name)}"`,
    `title="${xml(media.title ?? media.name)}"`,
    `type="${xml(media.mimeType)}"`,
  ];
  if (typeof media.size === "number" && media.size > 0) {
    attributes.push(`size="${Math.round(media.size)}"`);
  }
  if (typeof media.duration === "number" && media.duration > 0) {
    attributes.push(`duration="${Math.round(media.duration * 1000)}"`);
  }
  if (typeof media.width === "number" && media.width > 0) {
    attributes.push(`width="${Math.round(media.width)}"`);
  }
  if (typeof media.height === "number" && media.height > 0) {
    attributes.push(`height="${Math.round(media.height)}"`);
  }
  return `  <media ${attributes.join(" ")}/>`;
}

function alightXml(input: EditorTimelineInput) {
  const {
    alightClips,
    alightLayers,
    alightMedia,
    clips,
    duration,
    fps,
    height,
    name,
    width,
  } = input;
  const totalTime = Math.max(0, Math.round(duration * 1000));
  const mediaByFileId = new Map<string, EditorAlightMedia>();
  for (const media of alightMedia ?? []) {
    if (media.fileId) mediaByFileId.set(media.fileId, media);
  }

  // Original clips replace the flattened shot renders only when every declared
  // window resolved to a gallery copy; a partial set would silently drop
  // footage, so fall back to the complete shot list instead. When the scene
  // declares native layers, those define the composition, so unresolved clips
  // must not re-introduce the flattened montage underneath them.
  const declaredLayers = alightLayers ?? [];
  const hasDeclaredLayers = declaredLayers.length > 0;
  const declaredClips = (alightClips ?? []).filter(
    (clip) => clip.fileId && mediaByFileId.has(clip.fileId),
  );
  const useDeclaredClips =
    declaredClips.length > 0 &&
    declaredClips.length === (alightClips ?? []).length;

  const mediaDeclarations: string[] = [];
  const seenMedia = new Set<string>();
  const pushMedia = (media: EditorAlightMedia) => {
    if (seenMedia.has(media.uri)) return;
    seenMedia.add(media.uri);
    mediaDeclarations.push(alightMediaElement(media));
  };

  const elements: { z: number; order: number; xml: string }[] = [];
  let order = 0;
  let id = 1;

  if (useDeclaredClips) {
    for (const clip of declaredClips) {
      const media = mediaByFileId.get(clip.fileId!)!;
      pushMedia(media);
      const start = Math.min(
        totalTime,
        Math.max(0, Math.round(clip.start * 1000)),
      );
      const end = Math.min(
        totalTime,
        Math.max(start, Math.round(clip.end * 1000)),
      );
      if (end <= start) continue;
      const rect =
        clip.x != null && clip.y != null && clip.w != null && clip.h != null
          ? { x: clip.x, y: clip.y, w: clip.w, h: clip.h }
          : { x: 0, y: 0, w: width, h: height };
      const inTime = Math.max(0, Math.round(clip.from * 1000));
      const outTime = inTime + (end - start);
      elements.push({
        z: 0,
        order: order++,
        xml: [
          `  <shape id="${id++}" label="${xml(clip.label)}" startTime="${start}" endTime="${end}" fillType="media" fillVideo="${xml(media.uri)}" inTime="${inTime}" outTime="${outTime}" mediaFillMode="${clip.fit === "fit" ? "fit" : "fill"}" s=".rect">`,
          "    <transform>",
          `      <location value="${coord(rect.x + rect.w / 2)},${coord(rect.y + rect.h / 2)},0.000000"/>`,
          `      <opacity value="${coord(clip.opacity ?? 1)}"/>`,
          "    </transform>",
          `    <property name="size" type="vec2" value="${coord(rect.w / 2)},${coord(rect.h / 2)}"/>`,
          "  </shape>",
        ].join("\n"),
      });
    }
  } else if (!hasDeclaredLayers) {
    // Flattened fallback: one full-frame video layer per shot/gap. Skipped
    // when native layers are declared, because the shot MP4s already contain
    // those layers burned in.
    for (const clip of clips) {
      const start = Math.min(
        totalTime,
        Math.max(0, Math.round(clip.start * 1000)),
      );
      const end = Math.min(
        totalTime,
        Math.max(start, Math.round(clip.end * 1000)),
      );
      if (end <= start) continue;
      const uri = alightMediaUri(clip);
      if (!seenMedia.has(uri)) {
        seenMedia.add(uri);
        mediaDeclarations.push(
          alightMediaElement({
            uri,
            name: clip.fileName,
            title: clip.label,
            mimeType: "video/mp4",
            size: clip.mediaSize,
            width,
            height,
            duration: clip.duration,
          }),
        );
      }
      elements.push({
        z: 0,
        order: order++,
        xml: [
          `  <shape id="${id++}" label="${xml(clip.label)}" startTime="${start}" endTime="${end}" fillType="media" fillVideo="${xml(uri)}" inTime="0" mediaFillMode="fill" s=".rect">`,
          "    <transform>",
          `      <location value="${coord(width / 2)},${coord(height / 2)},0.000000"/>`,
          "    </transform>",
          `    <property name="size" type="vec2" value="${coord(width / 2)},${coord(height / 2)}"/>`,
          "  </shape>",
        ].join("\n"),
      });
    }
  }

  for (const layer of declaredLayers) {
    const start = Math.min(
      totalTime,
      Math.max(0, Math.round(layer.start * 1000)),
    );
    const end = Math.min(
      totalTime,
      Math.max(start, Math.round(layer.end * 1000)),
    );
    if (end <= start) continue;
    const z = Number.isFinite(layer.z) ? layer.z : order + 1;

    if (layer.type === "text") {
      const font = alightFont(layer.fontFamily, layer.fontWeight);
      // Alight rasterizes text at `size * 3` scene units (TextElementKt uses
      // `fontSize * 3.0f` for the paint and then draws the bitmap 1:1), so a
      // canvas font size in scene pixels is a third of the XML `size`.
      const size = (layer.fontSize ?? 48) / 3;
      const attributes = [
        `id="${id++}"`,
        `label="${xml(layer.label)}"`,
        `startTime="${start}"`,
        `endTime="${end}"`,
        `fillType="${layer.gradient ? "gradient" : "color"}"`,
        `size="${coord(size)}"`,
        ...(font ? [`font="${xml(font)}"`] : []),
        `wrapWidth="${Math.round(layer.w)}"`,
        `align="${layer.align ?? "center"}"`,
        alightBlendAttribute(layer).trim(),
      ].filter(Boolean);
      elements.push({
        z,
        order: order++,
        xml: [
          `  <text ${attributes.join(" ")}>`,
          alightTransform(layer, "    "),
          `    <fillColor value="${alightColor(layer.color)}"/>`,
          ...(layer.gradient ? [alightGradient(layer.gradient, "    ")] : []),
          ...alightEffects(layer, "    "),
          `    <content>${xml(layer.text ?? "")}</content>`,
          "  </text>",
        ].join("\n"),
      });
      continue;
    }

    if (layer.type === "image") {
      const media = layer.fileId ? mediaByFileId.get(layer.fileId) : null;
      if (!media) continue;
      pushMedia(media);
      elements.push({
        z,
        order: order++,
        xml: [
          `  <shape id="${id++}" label="${xml(layer.label)}" startTime="${start}" endTime="${end}" fillType="media" fillImage="${xml(media.uri)}" mediaFillMode="${layer.fit === "fit" ? "fit" : "fill"}" s=".rect"${alightBlendAttribute(layer)}>`,
          alightTransform(layer, "    "),
          alightSizeProperty(layer, "    "),
          ...alightEffects(layer, "    "),
          "  </shape>",
        ].join("\n"),
      });
      continue;
    }

    const rounded = Boolean(layer.radius && layer.radius > 0);
    elements.push({
      z,
      order: order++,
      xml: [
        `  <shape id="${id++}" label="${xml(layer.label)}" startTime="${start}" endTime="${end}" fillType="${layer.gradient ? "gradient" : "color"}" s=".${rounded ? "roundrect" : "rect"}"${alightBlendAttribute(layer)}>`,
        alightTransform(layer, "    "),
        `    <fillColor value="${alightColor(layer.fill)}"/>`,
        ...(layer.gradient ? [alightGradient(layer.gradient, "    ")] : []),
        alightSizeProperty(layer, "    "),
        ...(rounded
          ? [
              `    <property name="cornerRadius" type="float" value="${coord(layer.radius!)}"/>`,
            ]
          : []),
        ...alightEffects(layer, "    "),
        "  </shape>",
      ].join("\n"),
    });
  }

  // Alight paints elements back-to-front in document order.
  elements.sort((a, b) => a.z - b.z || a.order - b.order);

  return [
    "<?xml version='1.0' encoding='UTF-8' ?>",
    `<scene title="${xml(name)}" width="${width}" height="${height}" exportWidth="${width}" exportHeight="${height}" bgcolor="#FF000000" totalTime="${totalTime}" fps="${fps}" modifiedTime="${Date.now()}" amver="106" ffver="106" am="${ALIGHT_APP}" amplatform="android">`,
    ...mediaDeclarations,
    ...elements.map((element) => element.xml),
    "</scene>",
    "",
  ].join("\n");
}

function rateBlock(fps: number, indent: string) {
  const { timebase, ntsc } = fcp7Rate(fps);
  return [
    `${indent}<rate>`,
    `${indent}  <timebase>${timebase}</timebase>`,
    `${indent}  <ntsc>${ntsc ? "TRUE" : "FALSE"}</ntsc>`,
    `${indent}</rate>`,
  ].join("\n");
}

function fcpxml(input: EditorTimelineInput) {
  const { clips, duration, fps, height, name, width } = input;
  const totalFrames = frameCount(duration, fps);
  const formatName = `FFVideoFormat${width}x${height}p${Math.round(fps)}`;

  const assets = clips
    .map((clip, index) => {
      const durationFrames = frameCount(clip.duration, fps);
      const audio = clip.hasAudio
        ? ' hasAudio="1" audioSources="1" audioChannels="2" audioRate="48k"'
        : ' hasAudio="0"';
      return [
        `    <asset id="a${index + 1}" name="${xml(clip.fileName)}" start="${fcpxTime(0, fps)}" duration="${fcpxTime(durationFrames, fps)}" hasVideo="1"${audio}>`,
        `      <media-rep kind="original-media" src="clips/${xml(clip.fileName)}"/>`,
        `    </asset>`,
      ].join("\n");
    })
    .join("\n");

  const spine = clips
    .map((clip, index) => {
      const startFrames = frameCount(clip.start, fps);
      const endFrames = frameCount(clip.end, fps);
      const clipFrames = Math.max(0, endFrames - startFrames);
      return `          <asset-clip ref="a${index + 1}" name="${xml(clip.label)}" offset="${fcpxTime(startFrames, fps)}" start="${fcpxTime(0, fps)}" duration="${fcpxTime(clipFrames, fps)}"/>`;
    })
    .join("\n");

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    "<!DOCTYPE fcpxml>",
    '<fcpxml version="1.11">',
    "  <resources>",
    `    <format id="r1" name="${xml(formatName)}" frameDuration="${fcpxTime(1, fps)}" width="${width}" height="${height}"/>`,
    assets,
    "  </resources>",
    "  <library>",
    `    <event name="${xml(name)}">`,
    `      <project name="${xml(name)}">`,
    `        <sequence format="r1" duration="${fcpxTime(totalFrames, fps)}" tcStart="${fcpxTime(0, fps)}" tcFormat="NDF" audioLayout="stereo" audioRate="48k">`,
    "          <spine>",
    spine,
    "          </spine>",
    "        </sequence>",
    "      </project>",
    "    </event>",
    "  </library>",
    "</fcpxml>",
    "",
  ].join("\n");
}

function fcp7Xml(input: EditorTimelineInput) {
  const { clips, duration, fps, name } = input;
  const totalFrames = fcp7Frames(duration, fps);
  const videoItems = clips
    .map((clip, index) => {
      const start = fcp7Frames(clip.start, fps);
      const end = fcp7Frames(clip.end, fps);
      const clipFrames = Math.max(0, end - start);
      const src = `clips/${xml(clip.fileName)}`;
      const audio = clip.hasAudio
        ? [
            "              <media>",
            "                <video>",
            `                  <samplecharacteristics><width>${input.width}</width><height>${input.height}</height></samplecharacteristics>`,
            "                </video>",
            "                <audio>",
            "                  <samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics>",
            "                  <channelcount>2</channelcount>",
            "                </audio>",
            "              </media>",
          ].join("\n")
        : [
            "              <media>",
            "                <video>",
            `                  <samplecharacteristics><width>${input.width}</width><height>${input.height}</height></samplecharacteristics>`,
            "                </video>",
            "              </media>",
          ].join("\n");
      return [
        `          <clipitem id="clipitem-${index + 1}">`,
        `            <name>${xml(clip.fileName)}</name>`,
        `            <duration>${clipFrames}</duration>`,
        rateBlock(fps, "            "),
        `            <start>${start}</start>`,
        `            <end>${end}</end>`,
        "            <in>0</in>",
        `            <out>${clipFrames}</out>`,
        `            <file id="file-${index + 1}">`,
        `              <name>${xml(clip.fileName)}</name>`,
        `              <pathurl>${src}</pathurl>`,
        rateBlock(fps, "              "),
        `              <duration>${clipFrames}</duration>`,
        "              <timecode>",
        rateBlock(fps, "                "),
        "                <string>00:00:00:00</string>",
        "                <frame>0</frame>",
        "                <displayformat>NDF</displayformat>",
        "              </timecode>",
        audio,
        "            </file>",
        "          </clipitem>",
      ].join("\n");
    })
    .join("\n");

  const audioItems = clips
    .filter((clip) => clip.hasAudio)
    .map((clip, index) => {
      const start = fcp7Frames(clip.start, fps);
      const end = fcp7Frames(clip.end, fps);
      const clipFrames = Math.max(0, end - start);
      const src = `clips/${xml(clip.fileName)}`;
      return [
        `          <clipitem id="clipitem-audio-${index + 1}">`,
        `            <name>${xml(clip.fileName)}</name>`,
        `            <duration>${clipFrames}</duration>`,
        rateBlock(fps, "            "),
        `            <start>${start}</start>`,
        `            <end>${end}</end>`,
        "            <in>0</in>",
        `            <out>${clipFrames}</out>`,
        "            <sourcetrack><mediatype>audio</mediatype><trackindex>1</trackindex></sourcetrack>",
        `            <file id="file-audio-${index + 1}">`,
        `              <name>${xml(clip.fileName)}</name>`,
        `              <pathurl>${src}</pathurl>`,
        rateBlock(fps, "              "),
        `              <duration>${clipFrames}</duration>`,
        "              <media>",
        "                <audio>",
        "                  <samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics>",
        "                  <channelcount>2</channelcount>",
        "                </audio>",
        "              </media>",
        "            </file>",
        "          </clipitem>",
      ].join("\n");
    })
    .join("\n");

  const audioTrack =
    audioItems.length > 0
      ? [
          "      <audio>",
          "        <format><samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics></format>",
          "        <track>",
          audioItems,
          "        </track>",
          "      </audio>",
        ].join("\n")
      : "";

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    "<!DOCTYPE xmeml>",
    '<xmeml version="4">',
    '  <sequence id="sequence-1">',
    `    <name>${xml(name)}</name>`,
    `    <duration>${totalFrames}</duration>`,
    rateBlock(fps, "    "),
    "    <timecode>",
    rateBlock(fps, "      "),
    "      <string>00:00:00:00</string>",
    "      <frame>0</frame>",
    "      <displayformat>NDF</displayformat>",
    "    </timecode>",
    "    <media>",
    "      <video>",
    `        <format><samplecharacteristics><width>${input.width}</width><height>${input.height}</height><anamorphic>FALSE</anamorphic><pixelaspectratio>square</pixelaspectratio><fielddominance>none</fielddominance></samplecharacteristics></format>`,
    "        <track>",
    videoItems,
    "        </track>",
    "      </video>",
    audioTrack,
    "    </media>",
    "  </sequence>",
    "</xmeml>",
    "",
  ]
    .filter((line) => line !== "")
    .join("\n");
}

function rationalTime(frames: number, fps: number) {
  return {
    OTIO_SCHEMA: "RationalTime.1",
    rate: fps,
    value: frames,
  };
}

function timeRange(frames: number, fps: number) {
  return {
    OTIO_SCHEMA: "TimeRange.1",
    start_time: rationalTime(0, fps),
    duration: rationalTime(frames, fps),
  };
}

function otio(input: EditorTimelineInput) {
  const { clips, fps, name } = input;
  const children = clips.map((clip) => {
    const frames = frameCount(clip.duration, fps);
    const metadata: Record<string, unknown> = {};
    if (clip.shotId) metadata.mobile_agent_shot = clip.shotId;
    return {
      OTIO_SCHEMA: "Clip.2",
      name: clip.label,
      metadata,
      source_range: timeRange(frames, fps),
      media_reference: {
        OTIO_SCHEMA: "ExternalReference.1",
        name: clip.fileName,
        metadata: {},
        target_url: `clips/${clip.fileName}`,
        available_range: timeRange(frames, fps),
      },
    };
  });

  const timeline = {
    OTIO_SCHEMA: "Timeline.1",
    name,
    global_start_time: rationalTime(0, fps),
    metadata: {},
    tracks: {
      OTIO_SCHEMA: "Stack.1",
      name: "tracks",
      metadata: {},
      children: [
        {
          OTIO_SCHEMA: "Track.1",
          name: "Video 1",
          kind: "Video",
          metadata: {},
          children,
        },
      ],
    },
  };

  return `${JSON.stringify(timeline, null, 2)}\n`;
}

function edl(input: EditorTimelineInput) {
  const { clips, duration, fps, name } = input;
  const { timebase } = fcp7Rate(fps);
  const lines = [
    `TITLE: ${name.replace(/[\r\n]+/g, " ")}`,
    "FCM: NON-DROP FRAME",
    "",
  ];

  clips.forEach((clip, index) => {
    const start = fcp7Frames(clip.start, fps);
    const end = fcp7Frames(clip.end, fps);
    const clipFrames = Math.max(0, end - start);
    const reel = `CLIP${String(index + 1).padStart(3, "0")}`;
    const channel = clip.hasAudio ? "AA/V" : "V";
    lines.push(
      `${String(index + 1).padStart(3, "0")}  ${reel.padEnd(8)} ${channel.padEnd(5)} C        ${timecode(0, timebase)} ${timecode(clipFrames, timebase)} ${timecode(start, timebase)} ${timecode(end, timebase)}`,
    );
    lines.push(`* FROM CLIP NAME: ${clip.fileName}`);
    lines.push(`* SOURCE FILE: clips/${clip.fileName}`);
    lines.push("");
  });

  lines.push(
    `* TOTAL TIMELINE: ${timecode(fcp7Frames(duration, fps), timebase)}`,
  );
  return `${lines.join("\n")}\n`;
}

function shotsCsv(input: EditorTimelineInput) {
  const rows = [
    [
      "index",
      "file",
      "label",
      "start_seconds",
      "end_seconds",
      "duration_seconds",
      "has_audio",
      "shot_id",
    ].join(","),
  ];
  input.clips.forEach((clip, index) => {
    rows.push(
      [
        index + 1,
        csvCell(`clips/${clip.fileName}`),
        csvCell(clip.label),
        clip.start,
        clip.end,
        clip.duration,
        clip.hasAudio,
        clip.shotId ?? "",
      ].join(","),
    );
  });
  return `${rows.join("\n")}\n`;
}

function readme(input: EditorTimelineInput) {
  const { clips, duration, fps, galleryAlbum, height, name, width } = input;
  const hasLayers = (input.alightLayers?.length ?? 0) > 0;
  const hasClips = (input.alightClips?.length ?? 0) > 0;
  const albumLine = galleryAlbum
    ? `The finished video, every clip, and any original layer images/videos were also copied into the gallery album "${galleryAlbum}". Alight Motion's timeline and the other mobile editors read the media from there.`
    : "The media was not copied to a gallery album (permission or export unavailable). Extract this package and import the `clips/` files from your file browser instead; timeline-alight.xml will need its media relinked.";

  return [
    `${name} — editor package`,
    "=".repeat(48),
    "",
    `Video: ${width}x${height}, ${fps} fps, ${duration.toFixed(2)} s, H.264 video + AAC audio (MP4).`,
    `Clips: ${clips.length} file${clips.length === 1 ? "" : "s"} in timeline order.`,
    "",
    albumLine,
    "",
    "WHAT IS IN THIS PACKAGE",
    "  clips/            One MP4 per shot (or gap between shots), in timeline order.",
    "  timeline-alight.xml Alight Motion project (editable layers when declared).",
    "  timeline.fcpxml  FCPXML 1.11 (Final Cut Pro, DaVinci Resolve).",
    "  timeline-fcp7.xml FCP7 XML / xmeml v4 (Premiere Pro, DaVinci Resolve).",
    "  timeline.otio    OpenTimelineIO timeline (Resolve, newer Premiere).",
    "  timeline.edl     CMX3600 cut list fallback.",
    "  shots.csv        Shot list with exact seconds.",
    "",
    "The finished full video is delivered separately in the app (and copied to",
    "the gallery album) so it is not duplicated inside this ZIP. Rebuild it on",
    "your editor timeline from clips/, or use the separate full video as-is.",
    "",
    "ALIGHT MOTION",
    "  Import timeline-alight.xml: open Alight Motion, go to Templates > Upload,",
    "  then pick the XML (or share the file to Alight Motion from your file",
    "  manager).",
    ...(hasLayers || hasClips
      ? [
          "  It opens as an editable project: text, image, and shape layers are",
          "  separate, and each declared video clip keeps its own window and",
          "  trim. The layers point at the files in the gallery album above, so",
          "  keep that album intact. If a layer shows as missing media, tap it",
          "  and replace it with the matching album or clips/ file.",
        ]
      : [
          "  It opens as a correctly timed project with one full-frame video",
          "  layer per shot. Those layers are flattened renders, not separate",
          "  text/image overlays: declare `layers` in the MOBILE_AGENT_VIDEO",
          "  contract to export editable elements. The layers point at the clips",
          "  in the gallery album above, so keep that album intact.",
        ]),
    `  A standalone copy is saved to Downloads as "${name}-alight.xml", so it`,
    "  can be imported without extracting this ZIP.",
    "",
    "OTHER MOBILE EDITORS (CapCut, KineMaster, VN, InShot, ...)",
    "  These import media, not project XML. Open the gallery album above (or",
    "  import the extracted clips/ files), then add the clips to a new project",
    "  in order. The full video is the ready-to-share version.",
    "",
    "CAPCUT DESKTOP",
    "  Import the clips/ files (or the finished video) from Media > Import.",
    "  CapCut desktop does not import FCPXML/FCP7 XML/EDL/OTIO.",
    "",
    "PREMIERE PRO",
    "  File > Import > timeline-fcp7.xml. If Premiere asks for media, point it at",
    "  the clips/ folder in this package. Keep the folder structure intact.",
    "",
    "DAVINCI RESOLVE",
    "  File > Import > Timeline > timeline.fcpxml (or timeline.otio). Media is",
    "  resolved relative to clips/; relink if you moved files out of the package.",
    "",
    "FINAL CUT PRO",
    "  File > Import > XML > timeline.fcpxml. Media resolves relative to clips/.",
    "",
    "NOTES",
    "  - Keep timeline files next to the clips/ folder; paths are relative.",
    "  - Each clip is trimmed to its shot window. Shot order is the timeline order.",
    "  - Audio is AAC stereo. Very short fades may exist at internal segment seams.",
    "  - timeline.edl is a fallback: EDL carries reel names, so relink media if",
    "    your editor asks, or use one of the XML timelines instead.",
    "",
  ].join("\n");
}

export function buildEditorTimelineFiles(
  input: EditorTimelineInput,
): EditorTimelineFiles {
  const safe: EditorTimelineInput = {
    ...input,
    duration: Math.max(0, input.duration),
    fps: input.fps > 0 ? input.fps : 30,
    clips: input.clips.map((clip) => ({
      ...clip,
      duration: Math.max(0, clip.end - clip.start),
    })),
  };
  if (safe.clips.length === 0) {
    throw new Error("An editor package needs at least one clip.");
  }
  if (safe.duration <= EPSILON) {
    throw new Error("An editor package needs a positive timeline duration.");
  }
  return {
    alightXml: alightXml(safe),
    fcpxml: fcpxml(safe),
    fcp7Xml: fcp7Xml(safe),
    otio: otio(safe),
    edl: edl(safe),
    csv: shotsCsv(safe),
    readme: readme(safe),
  };
}
