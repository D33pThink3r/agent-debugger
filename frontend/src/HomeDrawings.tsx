import type { CSSProperties } from "react";
import { Code } from "@mantine/core";
import {
  IconArrowLeft,
  IconArrowRight,
  IconArrowsSplit2,
  IconEqual,
  IconEqualNot,
  type TablerIcon,
} from "@tabler/icons-react";
import { getKeyLines } from "./aenDetails";
import type { PairMatch, StepResult } from "./api";
import { PHASE_KIND_LABELS } from "./clusters";
import { describeOnlyIn, getRunName } from "./comparison";
import { CODE_PROPS, OutputLine } from "./CodeLines";
import { getArrowhead } from "./graphShapes";
import {
  COMPARED_PHASE_ROWS,
  FAILING_OUTPUT,
  FAILING_STEP,
  getSampleStep,
  HINT_SAMPLE,
  SAMPLE_RESULTS,
  type SamplePhase,
  type SampleStep,
} from "./homeSample";
import { PHASE_ICONS } from "./phaseKinds";
import { ResultLabel } from "./ResultLabel";
import { RunResultLabel } from "./RunTableParts";
import { KINDS } from "./stepKinds";
import { DIVERGE_HERE, WHERE_TO_LOOK } from "./text";
import { getResultInk, RESULT_STYLES } from "./stepResults";
import { CARD_BORDER, GRAPH, ICON, NAV_ICON, TIMELINE, WEIGHT } from "./theme";
import { GRIP_RADIUS, Playhead, ResultStrip } from "./WaveMarks";
import { LookIcon } from "./WhereToLook";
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

// A picture of the cluster graph (#59) on the Home page: the task, then four cluster boxes
// left to right (Explore, Change, Verify, Wrap up), a forward arrow between neighbours, a
// return arc under the row back to Explore, and a dashed loop arc above it. The sizes are
// in the viewBox's px, which the SVG scales to its column.
const CLUSTER_DRAWING = {
  width: 344,
  height: 144,
  middle: 72, // the row's centre line
  task: { left: 6, width: 36, height: 32 },
  box: { left: 66, width: 56, height: 56, step: 72 }, // step: from one box's left to the next's
  arc: 28, // how far a return or loop arc dips below or rises above the boxes' edges
} as const;

const PHASE_WORDS = ["Explore", "Change", "Verify", "Wrap up"] as const;

// The box's left, its centre and its top and bottom edges, in the viewBox's px.
const boxLeft = (i: number) =>
  CLUSTER_DRAWING.box.left + i * CLUSTER_DRAWING.box.step;
const boxCentre = (i: number) => boxLeft(i) + CLUSTER_DRAWING.box.width / 2;
const boxTop = CLUSTER_DRAWING.middle - CLUSTER_DRAWING.box.height / 2;
const boxBottom = CLUSTER_DRAWING.middle + CLUSTER_DRAWING.box.height / 2;

