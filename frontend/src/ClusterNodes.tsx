// The nodes and edges of the cluster graph (#59): a cluster box (closed, one button; open, a
// header button over its phase boxes), a phase box, an arrow between two boxes and the line
// between two neighbouring steps. The steps themselves are AenNodeView (GraphNodes.tsx).
import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { Group, Text, Tooltip, VisuallyHidden } from "@mantine/core";
import {
  IconArrowBackUp,
  IconBug,
  IconChecklist,
  IconChevronDown,
  IconChevronRight,
  IconDots,
  IconFlag3,
  IconPencil,
  IconQuestionMark,
  IconRepeat,
  IconSearch,
  type TablerIcon,
} from "@tabler/icons-react";
import {
  EdgeLabelRenderer,
  Handle,
  Position,
  type EdgeProps,
  type NodeProps,
} from "@xyflow/react";
import { AiConcernBadge } from "./AiConcern";
import type { PhaseKind } from "./api";
import type {
  ClusterArrowEdge,
  ClusterBoxNode,
  PhaseBoxNode,
  StepLineEdge,
} from "./clusterFlow";
import { describeConcernPhases } from "./clusters";
import {
  concernHeight,
  getArrowShape,
  openHeaderHeight,
} from "./clusterLayout";
import {
  moveCentreByKey,
  undoFocusScroll,
  useGraph,
  useSpotlightIs,
} from "./GraphNodes";
import { getRoundedPath } from "./graphShapes";
import { AI_CONCERN, plural } from "./text";
import {
  CARD_ICON,
  CLUSTER_GRAPH,
  GRAPH,
  ICON,
  MUTED_COLOR,
  TABULAR,
  TOOLTIP_DELAY,
  WEIGHT,
} from "./theme";
import runClasses from "./RunGraph.module.css";
import classes from "./ClusterNodes.module.css";

// The icon of each phase kind. Each has its label beside it in the box (§2 icons).
const PHASE_ICONS: Record<PhaseKind, TablerIcon> = {
  explore: IconSearch,
  reproduce: IconBug,
  change: IconPencil,
  verify: IconChecklist,
  wrap_up: IconFlag3,
  other: IconDots,
  unclear: IconQuestionMark,
};

// The line height of the box's and the phase's text, so the four rows fit the box's height.
const LINE = "1.3";

// How far a step line runs out of its step before it turns, in px.
const STEP_LINE_RUN = 6;

// A file's name without its folders, for the list on a box.
function getBaseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

