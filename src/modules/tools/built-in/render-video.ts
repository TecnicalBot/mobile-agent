import { File } from "expo-file-system";
import { tool } from "ai";
import { z } from "zod";

import type { WorkspaceRepository } from "@/core/db/database";
import { createWorkspaceFileService } from "@/core/services/workspace-file-service";
import { readContractDuration } from "@/modules/preview/video-audio";
import { VIDEO_RUNTIME_GUIDANCE } from "@/modules/preview/video-runtime-guidance";
import {
  inlineAudioAssets,
  inlineImageAssets,
  inlineVideoAssets,
} from "@/modules/preview/video-assets";
import {
  hashDocumentKey,
  renderSegments,
  type SegmentRenderResult,
} from "@/modules/preview/render-segments";
import { renderVideoWithResolvedBackend } from "@/modules/preview/render-backend-resolution";
import { MAX_VIDEO_DURATION_SECONDS } from "@/modules/preview/video-render";
import {
  createRecord,
  summarizeValue,
} from "@/modules/tools/built-in/shared";
import { startActivityHeartbeat } from "@/modules/tools/built-in/activity";
import type { WorkspaceToolFactoryParams } from "@/modules/tools/built-in/types";

const MAX_HTML_CHARS = 2_000_000;

// The render engine lives in @/modules/preview/render-segments so the preview
// dialog's Export button runs the exact same pipeline (same segmentation,
// same resume cache, same errors). Re-exported for existing imports/tests.
export { renderSegments };
export type { SegmentRenderResult };

/**
 * Renders a self-contained HTML document (the `window.MOBILE_AGENT_VIDEO`
 * contract) into an MP4 and stores it in the workspace so the user gets the
 * finished file directly in the conversation.
 *
 * The actual recording happens in the app-level hidden WebView host; this tool
 * just hands the document over and waits for the encoded file.
 */
