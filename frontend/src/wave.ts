import { TIMELINE } from "./theme";

// The timeline's wave (#13), in its own module so the 404 page (#37) draws its broken wave
// with the same shape.

// The Gaussian over a distance in px from the playhead: 1 there, near 0 far away.
function gaussian(distance: number): number {
  return Math.exp(-(distance ** 2) / (2 * TIMELINE.sigma ** 2));
}

// A wave bar's height in px at a distance in px from the playhead: the full wave height
// there, barMin far away.
export function waveBarHeight(distance: number): number {
  return (
    TIMELINE.barMin +
    gaussian(distance) * (TIMELINE.waveHeight - TIMELINE.barMin)
  );
}
