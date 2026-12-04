import type { CSSProperties } from "react";
import { Code } from "@mantine/core";
import { IconArrowLeft, IconArrowRight } from "@tabler/icons-react";
import { getKeyLines } from "./aenDetails";
import type { StepResult } from "./api";
import { CODE_PROPS, OutputLine } from "./CodeLines";
import { getArrowhead } from "./graphShapes";
import {
  FAILING_OUTPUT,
  FAILING_STEP,
  getSampleStep,
  SAMPLE_FILE,
  SAMPLE_RESULTS,
  type SampleStep,
} from "./homeSample";
import { ResultLabel } from "./ResultLabel";
import { KINDS } from "./stepKinds";
import { getResultInk, RESULT_STYLES } from "./stepResults";
import { CARD_BORDER, GRAPH, ICON, NAV_ICON, TIMELINE, WEIGHT } from "./theme";
import { GRIP_RADIUS, Playhead, ResultStrip } from "./WaveMarks";
import classes from "./HomeDrawings.module.css";

// The homepage's feature drawings (#44): small pictures of the run screen, in its own
// shapes and colours, over the same sample run as the hero (homeSample.ts), around its
// failing step. Each is decorative: its feature's words say what it shows (Home.tsx hides
// it from screen readers).

// A step's border on a card or node: its result's colour, thicker than the neutral one
// (CARD_BORDER), as on the run screen.
function resultBorder(result: StepResult): CSSProperties {
  return {
    borderColor: getResultInk(result),
    borderWidth: CARD_BORDER.result,
  };
}

// A card's header and result, as on an AEN card: the step's title and kind, then its result.
function StepHeading({ step }: { step: SampleStep }) {
  const Kind = KINDS[step.kind].icon;
  return (
    <>
      <div className={classes.cardHeader}>
        <span
          className={classes.cardTitle}
          style={{ fontWeight: WEIGHT.medium }}
        >
          Step {step.number}
        </span>
        <span className={classes.kind}>
          <Kind {...ICON} />
          {KINDS[step.kind].label}
        </span>
      </div>
      <ResultLabel result={RESULT_STYLES[step.result]} size="xs" />
    </>
  );
}

// A small AEN card: its heading and one line of what the step did. A side card is quieter:
// a neutral border and dimmed text, which still meets 4.5:1 on the surface (§1 contrast),
// instead of the run screen's fade, which would not.
function MiniCard({ number, side }: { number: number; side?: boolean }) {
  const step = getSampleStep(number);
  return (
    <div
      className={classes.card}
      data-side={side || undefined}
      style={side ? undefined : resultBorder(step.result)}
    >
      <StepHeading step={step} />
      <code className={classes.cardLine}>{step.line}</code>
    </div>
  );
}

// The timeline's strip under the card band, in px of its viewBox: each AEN's room, and the
// playhead's length above the strip, where it points at the centre AEN.
const MINI_STRIP = { perAen: 16, playhead: 12 } as const;
const MINI_STRIP_WIDTH = SAMPLE_RESULTS.length * MINI_STRIP.perAen;
const MINI_STRIP_TOP = GRIP_RADIUS + MINI_STRIP.playhead + TIMELINE.stripGap;
const MINI_STRIP_HEIGHT =
  MINI_STRIP_TOP + TIMELINE.stripHeight + TIMELINE.notch;

// Every step's result in the timeline's strip, with the playhead on the centre AEN: the
// strip that moves with the card band.
function StripDrawing() {
  const centreOf = (aen: number) => (aen + 0.5) * MINI_STRIP.perAen;
  return (
    <svg
      className={classes.strip}
      viewBox={`0 0 ${MINI_STRIP_WIDTH} ${MINI_STRIP_HEIGHT}`}
      focusable="false"
    >
      <ResultStrip
        results={SAMPLE_RESULTS}
        centreOf={centreOf}
        perAen={MINI_STRIP.perAen}
        width={MINI_STRIP_WIDTH}
        top={MINI_STRIP_TOP}
      />
      <Playhead
        x={centreOf(FAILING_STEP)}
        top={GRIP_RADIUS}
        length={MINI_STRIP.playhead}
      />
    </svg>
  );
}

// The run screen's card band: the centre AEN between the previous and next, with the
// arrows that move between them, over the timeline's strip. On a phone only the centre
// card shows, as on the run screen.
export function CardBandDrawing() {
  return (
    <div className={classes.timeline}>
      <div className={classes.band}>
        <MiniCard number={FAILING_STEP - 1} side />
        <IconArrowLeft {...NAV_ICON} className={classes.arrow} />
        <MiniCard number={FAILING_STEP} />
        <IconArrowRight {...NAV_ICON} className={classes.arrow} />
        <MiniCard number={FAILING_STEP + 1} side />
      </div>
      <StripDrawing />
    </div>
  );
}

