import { Text } from "@mantine/core";
import { useElementSize } from "@mantine/hooks";
import {
  FAILING_STEP,
  getSampleStep,
  SAMPLE_RESULTS,
  SAMPLE_STEP_COUNT,
} from "./homeSample";
import { ResultLabel } from "./ResultLabel";
import { KINDS } from "./stepKinds";
import { RESULT_STYLES } from "./stepResults";
import { TIMELINE } from "./theme";
import { getTimelineRows } from "./wave";
import { GRIP_RADIUS, Playhead, ResultStrip, WaveBars } from "./WaveMarks";
import classes from "./HeroWave.module.css";

// The picture's rows, in px: the callouts above, the drawing, the callouts below. The
// drawing's rows are the timeline's, under the playhead's grip.
const CALLOUT_ROW = 72;
const WAVE_TOP = GRIP_RADIUS;
const {
  axisY: AXIS_Y,
  stripTop: STRIP_TOP,
  height: DRAWING_HEIGHT,
} = getTimelineRows(WAVE_TOP);
const HEIGHT = CALLOUT_ROW + DRAWING_HEIGHT + CALLOUT_ROW;
// Below this width the two callouts under the strip would overlap, so the one marked wide
// is left out.
const WIDE_CALLOUTS_WIDTH = 520;

interface Callout {
  step: number; // the step of the sample run it points at
  side: "above" | "below";
  wide?: boolean; // shown only from WIDE_CALLOUTS_WIDTH
}

// Each callout names a step as the run screen does: its number, its kind and its result.
const CALLOUTS: Callout[] = [
  { step: 4, side: "below" },
  { step: FAILING_STEP, side: "above" },
  { step: 22, side: "below", wide: true },
];

// The homepage's one picture: the run screen's timeline (#13) over the sample run, with the
// playhead on its failing step and callouts that name steps as the run screen does. The
// picture is decorative (aria-hidden): the page's text says what the tool does, and the
// caption, which screen readers do hear, says it is a sample. It doesn't move (§1 motion).
// It fills its column's width, measured like the timeline, so it fits a phone; its height
// is fixed before that, so nothing below moves when it appears (§4 CLS).
export function HeroWave() {
  const { ref, width } = useElementSize<HTMLDivElement>();
  const perAen = width / SAMPLE_RESULTS.length;
  const centreOf = (aen: number) => (aen + 0.5) * perAen;
  const playhead = centreOf(FAILING_STEP);
  const callouts = CALLOUTS.filter(
    (callout) => !callout.wide || width >= WIDE_CALLOUTS_WIDTH,
  );

  return (
    <figure className={classes.figure}>
      <div
        ref={ref}
        className={classes.picture}
        style={{ height: HEIGHT }}
        aria-hidden
      >
        {width > 0 && (
          <>
            <svg
              className={classes.drawing}
              width={width}
              height={DRAWING_HEIGHT}
              style={{ top: CALLOUT_ROW }}
              focusable="false"
            >
              <WaveBars
                count={Math.floor(width / TIMELINE.barPitch)}
                playhead={playhead}
                axisY={AXIS_Y}
              />
              <ResultStrip
                results={SAMPLE_RESULTS}
                centreOf={centreOf}
                perAen={perAen}
                width={width}
                top={STRIP_TOP}
              />
              <Playhead x={playhead} top={WAVE_TOP} />
            </svg>
            {callouts.map((callout) => (
              <CalloutBox
                key={callout.step}
                callout={callout}
                x={centreOf(callout.step)}
                width={width}
              />
            ))}
          </>
        )}
      </div>
      <Text component="figcaption" size="xs" c="dimmed" ta="center">
        A sample run of {SAMPLE_STEP_COUNT} steps
      </Text>
    </figure>
  );
}

// A callout: a small box joined to its step by a leader line that fills the rest of its
// row, so the line ends on the drawing: on the playhead's grip above, just under the strip
// below. The box opens away from the nearer edge, so it stays inside the picture.
function CalloutBox({
  callout,
  x,
  width,
}: {
  callout: Callout;
  x: number;
  width: number;
}) {
  const step = getSampleStep(callout.step);
  const of = step.number === FAILING_STEP ? ` of ${SAMPLE_STEP_COUNT}` : "";
  return (
    <div
      className={classes.callout}
      data-side={callout.side}
      data-opens-left={x > width / 2 || undefined}
      style={{
        left: x,
        height: CALLOUT_ROW,
        ...(callout.side === "above" ? { top: 0 } : { bottom: 0 }),
        ["--callout-dot" as string]: `${TIMELINE.notch}px`,
      }}
    >
      <div className={classes.box}>
        <span>
          Step {step.number}
          {of} · {KINDS[step.kind].label}
        </span>
        <ResultLabel result={RESULT_STYLES[step.result]} size="xs" />
      </div>
      <div className={classes.leader} />
    </div>
  );
}