// A closed cluster box is one button; an open one keeps its header as the button and shows its
// phase boxes under it. Its centre is the one tab stop, as a step's is (§1 keyboard).
export function ClusterBoxView({
  data,
  width,
  height,
}: NodeProps<ClusterBoxNode>) {
  const graph = useGraph();
  const ref = useRef<HTMLButtonElement>(null);
  const concernId = useId();
  const { cluster, open, label, chipDimmed } = data;
  const isCentre = useSpotlightIs(
    graph.spotlight,
    (spotlight) => graph.clusterOf[spotlight.centre] === cluster.id,
  );
  // The pointer is over one of this cluster's steps, here or on the timeline, and the centre
  // isn't in this box (as a node's hover is not the centre).
  const isHovered = useSpotlightIs(
    graph.spotlight,
    (spotlight) =>
      spotlight.hovered !== null &&
      graph.clusterOf[spotlight.hovered] === cluster.id &&
      graph.clusterOf[spotlight.centre] !== cluster.id,
  );

  // A closed box that is the centre takes the focus when a key moved the centre to it, and
  // holds the centre's button, so closing Full content returns the focus here. An open box's
  // centre is its step, which does the same.
  useEffect(() => {
    if (open || !isCentre) return;
    graph.centreNodeRef.current = ref.current;
    if (!graph.focusNext.current) return;
    graph.focusNext.current = false;
    // The graph pans to the box itself; a browser scroll would shift the canvas.
    ref.current?.focus({ preventScroll: true });
  }, [isCentre, open, graph]);

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    // Enter and Space click the button, which opens the box. The centre step inside takes the
    // focus once it mounts.
    if (!open && (event.key === "Enter" || event.key === " ")) {
      graph.focusNext.current = true;
    }
    moveCentreByKey(event, graph, graph.spotlight.get().centre);
  }

  // A click anywhere on the box's coral area toggles it, open or closed (#59), so the box is one
  // big target (Fitts). The outer box is not focusable and has no role on purpose: the header
  // button (aria-expanded) stays the keyboard way to open and close it (§1 keyboard). A click on
  // the button is left to the button's own onClick, so it toggles once.
  function onBoxClick(event: MouseEvent<HTMLDivElement>) {
    if (ref.current?.contains(event.target as Node)) return;
    // Closing the box unmounts its centre step, which would drop the focus to the body. The box
    // takes the focus instead, once its centre is on the box (as Escape on a step does).
    if (open && graph.clusterOf[graph.spotlight.get().centre] === cluster.id) {
      graph.focusNext.current = true;
    }
    graph.onToggle(cluster.id);
  }

  const KindIcon = PHASE_ICONS[cluster.kind];
  const ChevronIcon = open ? IconChevronDown : IconChevronRight;
  const hasConcern = cluster.concerns.length > 0;
  // The notes under the summary: only the parts the cluster has.
  const notes: string[] = [];
  if (cluster.returns > 0) notes.push(plural(cluster.returns, "return"));
  if (cluster.loops > 0) notes.push(plural(cluster.loops, "loop"));

  const button = (
    <button
      ref={ref}
      type="button"
      className={`${classes.boxButton} nodrag`}
      aria-expanded={open}
      aria-label={label}
      aria-current={!open && isCentre ? "step" : undefined}
      aria-describedby={hasConcern ? concernId : undefined}
      tabIndex={!open && isCentre ? 0 : -1}
      onClick={() => graph.onToggle(cluster.id)}
      onKeyDown={onKeyDown}
      onFocus={(event) => {
        undoFocusScroll(event);
        // A press on another box focuses it first; revealing the old centre then would pan
        // away from the pointer. Only Tab landing on the closed centre box needs it.
        if (!open && isCentre) graph.revealCentre();
      }}
      onMouseEnter={() => graph.onHover(cluster.steps[0] ?? null)}
      onMouseLeave={() => graph.onHover(null)}
      // The header is as tall as its content at the open box's width, as the layout made it.
      style={
        open ? { height: openHeaderHeight(cluster, width ?? 0) } : undefined
      }
    >
      {/* Every word and icon here is hidden from screen readers: the button's name says the
          box (§1 semantics). Each row has its icon and words, so colour is never the only cue. */}
      <span className={classes.boxContent} aria-hidden>
        <Group component="span" gap="xxs" wrap="nowrap" justify="space-between">
          <Group component="span" gap="xxs" wrap="nowrap" miw={0}>
            <ChevronIcon {...ICON} color={MUTED_COLOR} aria-hidden />
            <KindIcon {...CARD_ICON} color={MUTED_COLOR} aria-hidden />
            {/* The app's strongest weight (Demir, #59): a box title is the graph's top
                level, above the steps' 500 titles (§2 hierarchy). */}
            <Text span size="md" fw={WEIGHT.strong} lh={LINE} truncate>
              {cluster.kindLabel}
            </Text>
          </Group>
          <Text span size="sm" c="dimmed" lh={LINE} style={TABULAR}>
            {plural(cluster.steps.length, "step")}
          </Text>
        </Group>
        {cluster.files.length > 0 ? (
          <Text
            size="sm"
            ff="monospace"
            c="dimmed"
            lh={LINE}
            truncate
            title={cluster.files.join(", ")}
          >
            {cluster.files.map(getBaseName).join(", ")}
          </Text>
        ) : (
          <Text size="sm" c="dimmed" lh={LINE}>
            No files
          </Text>
        )}
        <Text size="sm" lh={LINE} lineClamp={2}>
          {cluster.summary}
        </Text>
        <Group component="span" gap="xs" wrap="nowrap">
          {/* Each item of this row stays on one line. Only the hint shortens when the box is
              narrow, and its full text is in its title. */}
          {notes.length > 0 && (
            <Text
              span
              size="xs"
              c="dimmed"
              lh={LINE}
              className={classes.keepWhole}
            >
              {notes.join(" · ")}
            </Text>
          )}
          {hasConcern && (
            <span className={classes.keepWhole}>
              <AiConcernBadge />
            </span>
          )}
          {/* Which phases to check, beside the badge (§1: the words say it, not only the
              badge). "Stage" is not used for phases (GLOSSARY.md). */}
          {hasConcern && (
            <Text
              span
              size="xs"
              c="dimmed"
              lh={LINE}
              truncate
              title={describeConcernPhases(cluster.concernPhases)}
              style={{ minWidth: 0 }}
            >
              {describeConcernPhases(cluster.concernPhases)}
            </Text>
          )}
        </Group>
        {/* The first concern's sentence, on a line of its own (§1: the words are on the box,
            not only in the hover). The count of the others sits after it and is never cut
            off, so the sentence is the part that truncates. An open box leaves it out: each
            of its phases shows its own sentence in full. */}
        {hasConcern && !open && (
          <Group component="span" gap={4} wrap="nowrap">
            <Text
              size="xs"
              className={classes.concernInk}
              lh={LINE}
              truncate
              style={{ minWidth: 0, flex: "0 1 auto" }}
            >
              {cluster.concerns[0]}
            </Text>
            {cluster.concerns.length > 1 && (
              <Text
                span
                size="xs"
                className={`${classes.concernInk} ${classes.keepWhole}`}
                lh={LINE}
              >
                {`+${cluster.concerns.length - 1} more`}
              </Text>
            )}
          </Group>
        )}
      </span>
    </button>
  );

  return (
    <div
      className={classes.box}
      data-open={open || undefined}
      data-centre={(!open && isCentre) || undefined}
      data-hovered={(!open && isHovered) || undefined}
      data-dimmed={chipDimmed || undefined}
      data-concern={hasConcern || undefined}
      style={{ width, height }}
      onClick={onBoxClick}
    >
      <Handle
        type="target"
        position={Position.Left}
        isConnectable={false}
        className={runClasses.handle}
      />
      {/* No tooltip with the concerns: opening the box shows each phase's sentence in full
          (Demir, #62: the tooltip only repeated it). The button points to all the concerns for
          screen readers (§1: the words are there without the pointer). */}
      {button}
      {hasConcern && (
        <VisuallyHidden id={concernId}>
          {`${AI_CONCERN}: ${cluster.concerns.join(" ")}`}
        </VisuallyHidden>
      )}
      <Handle
        type="source"
        position={Position.Right}
        isConnectable={false}
        className={runClasses.handle}
      />
    </div>
  );
}

