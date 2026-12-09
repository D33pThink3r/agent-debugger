// How many lines a text wraps to in a given width, for the cluster graph's layout, which needs
// heights before anything is drawn (#62). In the browser the words are measured in the page's
// own font with a canvas, and wrapped the way the browser wraps them: whole words, a line
// breaking before the word that doesn't fit. Without a canvas (the tests) it falls back to an
// over-estimate of each character's width, so a text is never given too few lines.

let context: CanvasRenderingContext2D | null | undefined;

// The canvas's 2D context, made once, or null where there is none (jsdom has no canvas).
function getContext(): CanvasRenderingContext2D | null {
  if (context === undefined) {
    try {
      context =
        typeof document === "undefined"
          ? null
          : document.createElement("canvas").getContext("2d");
    } catch {
      context = null;
    }
  }
  return context;
}

// The lines `text` takes at `fontPx` px in `width` px. `fallbackCharPx` is the width per
// character used when nothing can be measured.
export function countLines(
  text: string,
  fontPx: number,
  width: number,
  fallbackCharPx: number,
): number {
  const ctx = getContext();
  if (ctx === null || typeof document === "undefined") {
    return Math.max(1, Math.ceil((text.length * fallbackCharPx) / width));
  }
  ctx.font = `${fontPx}px ${getComputedStyle(document.body).fontFamily}`;
  const space = ctx.measureText(" ").width;
  let lines = 1;
  let used = 0;
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const size = ctx.measureText(word).width;
    if (used === 0) {
      used = size;
    } else if (used + space + size <= width) {
      used += space + size;
    } else {
      lines++;
      used = size;
    }
    // A word wider than the line breaks across lines of its own (overflow-wrap: anywhere).
    if (used > width) {
      lines += Math.ceil(used / width) - 1;
      used %= width;
    }
  }
  return lines;
}