export function createRenderVideoTool({
  conversationId,
  onActivity,
  onProgress,
  onRecord,
  repository,
  configRepository,
}: WorkspaceToolFactoryParams) {
  const workspaceService = createWorkspaceFileService(repository);
  return tool({
    description:
      VIDEO_RUNTIME_GUIDANCE + "\n\n" +
      "Render a self-contained HTML document into an MP4 video and deliver the finished file to the user. The document must define window.MOBILE_AGENT_VIDEO = { duration, fps, width, height, canvasId?, render(t, canvas, ctx, audio, speech), shots? } and draw its animation on a single <canvas>; see the html-video skill for the full contract. Always pass `duration` with the length you promised the user (1–600 s): it must match the contract's `duration` field or the render fails fast. Timelines over 45 s render in 45 s segments and concatenate (resume keeps finished segments on failure). Scenes with two or more story beats should declare `shots` ({ id, start, end, render }) on the first render (not just once a revision is requested — a scene without shots always re-renders in full): segments are cut at shot edges and cached per shot, so revising one shot re-encodes only its segments and reuses the rest — any change to shared code, assets, clips, audio, or the top-level render invalidates all. The result reports the actual `duration` — quote that number to the user, never the requested one. Pass the complete HTML either inline as `html` or point at an existing HTML workspace file with `fileId`. Rendering takes at least roughly real time on this device (a 10 second video takes about 10 seconds, faster when a GPU render node is enabled), so do not call this repeatedly. Returns the saved MP4 as a workspace file for the user. After the tool returns, embed the video inline in your response exactly where you discuss it with ![displayName](workspace://fileId) using the returned fileId, so it renders as a playable in-chat video — do not paste a bare workspace:// link and do not rely on an end-of-message card. Optional sound: add an `audio` schedule to the contract — { master?, tracks: [...] } — where each track is either { file: 'workspace://<audio-file-id>', start?, offset?, duration?, loop?, volume?, fadeIn?, fadeOut? } using an MP3, WAV, M4A, AAC, OGG, or WebM file already in the workspace (served from the device over loopback HTTP — up to 200 MB, no inlining; a 15 MB data-URI fallback applies only on builds without the loopback server) or { synth: {...}, start?, duration?, volume?, fadeIn?, fadeOut? } with synth tones (freq or notes as MIDI numbers/note names like 'C4', wave, noteDur, attack, release), pads (chord notes), filtered noise sweeps (filter, filterFreq, filterEnd, q), or drum patterns (kind 'drums' with stepDur and steps of kick/snare/hat/openhat/clap). Schedule-level `fx` adds one shared reverb ({ decay }) and echo ({ time, feedback, mix }), with per-track `reverb`/`delay` sends on any track. Music tracks duck under voice with `duckUnder` ranges plus `duckAmount`/`duckAttack`/`duckRelease`. Keep per-track volumes modest so the mix stays near 1. Omit `audio` for a silent video. Scenes can also draw user images (`<img src='workspace://<image-file-id>'>`, JPEG/PNG/WebP/GIF, served from the device over loopback HTTP up to 100 MB — a 15 MB data-URI fallback applies only on builds without the loopback server — alpha composites in-scene) and play muted video clips (`<video muted playsinline src='workspace://<video-file-id>'>`, MP4/WebM/MOV, streamed over loopback HTTP up to 1 GB, driven by scene JS) — see the skill. When file or generated (synth) audio is present it is analyzed before recording and the 4th `render` argument `audio` exposes deterministic reactive features — audio.ready, audio.bpm, audio.beats, audio.level(t)/lowAt(t)/midAt(t)/highAt(t)/onsetAt(t), audio.beatPulse(t) — so visuals can sync to the actual soundtrack (see the skill). Use the analyzeAudio tool first if you want the tempo/onsets before authoring. For spoken audio, use the transcribeAudio tool to get word/phrase timings and drive captions or speech-synced visuals: put those segments on the contract as `speech` = { segments, offset?, language?, text? } and the recorder passes them to render as the 5th argument `speech` (also mirrored at window.MOBILE_AGENT_VIDEO_SPEECH) with ready, segments, activeText(t), activeSegment(t), activeIndex(t), progress(t) and nextStart(t). Segment times are video time; add `offset` when you shift the audio track's start so words stay glued to the sound. The result reports hasAudio and any audioWarnings.",
    // This is also exposed on the tool itself: a continuing conversation may
    // have loaded an old skill before the app was updated.
    inputSchema: z.object({
      html: z
        .string()
        .min(1)
        .max(MAX_HTML_CHARS)
        .optional()
        .describe(
          "The complete self-contained HTML document implementing the MOBILE_AGENT_VIDEO contract.",
        ),
      fileId: z
        .string()
        .min(1)
        .optional()
        .describe(
          "Alternatively, the id of an existing workspace .html file to render.",
        ),
      name: z
        .string()
        .min(1)
        .max(120)
        .optional()
        .describe("Output file name (a .mp4 extension is added if missing)."),
      duration: z
        .number()
        .min(1)
        .max(MAX_VIDEO_DURATION_SECONDS)
        .optional()
        .describe(
          "Expected video length in seconds. Must match the `duration` field in the HTML contract — the render fails fast on a mismatch instead of producing a wrong-length video. Over 45 s renders in 45 s segments, concatenated.",
        ),
    }),
    execute: async ({ html, fileId, name, duration }, { abortSignal }) => {
      const inputSummary = summarizeValue({
        hasHtml: Boolean(html),
        fileId: fileId ?? null,
        name: name ?? null,
        duration: duration ?? null,
      });

      // Clip transcoding and served-asset preparation can run for minutes with
      // no progress event; keep the run's inactivity timer from aborting the
      // turn before the render starts.
      let stopActivityHeartbeat: (() => void) | null = null;

      try {
        stopActivityHeartbeat = startActivityHeartbeat(onActivity);

        const rawHtml = await resolveHtml({
          fileId,
          html,
          repository,
          workspaceService,
        });

        if (!rawHtml.includes("MOBILE_AGENT_VIDEO")) {
          throw new Error(
            "The HTML is missing the window.MOBILE_AGENT_VIDEO contract, so there is nothing to record.",
          );
        }

        const contractDuration = readContractDuration(rawHtml);

        // Persist the source HTML alongside the render so later revision
        // requests can Read + edit this file instead of regenerating blind.
        // Only the fileId travels in chat context; the full source is loaded
        // on demand. Saved even when the duration check below fails, so the
        // retry has something to fix.
        const outputName = normalizeName(name);
        const sourceFile = await workspaceService.createTextFile({
          content: rawHtml,
          isIntermediate: true,
          mimeType: "text/html",
          name: sourceName(outputName),
        });

        if (
          duration != null &&
          contractDuration != null &&
          Math.abs(contractDuration - duration) > 0.5
        ) {
          throw new Error(
            `The HTML contract duration (${contractDuration} s) does not match the requested duration (${duration} s). Read workspace://${sourceFile.id}, fix the contract's duration field (and scale audio cue timings to it), then retry — rendering now would produce a wrong-length video.`,
          );
        }

        const { html: audioHtml, audioFiles } = await inlineAudioAssets(
          rawHtml,
          repository,
        );
        const { html: imageHtml, imageFiles } = await inlineImageAssets(
          audioHtml,
          repository,
        );
        const { html: documentHtml, videoFiles, warnings: clipWarnings } = await inlineVideoAssets(
          imageHtml,
          repository,
        );

        const { result, warning: backendWarning } =
          await renderVideoWithResolvedBackend(
            {
              abortSignal,
              conversationId,
              contractDuration,
              documentHtml,
              onProgress,
              // Content hash, NOT `sourceFile.id`: `updateDocumentFile` rewrites a
              // document in place and keeps its id stable, so a scene the agent
              // just edited would otherwise reuse the PREVIOUS version's cached
              // segments and mix old and new footage into the mux. Hashing the
              // inlined document keys resume on the actual content.
              sourceFileId: hashDocumentKey(documentHtml),
            },
            { configRepository },
          );

        const cacheFile = new File(result.uri);

        // Move (not bytes() round-trip): loading a 100+ MB MP4 into the JS
        // heap OOMs the app, while a same-volume move costs ~zero memory.
        const file = await workspaceService.createDocumentFileFromFile({
          source: cacheFile,
          mimeType: "video/mp4",
          name: normalizeName(name),
        });

        const output = {
          fileId: file.id,
          displayName: file.displayName,
          link: `workspace://${file.id}`,
          mimeType: "video/mp4",
          size: file.size,
          duration: result.duration ?? contractDuration,
          sourceFileId: sourceFile.id,
          sourceLink: `workspace://${sourceFile.id}`,
          audioFiles,
          imageFiles,
          videoFiles,
          warnings: [
            ...(backendWarning ? [backendWarning] : []),
            ...clipWarnings,
            ...result.warnings,
            ...(result.perfWarnings ?? []),
          ],
          hasAudio: result.hasAudio,
          audioWarnings: result.audioWarnings,
          timings: result.timings,
          phases: result.phases,
          encoder: result.encoder,
          visualWarnings: result.visualWarnings ?? [],
          // Shot-aware scenes report how much was actually re-encoded. A
          // revision that edits one shot should show fewer rendered segments
          // than the previous run and reuse the rest.
          ...(result.incremental ? { incremental: result.incremental } : {}),
        };

        onRecord?.(
          createRecord({
            toolName: "renderVideo",
            status: "completed",
            inputSummary,
            preview: {
              title: file.displayName,
              text: formatRenderPreview(output),
            },
            outputSummary: summarizeValue(output),
          }),
        );

        return output;
      } catch (error) {
        onRecord?.(
          createRecord({
            toolName: "renderVideo",
            status: "failed",
            inputSummary,
            error: error instanceof Error ? error.message : String(error),
          }),
        );
        throw error;
      } finally {
        stopActivityHeartbeat?.();
      }
    },
  });
}