// A phase box inside an open cluster box: a region with its heading, and the badge that says
// it loops or returns. The region takes no pointer; only the badge does, for its tooltip.
export function PhaseBoxView({ data, width, height }: NodeProps<PhaseBoxNode>) {
  const { phase } = data;

  let badge: ReactNode = null;
  if (phase.loop) {
    const loop = (
      <Group
        component="span"
        gap="xxs"
        wrap="nowrap"
        className={classes.phaseBadge}
      >
        <IconRepeat {...ICON} aria-hidden />
        <Text span size="xs" fw={WEIGHT.medium} lh={LINE}>
          Loop
        </Text>
      </Group>
    );
    // The reason is hover only: each step's name already carries it for screen readers.
    badge =
      phase.loopReason === null ? (
        loop
      ) : (
        <Tooltip
          label={phase.loopReason}
          multiline
          w={280}
          openDelay={TOOLTIP_DELAY}
          events={{ hover: true, focus: false, touch: false }}
        >
          {loop}
        </Tooltip>
      );
  } else if (phase.returnLabel !== null) {
    badge = (
      <Group
        component="span"
        gap="xxs"
        wrap="nowrap"
        className={classes.phaseBadge}
      >
        <IconArrowBackUp {...ICON} color={MUTED_COLOR} aria-hidden />
        <Text span size="xs" c="dimmed" lh={LINE}>
          {phase.returnLabel}
        </Text>
      </Group>
    );
  }

  // A phase with a concern says so on its heading row, as the box does, with the sentence under
  // the heading (§1: the words are on the phase, not only in the hover). The sentence is in full,
  // so the badge needs no hover.
  let concernBadge: ReactNode = null;
  if (phase.concern !== null) {
    concernBadge = (
      <span className={classes.phaseBadge}>
        <AiConcernBadge />
      </span>
    );
  }

  // The sentence is hidden from screen readers below, so the group's name carries it once.
  const name =
    phase.concern === null
      ? phase.label
      : `${phase.label}, ${AI_CONCERN}: ${phase.concern}`;

  return (
    <div
      role="group"
      aria-label={name}
      className={classes.phase}
      style={{ width, height }}
    >
      <div
        className={classes.phaseHeading}
        style={{ height: CLUSTER_GRAPH.phaseHeader }}
        aria-hidden
      >
        <Text span size="xs" fw={WEIGHT.medium} lh={LINE} truncate>
          {phase.heading}
        </Text>
        {(badge !== null || concernBadge !== null) && (
          <Group component="span" gap="xs" wrap="nowrap">
            {badge}
            {concernBadge}
          </Group>
        )}
      </div>
      {phase.concern !== null && (
        <div
          className={classes.phaseConcern}
          style={{ height: concernHeight(phase.concern, width ?? 0) }}
          aria-hidden
        >
          {/* The whole sentence wraps in its box, so nothing is cut off (§1: the words are
              all on screen). The box's height comes from the same width. */}
          <Text size="xs" className={classes.concernInk} lh={LINE}>
            {phase.concern}
          </Text>
        </div>
      )}
    </div>
  );
}

