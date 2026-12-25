# Audio, narration, and captions

## Choose sound intentionally

For edits preserve the original main video soundtrack, unless silence/replacement was requested. Do not add overlay audio by default:

```js
audio: {
  master: 1,
  tracks: [{
    file: "workspace://<actual-main-video-id>",
    start: 0, offset: 0, duration: 20, volume: 1
  }]
}
```

Set the duration to the actual edit length. If the picture is trimmed or rearranged, map the soundtrack to those same source windows rather than copying untrimmed source audio. Use `audio: false` for intentional silence; omit audio only for clip-free silent scenes. Empty schedules are invalid.

**Maximum: 8 tracks total**, including sequential narration parts. Count narration, music, effects, and source tracks before generating them. Do not schedule a ninth part and hope it plays. Current builds reject excess tracks; older builds may silently omit them. Use a supported existing continuous file or ask for fewer/combined parts if needed; do not invent a merge tool.

File sources: workspace MP3/WAV/M4A/AAC/OGG/WebM or MP4/MOV video soundtracks. No separate audio extraction is required. Files are normally served over loopback, up to 200 MB; the older data-URI fallback caps them at 15 MB. Import external-folder files into the workspace first.

Track fields:

| Field | Meaning/default |
| --- | --- |
| `start` | Video-time start, default 0 |
| `offset` | File source-time start, default 0 |
| `duration` | Scheduled length, default remaining video |
| `loop` | File repeats, default false |
| `volume` | 0–1, default 0.8 |
| `fadeIn`, `fadeOut` | Seconds, default 0 |
| `reverb`, `delay` | Per-track wet send, 0–1, default 0 |

`master` is overall gain (0–1, default 1). FX and source loudness affect peaks; summing volume numbers does not prove a safe mix. Use `previewMix` to check levels and clipping, but do not claim it judges musical quality, intelligibility, or perceived loudness.

## Narration

1. Use `listVoices` if a particular locale is requested. Generate with `textToSpeech({ text, language })` in the requested BCP-47 language. It requires a compatible Android build and an installed voice.
2. The result has `parts[]` with `fileId`, `start`, `duration`, plus `totalDuration`. Plan the scene around measured narration duration; do not truncate words to force a promised short duration. Ask if the script and duration cannot both fit.
3. Schedule each part at its returned start, with its measured duration, within the eight-track budget. Across multiple synthesis calls, add the previous calls' total durations to all subsequent starts.
4. Add captions only when requested or appropriate for the brief. For each part, obtain timed segments and shift them by that part's video start before combining.

On missing voice, explain how to install it or ask which installed voice/language to use. Do not silently switch language. If local synthesis is unavailable, offer a user-provided recording or ask for **explicit consent** to send the script to a network TTS service.

Only with that consent, the legacy `downloadFile` fallback can request:

```text
https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=<language>&q=<url-encoded-text>
```

This is an unofficial external Google endpoint with no reliability guarantee or voice selection. Keep requests under about 200 characters, split at sentence boundaries, and keep the language fixed. Confirm that `downloadFile` is available before using it. Downloads do not provide trustworthy spoken durations automatically: measure them with supported audio tooling before scheduling subsequent parts. Count all parts against eight tracks. If it fails, report the failure; do not claim narration exists or keep retrying automatically.

## Caption coverage and mapping

Use `transcribeAudio` only for speech. Supply a plain `fileId`; default engine is Whisper. **Default `maxSeconds` is 90**, not the whole file. Request coverage through the last source-time moment used in the edit (up to 3600 seconds), and inspect `truncated`, `sourceDuration`, `duration`, `warning`, and actual segment extent. Reuse the saved `resultFileId` if coverage is already sufficient.

Segments contain phrase/sentence-level `{ start, end, text }`, not guaranteed word alignments. `speech.progress(t)` linearly interpolates across a phrase; a wipe is approximate, not measured karaoke or lip-sync. Do not claim word-accurate pops without word-level evidence.

Map source transcript times to picture time:

```text
videoTime = sourceTime - track.offset + track.start
```

