import { TIMELINE } from "./theme";

// The timeline's shapes (#13), in their own module so the 404 page (#37) and the homepage
// (#44) draw their pictures of it with the same shapes.

// The Gaussian over a distance in px from the playhead: 1 there, near 0 far away.
function gaussian(distance: number): number {
  return Math.exp(-(distance ** 2) / (2 * TIMELINE.sigma ** 2));
}

// The notch under an error's segment in the strip, as SVG polygon points: a small triangle
// below the strip at x, so an error reads apart without its colour (§1).
export function notchPoints(x: number, stripBottom: number): string {
  const tip = stripBottom + TIMELINE.notch;
  return `${x - TIMELINE.notch},${stripBottom} ${x + TIMELINE.notch},${stripBottom} ${x},${tip}`;
}

// A drawing of the timeline's rows, in px, for a wave whose top is at waveTop: the axis the
// bars mirror around, the top of the result strip under the wave, and the drawing's height,
// which takes in the notches under the strip.
export function getTimelineRows(waveTop: number) {
  const stripTop = waveTop + TIMELINE.waveHeight + TIMELINE.stripGap;
  return {
    axisY: waveTop + TIMELINE.waveHeight / 2,
    stripTop,
    height: stripTop + TIMELINE.stripHeight + TIMELINE.notch,
  };
}

// A wave bar's height in px at a distance in px from the playhead: the full wave height
// there, barMin far away.
export function waveBarHeight(distance: number): number {
  return (
    TIMELINE.barMin +
    gaussian(distance) * (TIMELINE.waveHeight - TIMELINE.barMin)
  );
}
