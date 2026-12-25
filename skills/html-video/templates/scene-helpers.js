// Copy needed functions inline; relative script URLs are not auto-resolved.

// Authoring-time serialization for JSON embedded inside an HTML script element.
function scriptJson(value) {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

// Map one source transcript onto one scheduled audio window, clipping its edges.
// Combine/sort the results separately for multiple parts or reordered excerpts.
function toVideoSegments(segments, trackStart, sourceOffset, trackDuration) {
  var trackEnd = trackStart + trackDuration;
  return segments.map(function (segment) {
    return {
      start: Math.max(trackStart, segment.start - sourceOffset + trackStart),
      end: Math.min(trackEnd, segment.end - sourceOffset + trackStart),
      text: segment.text
    };
  }).filter(function (segment) {
    return segment.end > segment.start;
  }).sort(function (a, b) {
    return a.start - b.start || a.end - b.end;
  });
}

// Layer/export colors are Alight #AARRGGBB; canvas CSS expects #RRGGBBAA.
function layerColorToCanvas(color) {
  if (/^#[0-9a-f]{8}$/i.test(color)) {
    return "#" + color.slice(3) + color.slice(1, 3);
  }
  if (/^#[0-9a-f]{6}$/i.test(color)) return color;
  throw new Error("Expected a six-digit RGB or eight-digit Alight color");
}
