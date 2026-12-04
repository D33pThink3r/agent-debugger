import type { StepResult } from "./api";
import { getResultInk } from "./stepResults";
import { HAIRLINE_INK, TIMELINE } from "./theme";
import { notchPoints, waveBarHeight } from "./wave";
import classes from "./WaveMarks.module.css";

// The timeline's marks (#13). The wave and the playhead are still drawings, for the pages
// that show the timeline as a picture: the 404 page's broken trail (#37) and the homepage's
// sample run (#44); the run screen's own Timeline draws its live wave itself. The result
// strip is shared by all three. These are SVG marks for the caller's <svg>.

// The grip's radius: it reaches this far above the top of the wave.
export const GRIP_RADIUS = TIMELINE.grip / 2;

interface WaveBarsProps {
  count: number; // how many bars, TIMELINE.barPitch apart from x = 0
  playhead: number; // its x: the bars peak there, ink before it and faint after it
  axisY: number; // the axis the bars are mirrored around
  // Bars left out, from start up to but not including end, and the axis broken there.
  gap?: { start: number; end: number };
}

// Bars mirrored around a hairline axis, their heights a Gaussian over the distance from the
// playhead, as on the timeline.
export function WaveBars({ count, playhead, axisY, gap }: WaveBarsProps) {
  const width = count * TIMELINE.barPitch;
  const axisParts = gap
    ? [
        [0, gap.start * TIMELINE.barPitch],
        [gap.end * TIMELINE.barPitch, width],
      ]
    : [[0, width]];
  const inGap = (i: number) => gap && i >= gap.start && i < gap.end;
  return (
    <>
      {axisParts.map(([x1, x2]) => (
        <line
          key={x1}
          className={classes.axis}
          x1={x1}
          x2={x2}
          y1={axisY}
          y2={axisY}
        />
      ))}
      {Array.from({ length: count }, (_, i) => {
        if (inGap(i)) return null;
        const x = i * TIMELINE.barPitch;
        const height = waveBarHeight(x - playhead);
        return (
          <rect
            key={i}
            className={classes.bar}
            data-played={x <= playhead || undefined}
            x={x}
            y={axisY - height / 2}
            width={TIMELINE.barWidth}
            height={height}
            rx={TIMELINE.barWidth / 2}
          />
        );
      })}
    </>
  );
}

interface ResultStripProps {
  results: (StepResult | null)[]; // one per AEN: null for the task
  centreOf: (index: number) => number; // an AEN's x
  perAen: number; // the room each AEN gets
  width: number; // the segments are cut at 0 and here
  top: number;
}

// The result strip under the wave: one segment per AEN in its result's colour, the task's in
// the hairline, with a gap between, and a notch under each error, so an error reads apart
// without its colour (§1).
export function ResultStrip({
  results,
  centreOf,
  perAen,
  width,
  top,
}: ResultStripProps) {
  const bottom = top + TIMELINE.stripHeight;
  return (
    <>
      {results.map((result, index) => {
        const centre = centreOf(index);
        const start = Math.max(0, centre - perAen / 2);
        const end = Math.min(width, centre + perAen / 2);
        const ink = result ? getResultInk(result) : HAIRLINE_INK;
        return (
          <g key={index}>
            <rect
              x={start + TIMELINE.segmentGap / 2}
              y={top}
              width={Math.max(0, end - start - TIMELINE.segmentGap)}
              height={TIMELINE.stripHeight}
              fill={ink}
            />
            {result === "error" && (
              <polygon points={notchPoints(centre, bottom)} fill={ink} />
            )}
          </g>
        );
      })}
    </>
  );
}

// The playhead: a coral line with a round grip on top, as on the timeline. It runs through
// the wave unless it is given another length.
export function Playhead({
  x,
  top,
  length = TIMELINE.waveHeight,
}: {
  x: number;
  top: number;
  length?: number;
}) {
  return (
    <>
      <line
        className={classes.playhead}
        x1={x}
        x2={x}
        y1={top}
        y2={top + length}
        strokeWidth={TIMELINE.playheadWidth}
      />
      <circle className={classes.grip} cx={x} cy={top} r={GRIP_RADIUS} />
    </>
  );
}