export function GraphDrawing() {
  const { width, height, middle, task, box, arc } = CLUSTER_DRAWING;
  // A forward arrow along the row, from one box's right side to the next's left, its head
  // stopping at the next's edge.
  const forward = (fromX: number, toX: number) => (
    <>
      <line
        className={classes.arrowEdge}
        strokeWidth={GRAPH.edgeWidth}
        x1={fromX}
        x2={toX - GRAPH.arrow}
        y1={middle}
        y2={middle}
      />
      <path
        className={classes.arrowHead}
        d={getArrowhead(toX, middle, "right")}
      />
    </>
  );
  // The return: a solid arc under the row, from Verify back to Explore. Its head points up
  // at Explore's bottom edge, so the head is the "down" head turned round.
  const returnFrom = boxCentre(2);
  const returnTo = boxCentre(0);
  // The loop: a dashed arc above the row, from Verify back to Change, its head pointing down
  // at Change's top edge.
  const loopFrom = boxCentre(2);
  const loopTo = boxCentre(1);
  return (
    <svg
      className={classes.graph}
      viewBox={`0 0 ${width} ${height}`}
      focusable="false"
    >
      <rect
        className={classes.taskBox}
        x={task.left}
        y={middle - task.height / 2}
        width={task.width}
        height={task.height}
      />
      <text
        className={classes.boxLabel}
        x={task.left + task.width / 2}
        y={middle}
      >
        Task
      </text>
      {forward(task.left + task.width, boxLeft(0))}
      {PHASE_WORDS.map((word, i) => (
        <g key={word}>
          <rect
            className={classes.clusterBox}
            x={boxLeft(i)}
            y={boxTop}
            width={box.width}
            height={box.height}
          />
          <text className={classes.boxLabel} x={boxCentre(i)} y={middle}>
            {word}
          </text>
        </g>
      ))}
      {PHASE_WORDS.slice(1).map((_, i) => (
        <g key={i}>{forward(boxLeft(i) + box.width, boxLeft(i + 1))}</g>
      ))}
      <path
        className={classes.arrowEdge}
        data-style="return"
        strokeWidth={GRAPH.edgeWidth}
        d={`M ${returnFrom} ${boxBottom} C ${returnFrom} ${boxBottom + arc}, ${returnTo} ${boxBottom + arc}, ${returnTo} ${boxBottom + GRAPH.arrow}`}
      />
      <path
        className={classes.arrowHead}
        data-style="return"
        transform={`rotate(180 ${returnTo} ${boxBottom})`}
        d={getArrowhead(returnTo, boxBottom, "down")}
      />
      <path
        className={classes.arrowEdge}
        data-style="loop"
        strokeWidth={GRAPH.edgeWidth}
        d={`M ${loopFrom} ${boxTop} C ${loopFrom} ${boxTop - arc}, ${loopTo} ${boxTop - arc}, ${loopTo} ${boxTop - GRAPH.arrow}`}
      />
      <path
        className={classes.arrowHead}
        data-style="loop"
        d={getArrowhead(loopTo, boxTop, "down")}
      />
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

// A step with long output and the AI's answer under it (#65): the card's "AI · Where to look"
// box, in its hairline region with the target icon, as on the run screen.
export function WhereToLookDrawing() {
  const step = getSampleStep(HINT_SAMPLE.step);
  return (
    <div className={classes.output} style={resultBorder(step.result)}>
      <StepHeading step={step} />
      <code className={classes.cardLine}>$ {step.line}</code>
      <div className={classes.hint}>
        <span className={classes.hintLabel}>
          <LookIcon {...ICON} />
          {WHERE_TO_LOOK.label}
        </span>
        <span>
          {HINT_SAMPLE.why} {HINT_SAMPLE.look}
        </span>
      </div>
    </div>
  );
}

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

// A phase card in the comparison drawing: its kind (icon and word) and its steps, as the
// comparison's phase cards show them, then its file in place of the card's summary, since the
// file is what lets two phases share a row.
function MiniPhase({ phase }: { phase: SamplePhase }) {
  const Kind = PHASE_ICONS[phase.kind];
  return (
    <div className={classes.phase}>
      <span className={classes.phaseKind} style={{ fontWeight: WEIGHT.medium }}>
        <Kind {...ICON} />
        {PHASE_KIND_LABELS[phase.kind]}
      </span>
      <span className={classes.phaseSteps}>
        Steps {phase.first}–{phase.last}
      </span>
      <code className={classes.cardLine}>{phase.file}</code>
    </div>
  );
}

// The middle column's mark, as in the comparison: an icon and a word, never colour alone.
const MINI_MARKS: Record<PairMatch, { icon: TablerIcon; word: string }> = {
  same: { icon: IconEqual, word: "Same" },
  different: { icon: IconEqualNot, word: "Differs" },
  only_a: { icon: IconArrowLeft, word: describeOnlyIn(0) },
  only_b: { icon: IconArrowRight, word: describeOnlyIn(1) },
};

// A picture of the comparison (#63): the sample run as Run A beside a failed run of its task
// as Run B, a row per pair of phases, and the first divergence in the coral ring and wash with
// its words, as on the comparison page.
export function ComparisonDrawing() {
  return (
    <div className={classes.comparison}>
      <div className={classes.compareRow}>
        <span className={classes.runName}>
          {getRunName(0)}
          <RunResultLabel solved quiet />
        </span>
        <span />
        <span className={classes.runName}>
          {getRunName(1)}
          <RunResultLabel solved={false} quiet />
        </span>
      </div>
      {COMPARED_PHASE_ROWS.map((row, i) => {
        const { icon: Mark, word } = MINI_MARKS[row.match];
        const diverges = row.match !== "same";
        return (
          <div
            key={i}
            className={classes.compareRowFrame}
            data-divergence={diverges || undefined}
          >
            {diverges && (
              <span
                className={classes.divergeHere}
                style={{ fontWeight: WEIGHT.strong }}
              >
                <IconArrowsSplit2 {...ICON} />
                {DIVERGE_HERE}
              </span>
            )}
            <div className={classes.compareRow}>
              <MiniPhase phase={row.a} />
              <span
                className={classes.compareMark}
                data-same={!diverges || undefined}
                style={{ fontWeight: WEIGHT.medium }}
              >
                <Mark {...NAV_ICON} />
                {word}
              </span>
              <MiniPhase phase={row.b} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