// The provenance graph (#15) around the failing step: one lane per file under the Run
// lane, one column per AEN, a faint line for "comes next" and an arrow from the edit to
// the command that runs its file. The failing step is the centre AEN, with the coral ring.
// Each lane's name sits above the lane's first node, where no edge runs, instead of in a
// column on the left, so the drawing stays narrow and its text readable on a phone.
const MINI_GRAPH = {
  width: 344,
  height: 144,
  inset: 8, // room for the centre ring at the left
  column: 88, // from one AEN to the next
  node: { width: 64, height: 32 },
  lanes: [48, 120], // the Run lane's centre, then the file's
  laneNameRise: 32, // from a lane's centre up to its name
  curve: 24, // how far a "comes next" line that changes lanes runs straight out of a node
  // The centre ring: thinner than the graph's (GRAPH.centreRing), because the node is under
  // half its size, and a gap of the surface from the result border, because the coral and
  // red flush together read as one heavy band at this size.
  ring: { width: 2, gap: 2 },
} as const;

const LANE_NAMES = ["Run", SAMPLE_FILE] as const;

// The steps around the failing one, each in its lane: a message touches no file, so it is in
// the Run lane; every other step of the sample works on its file.
const CENTRE = 2; // the failing step's index in NODES
const NODES = [-2, -1, 0, 1].map((offset) => {
  const step = getSampleStep(FAILING_STEP + offset);
  return { step, lane: step.kind === "message" ? 0 : 1 };
});

// From the node's edge to the centre ring's path: half the result border, the gap, and half
// the ring, since both strokes are centred on their paths.
const RING_OFFSET =
  CARD_BORDER.result / 2 + MINI_GRAPH.ring.gap + MINI_GRAPH.ring.width / 2;

export function GraphDrawing() {
  const { node } = MINI_GRAPH;
  const left = (i: number) => MINI_GRAPH.inset + i * MINI_GRAPH.column;
  const right = (i: number) => left(i) + node.width;
  const middle = (i: number) => MINI_GRAPH.lanes[NODES[i].lane];
  const top = (i: number) => middle(i) - node.height / 2;
  return (
    <svg
      className={classes.graph}
      viewBox={`0 0 ${MINI_GRAPH.width} ${MINI_GRAPH.height}`}
      focusable="false"
      style={
        {
          "--mini-graph-ring": `${MINI_GRAPH.ring.width}px`,
          "--mini-graph-ring-offset": `${RING_OFFSET}px`,
        } as CSSProperties
      }
    >
      {LANE_NAMES.map((name, lane) => (
        <text
          key={name}
          className={classes.laneName}
          x={left(NODES.findIndex((n) => n.lane === lane))}
          y={MINI_GRAPH.lanes[lane] - MINI_GRAPH.laneNameRise}
        >
          {name}
        </text>
      ))}
      {/* "Comes next": the message to the edit, and the failing step to the next. */}
      <path
        className={classes.orderEdge}
        strokeWidth={GRAPH.edgeWidth}
        d={`M ${right(0)} ${middle(0)} C ${right(0) + MINI_GRAPH.curve} ${middle(0)}, ${left(1) - MINI_GRAPH.curve} ${middle(1)}, ${left(1)} ${middle(1)}`}
      />
      <line
        className={classes.orderEdge}
        strokeWidth={GRAPH.edgeWidth}
        x1={right(CENTRE)}
        x2={left(CENTRE + 1)}
        y1={middle(CENTRE)}
        y2={middle(CENTRE + 1)}
      />
      {/* The file link: the failing step runs the file the edit before it changed. The
          line stops where the arrowhead starts, as in the graph. */}
      <line
        className={classes.linkEdge}
        strokeWidth={GRAPH.edgeWidth}
        x1={right(CENTRE - 1)}
        x2={left(CENTRE) - GRAPH.arrow}
        y1={middle(CENTRE - 1)}
        y2={middle(CENTRE)}
      />
      <path
        className={classes.arrowHead}
        d={getArrowhead(left(CENTRE), middle(CENTRE), "right")}
      />
      {NODES.map(({ step }, i) => {
        const { number, result } = step;
        return (
          <g key={number}>
            {i === CENTRE && (
              <rect
                className={classes.centreRing}
                x={left(i) - RING_OFFSET}
                y={top(i) - RING_OFFSET}
                width={node.width + 2 * RING_OFFSET}
                height={node.height + 2 * RING_OFFSET}
              />
            )}
            <rect
              className={classes.node}
              x={left(i)}
              y={top(i)}
              width={node.width}
              height={node.height}
              style={{
                stroke: getResultInk(result),
                strokeWidth: CARD_BORDER.result,
              }}
            />
            <text
              className={classes.nodeLabel}
              x={left(i) + node.width / 2}
              y={middle(i)}
              fontWeight={WEIGHT.medium}
            >
              Step {number}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

// The failing step, its command and its output, as the Full content popup shows them: the
// run screen's own rules find the line that says why (getKeyLines), and the popup's own
// line marks it with the error wash, an icon and a bar, so it doesn't rely on colour alone
// (§1).
const FAILING_KEY_LINES = getKeyLines(
  FAILING_OUTPUT.text,
  FAILING_OUTPUT.exitCode,
);

export function FailingStepDrawing() {
  const step = getSampleStep(FAILING_STEP);
  return (
    <div className={classes.output} style={resultBorder(step.result)}>
      <StepHeading step={step} />
      <code className={classes.cardLine}>$ {step.line}</code>
      <Code {...CODE_PROPS}>
        {FAILING_KEY_LINES.lines.map((line, i) => (
          <OutputLine
            key={i}
            line={line}
            kind={FAILING_KEY_LINES.byLine.get(i)}
          />
        ))}
      </Code>
    </div>
  );
}
