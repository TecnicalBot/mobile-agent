/** Total scheduled tracks, including sequential narration parts. */
export const MAX_VIDEO_AUDIO_TRACKS = 8;

export const VIDEO_AUDIO_TRACK_LIMIT_MESSAGE =
  `The audio schedule exceeds the ${MAX_VIDEO_AUDIO_TRACKS}-track limit. ` +
  "Sequential narration parts count as separate tracks too. " +
  "Use fewer tracks or combine narration parts before exporting; no tracks were silently dropped.";
