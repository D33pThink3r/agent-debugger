import { TIMELINE } from "./theme";

// The timeline's shapes, shared with the drawings of it on the 404 page and the homepage.

function gaussian(distance: number): number {
  return Math.exp(-(distance ** 2) / (2 * TIMELINE.sigma ** 2));
}

// The notch under an error's segment, as SVG polygon points, so an error reads apart
// without its colour.
export function notchPoints(x: number, stripBottom: number): string {
  const tip = stripBottom + TIMELINE.notch;
  return `${x - TIMELINE.notch},${stripBottom} ${x + TIMELINE.notch},${stripBottom} ${x},${tip}`;
}

// The height includes the notches under the strip.
export function getTimelineRows(waveTop: number) {
  const stripTop = waveTop + TIMELINE.waveHeight + TIMELINE.stripGap;
  return {
    axisY: waveTop + TIMELINE.waveHeight / 2,
    stripTop,
    height: stripTop + TIMELINE.stripHeight + TIMELINE.notch,
  };
}

export function waveBarHeight(distance: number): number {
  return (
    TIMELINE.barMin +
    gaussian(distance) * (TIMELINE.waveHeight - TIMELINE.barMin)
  );
}