export async function resolveHtml({
  fileId,
  html,
  repository,
  workspaceService,
}: {
  fileId: string | undefined;
  html: string | undefined;
  repository: WorkspaceRepository;
  workspaceService: ReturnType<typeof createWorkspaceFileService>;
}) {
  if (html && html.trim().length > 0) {
    return html;
  }

  if (!fileId) {
    throw new Error(
      "Provide the HTML document to render, either inline as `html` or as an existing `fileId`.",
    );
  }

  const file = await repository.getById(fileId);
  if (!file) {
    throw new Error(`No workspace file found with id ${fileId}.`);
  }

  return workspaceService.readTextFile(file);
}

function normalizeName(name: string | undefined) {
  const base = (name ?? `video-${Date.now()}`).trim() || `video-${Date.now()}`;
  return /\.mp4$/i.test(base) ? base : `${base}.mp4`;
}

function formatBytes(size: number | null | undefined) {
  if (typeof size !== "number" || !Number.isFinite(size) || size < 0) {
    return "unknown size";
  }

  if (size < 1024) {
    return `${size} B`;
  }

  const units = ["KB", "MB", "GB"];
  let value = size / 1024;
  let unitIndex = 0;

  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  return `${value.toFixed(value >= 100 ? 0 : 1)} ${units[unitIndex]}`;
}

function formatDuration(seconds: number | null) {
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) {
    return "unknown length";
  }

  if (seconds < 60) {
    return `${Number.isInteger(seconds) ? seconds : seconds.toFixed(1)}s`;
  }

  const whole = Math.round(seconds);
  const minutes = Math.floor(whole / 60);
  const rest = whole % 60;
  return `${minutes}m ${String(rest).padStart(2, "0")}s`;
}

/**
 * A compact, readable preview for the trace row. The raw result is a JSON blob
 * whose `size` is bytes and whose warning arrays are noisy; the detail should
 * lead with duration/size/audio and only surface the warnings that matter.
 */
export function formatRenderPreview(output: {
  size: number | null;
  duration: number | null;
  hasAudio: boolean;
  warnings: string[];
  encoder?: string;
  incremental?: {
    shots: number;
    renderedSegments: number;
    reusedSegments: number;
  };
}) {
  const lines = [
    `${formatDuration(output.duration)} · ${formatBytes(output.size)} · ${output.hasAudio ? "with audio" : "no audio"}`,
  ];

  if (output.incremental) {
    const { shots, renderedSegments, reusedSegments } = output.incremental;
    lines.push(
      `Shot reuse: ${renderedSegments} segment(s) re-rendered, ${reusedSegments} reused (${shots} shot${shots === 1 ? "" : "s"})`,
    );
  }

  if (output.encoder) {
    lines.push(`Encoder: ${output.encoder}`);
  }

  const shownWarnings = output.warnings.slice(0, 3);
  for (const warning of shownWarnings) {
    lines.push(`Warning: ${warning}`);
  }
  if (output.warnings.length > shownWarnings.length) {
    lines.push(`+${output.warnings.length - shownWarnings.length} more warning(s)`);
  }

  return lines.join("\n");
}

/** `clip.mp4` -> `clip.source.html`: the revisable render source. */
function sourceName(outputName: string) {
  return `${outputName.replace(/\.mp4$/i, "")}.source.html`;
}