// An arrow between two cluster boxes, or from the task. Its line and head are drawn in its
// style's ink; the tooltip says how many passes it stands for while the pointer is over it.
// The whole arrow is hidden from screen readers: the counts reach them through the boxes.
export function ClusterArrowView({ data }: EdgeProps<ClusterArrowEdge>) {
  const [hovered, setHovered] = useState(false);
  if (data === undefined) return null;
  const { line, head } = getArrowShape(data.points, data.width);
  const middle = data.points[Math.floor(data.points.length / 2)];
  const dimmed = data.chipDimmed || undefined;
  return (
    <>
      <g aria-hidden>
        {/* A wider transparent line, so the arrow is easy to point at. */}
        <path
          d={line}
          className={classes.arrowHit}
          strokeWidth={Math.max(24, data.width + 8)}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
        />
        <path
          d={line}
          className={classes.arrowLine}
          data-style={data.style}
          data-dimmed={dimmed}
          strokeWidth={data.width}
          // A loop is dashed, in the width's units so the dashes scale with the arrow (§1: the
          // dash says it too, not only the colour).
          style={
            data.style === "loop"
              ? {
                  strokeDasharray: `${3 * data.width} ${2 * data.width}`,
                }
              : undefined
          }
        />
        <polygon
          points={head}
          className={classes.arrowHead}
          data-style={data.style}
          data-dimmed={dimmed}
        />
      </g>
      {hovered && middle && (
        <EdgeLabelRenderer>
          <div
            aria-hidden
            className={classes.arrowTooltip}
            style={{
              transform: `translate(-50%, -50%) translate(${middle.x}px, ${middle.y}px)`,
            }}
          >
            {data.tooltip}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

// The line between two neighbouring steps in an open box. In one row it is straight; when the
// grid wraps, or the next step is in the next phase box, it runs out of its step, down through
// the gap between the rows and into the next step.
export function StepLineView({
  sourceX,
  sourceY,
  targetX,
  targetY,
  data,
}: EdgeProps<StepLineEdge>) {
  if (data === undefined) return null;
  const straight = Math.abs(targetY - sourceY) < 1;
  const midY = sourceY + GRAPH.nodeHeight / 2 + CLUSTER_GRAPH.stepGap / 2;
  const d = straight
    ? `M ${sourceX} ${sourceY} L ${targetX} ${targetY}`
    : getRoundedPath(
        [
          [sourceX, sourceY],
          [sourceX + STEP_LINE_RUN, sourceY],
          [sourceX + STEP_LINE_RUN, midY],
          [targetX - STEP_LINE_RUN, midY],
          [targetX - STEP_LINE_RUN, targetY],
          [targetX, targetY],
        ],
        GRAPH.cornerRadius,
      );
  return (
    <path
      d={d}
      className={classes.stepLine}
      data-dimmed={data.chipDimmed || undefined}
      aria-hidden
    />
  );
}