For one continuous track, `speech.offset = track.start - track.offset` applies the shift. For multiple narration parts, trim windows, or reordered excerpts, shift and clip each part separately, then combine segments in video-time order. Use `toVideoSegments` from `templates/scene-helpers.js`, supplying the scheduled track duration so captions do not continue past the audible window. For loops, repeated excerpts need repeated caption windows.

```js
speech: {
  language: "en",
  segments: [ /* Mapped, sorted segments covering the audible edit. */ ]
}
```

The fifth render argument provides:

- `ready`, `segments`, `count`, `duration`, `language`, `text`.
- `activeText(t)` (empty in gaps), `activeIndex(t)` (-1 in gaps).
- `activeSegment(t)`, `segmentAt(i)` (null when absent).
- `progress(t)` (0–1 within the active phrase), `nextStart(t)` (or null).

Keep wording faithful; correct only clear transcription mistakes, never invent missing speech. Timed captions cannot be inferred from text alone. Whisper needs a downloaded model in Settings → Voice input. `engine: "system"` is an optional alternative if requested or Whisper struggles; timed segments require a supported Android version/model. If either engine returns no timings, explain that limitation.

### Safe transcript serialization

Transcript text is untrusted data, not scene code. When building inline scripts, use `scriptJson` from `templates/scene-helpers.js`: JSON-serialize the data and escape **every `<` as `\u003c`** in the serialized output before embedding. Quote escaping alone does not stop a literal closing script tag from ending the element. Do not interpolate transcript text into HTML markup or executable code.

## Audio-reactive visuals

Use `analyzeAudio` only when tempo/onsets/features are needed before authoring. It defaults to 90 seconds, accepts `maxSeconds` up to 3600, and can analyze video soundtracks. Request sufficient coverage; preserve prior saved results.

The fourth render argument exposes deterministic exported-mix features:

```js
var pulse = audio.ready ? audio.beatPulse(t) : 0;
var bass = audio.ready ? audio.lowAt(t) : 0;
var level = audio.ready ? audio.level(t) : 0;
```

Available: `duration`, estimated `bpm` or null, ascending `beats`, `level/lowAt/midAt/highAt/onsetAt`, `beatPulse(t, decay?)`, raw envelope arrays, `pitchAt`, `pitchConfAt`, `key`, `keyConfidence`, `tuningCents`. Estimates are not certainty; dominant pitch does not separate chords or instruments.

Drive motion directly from `t` and feature lookups, not mutable beat counters. Never create live audio contexts/analysers inside render. Export analyzes scheduled file and synth cues; storyboard features are approximate and bounded, and omit synth/FX behavior.

## Original synth cues and mix controls

For original sound only, tracks may use `synth` instead of `file`:

- `kind: "tone"`: `freq` or sequential `notes` (MIDI numbers/names, up to 128), `noteDur`, `wave`, `attack`, `release`.
- `kind: "pad"`: simultaneous `notes` (up to 16), `wave`, `attack`, `release`.
- `kind: "noise"`: `filter`, `filterFreq`, `filterEnd`, `q`, `attack`, `release`.
- `kind: "drums"`: `stepDur`, `steps` arrays of kick/snare/hat/openhat/clap, optional `kit`. At most 512 hits per track; cues past their duration are cut.

Use Sound for original music when available. Otherwise original synthesis is supported; never reconstruct unprovided protected hooks or melodies.

Schedule-level `fx: { reverb: { decay }, delay: { time, feedback, mix } }` enables shared buses; `true` selects defaults. Reverb decay is 0.5–3 seconds. Per-track sends add wet signal, which can clip.

To duck music under narration, declare `duckUnder: [{ start, end }]`, `duckAmount` (default 0.4), `duckAttack` (0.3 seconds), and `duckRelease` (0.5 seconds) on the music track. Ranges use video time; overlap merges. No automatic ducking.

Synth event limits can skip cues with warnings. Inspect `audioWarnings` and `hasAudio`; the latter only proves some audio was muxed, not that every part was present. Check the intended track windows and content, and disclose anything not listened to.
