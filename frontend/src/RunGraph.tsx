import {
  createContext,
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { Box, Group, Text } from "@mantine/core";
import { clamp, useElementSize } from "@mantine/hooks";
import {
  ControlButton,
  Controls,
  getBezierPath,
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useReactFlowStoreApi,
  useViewportStore,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { getAenTitle, type Aen } from "./aens";
import GraphFilters, { FilterMenu, MatchCount } from "./GraphFilters";
import { LaneBand, LaneLabels } from "./GraphLanes";
import GraphMinimap from "./GraphMinimap";
import {
  getAvailableChips,
  getDimmed,
  getLaneStepCounts,
  isEdgeDimmed,
  isEdgeOutsideLane,
  isOutsideLane,
  NO_HIGHLIGHT,
  type Highlight,
} from "./graphHighlight";
import {
  getArrowhead,
  getFitZoom,
  getNodeX,
  getNodeY,
  getRunWidth,
  getViewCentre,
  getViewExtent,
  toScreen,
  type ViewBounds,
} from "./graphShapes";
import { useMotion } from "./hooks";
import type { HoverStore } from "./hoverStore";
import { getProvenance, type AenFile, type Provenance } from "./provenance";
import { getRunStats } from "./runStats";
import { createStore, useStoreSelector, type Store } from "./store";
import { KINDS } from "./stepKinds";
import { getResult, RESULT_STYLES } from "./stepResults";
import {
  CARD_BORDER,
  CARD_ICON,
  GRAPH,
  HAIRLINE_INK,
  MUTED_COLOR,
  NAV_ICON,
  TOUCH_TARGET_SIZE,
  WEIGHT,
} from "./theme";
import classes from "./RunGraph.module.css";

interface RunGraphProps {
  aens: Aen[];
  centre: number; // the centre AEN's index, shared with the cards and the timeline
  hover: HoverStore; // the AEN under the pointer, here or on the timeline
  onSelect: (index: number) => void;
  onOpenFull: () => void; // opens the centre AEN's Full content
  // Holds the centre node's button, so closing Full content opened from the graph can
  // return the focus to it (decision 8).
  centreNodeRef: RefObject<HTMLButtonElement | null>;
  minHeight: number; // the graph's least height, in px
  aside?: ReactNode; // the centre AEN's card, beside the graph (none on the compact page)
  asideToggle?: ReactNode; // shows and hides the card, at the right end of the legend
  // The compact page (#47), or null on the desktop page. Its row holds the start button and
  // the Filter button, and the notice sits under the row when the phone is held upright.
  compact: { start: ReactNode; notice: ReactNode } | null;
}

interface AenNodeData extends Record<string, unknown> {
  aen: Aen;
  index: number;
  label: string; // what screen readers hear
  lane: number;
  chipDimmed: boolean; // left out by the chips (#51); a highlighted lane is in the spotlight
}

type AenNode = Node<AenNodeData, "aen">;

// "Comes next", or a file link.
type EdgeVariant = "order" | "link";

interface ProvenanceEdgeData extends Record<string, unknown> {
  variant: EdgeVariant;
  routed: boolean; // a link that skips a column, drawn through the gaps between nodes
  current: boolean; // a link to or from the centre AEN
  chipDimmed: boolean; // either end is left out by the chips (#51)
  lanes: [number, number]; // the lanes of its two ends
}

type ProvenanceEdge = Edge<ProvenanceEdgeData, "provenance">;

// The centre AEN, the hovered one and the highlighted lane (#51), which change on every
// step, on every move of the pointer over the timeline and over the lane names. Each node
// and edge reads only whether it is one of them, so a change re-renders only what it
// touches, not the whole run (§4 browser performance: a run of hundreds of steps lagged on
// every hover).
interface Spotlight {
  centre: number;
  hovered: number | null;
  lane: number | null;
}

type SpotlightStore = Store<Spotlight>;

function createSpotlight(initial: Spotlight): SpotlightStore {
  return createStore(
    initial,
    (a, b) =>
      a.centre === b.centre && a.hovered === b.hovered && a.lane === b.lane,
  );
}

// Whether the spotlight is on this node or edge in some way. A yes or no, so it re-renders
// only when the answer changes.
function useSpotlightIs(
  store: SpotlightStore,
  test: (spotlight: Spotlight) => boolean,
): boolean {
  return useStoreSelector(store, test);
}

// What every node needs but no node owns: the centre, the hovered AEN and the highlighted
// lane (spotlight), and what a node can do to them. Everything but the spotlight stays the same object, so a new
// step doesn't re-render every node through it.
interface GraphState {
  spotlight: SpotlightStore;
  total: number;
  onSelect: (index: number) => void;
  onHover: (index: number | null) => void;
  onOpenFull: () => void;
  centreNodeRef: RefObject<HTMLButtonElement | null>;
  // Pans to the centre AEN if it is out of view, such as when Tab lands on it.
  revealCentre: () => void;
  // Set by a key press on a node, so the next centre node takes the focus; a click on the
  // timeline doesn't move the focus into the graph.
  focusNext: RefObject<boolean>;
}

const GraphContext = createContext<GraphState | null>(null);

function useGraph(): GraphState {
  const graph = use(GraphContext);
  if (graph === null) throw new Error("A graph node needs its GraphCanvas");
  return graph;
}

// The top of an AEN's node: the top of its lane.
function getAenY(provenance: Provenance, index: number): number {
  return getNodeY(provenance.laneOf[index]);
}

// The bottom of the last lane and the room under it, in the graph's px.
function getLanesBottom(provenance: Provenance): number {
  return getNodeY(provenance.lanes.length - 1) + GRAPH.nodeHeight + GRAPH.top;
}

// The keys that move the centre from a node (§1 keyboard), as the timeline's playhead does.
function getKeyTarget(
  key: string,
  index: number,
  total: number,
): number | null {
  if (key === "ArrowLeft") return index - 1;
  if (key === "ArrowRight") return index + 1;
  if (key === "Home") return 0;
  if (key === "End") return total - 1;
  return null;
}

function describeFile(file: AenFile, label: string): string {
  return `${file.access === "change" ? "changes" : "uses"} ${label}`;
}

// One sentence per node, so the graph reads without seeing it: the step, its kind and
// result, its file, and the steps whose changes it builds on (§1 semantics).
function getNodeLabel(
  aens: Aen[],
  provenance: Provenance,
  index: number,
): string {
  const aen = aens[index];
  const parts = [getAenTitle(aen), KINDS[aen.kind].label];
  const result = getResult(aen);
  if (result !== null) parts.push(RESULT_STYLES[result].label);
  const file = provenance.files[index];
  if (file !== null) {
    const lane = provenance.lanes[provenance.laneOf[index]];
    parts.push(describeFile(file, lane.label));
  }
  const builtOn = provenance.links
    .filter((link) => link.to === index)
    .map((link) => getAenTitle(aens[link.from]));
  if (builtOn.length > 0) parts.push(`builds on ${builtOn.join(", ")}`);
  return parts.join(", ");
}

// A browser scrolls a focused element into view inside React Flow's own boxes, which only
// the graph's pan should move. This puts them back, from the node up to the frame.
function undoFocusScroll(event: FocusEvent<HTMLElement>) {
  let element: HTMLElement | null = event.currentTarget;
  while (element && !element.classList.contains(classes.graph)) {
    element.scrollTop = 0;
    element.scrollLeft = 0;
    element = element.parentElement;
  }
}

function AenNodeView({ data }: NodeProps<AenNode>) {
  const graph = useGraph();
  const ref = useRef<HTMLButtonElement>(null);
  const { aen, index, label } = data;
  const isCentre = useSpotlightIs(
    graph.spotlight,
    (spotlight) => spotlight.centre === index,
  );
  // The pointer is over this AEN, on the timeline or here.
  const isHovered = useSpotlightIs(
    graph.spotlight,
    (spotlight) => spotlight.hovered === index && spotlight.centre !== index,
  );
  const outsideLane = useSpotlightIs(graph.spotlight, (spotlight) =>
    isOutsideLane(spotlight.lane, data.lane),
  );
  const dimmed = data.chipDimmed || outsideLane;

  useEffect(() => {
    if (!isCentre || !graph.focusNext.current) return;
    graph.focusNext.current = false;
    // The graph pans to the node itself; a browser scroll would shift the canvas.
    ref.current?.focus({ preventScroll: true });
  }, [isCentre, graph]);

  useEffect(() => {
    if (isCentre) graph.centreNodeRef.current = ref.current;
  }, [isCentre, graph]);

  const { icon: KindIcon, label: kindLabel } = KINDS[aen.kind];
  const result = getResult(aen);
  const style = result === null ? null : RESULT_STYLES[result];
  const ResultIcon = style?.icon ?? null;

  function onKeyDown(event: KeyboardEvent) {
    const target = getKeyTarget(event.key, index, graph.total);
    if (target === null) return;
    event.preventDefault();
    event.stopPropagation();
    const next = clamp(target, 0, graph.total - 1);
    if (next === graph.spotlight.get().centre) return;
    graph.focusNext.current = true;
    graph.onSelect(next);
  }

  return (
    <>
      <Handle
        type="target"
        id="in"
        position={Position.Left}
        isConnectable={false}
        className={classes.handle}
      />
      <Handle
        type="target"
        id="top-in"
        position={Position.Top}
        isConnectable={false}
        className={classes.handle}
      />
      {/* A result is the border's colour with its icon, as on the cards, or the word
          Unknown: colour is never the only cue (§1). A click (or Enter or Space) makes the
          node the centre AEN; on the centre AEN it opens its Full content. */}
      <button
        ref={ref}
        type="button"
        className={`${classes.node} nodrag`}
        data-centre={isCentre || undefined}
        data-hovered={isHovered || undefined}
        data-dimmed={dimmed || undefined}
        aria-current={isCentre ? "step" : undefined}
        aria-label={label}
        tabIndex={isCentre ? 0 : -1}
        onClick={() => (isCentre ? graph.onOpenFull() : graph.onSelect(index))}
        onKeyDown={onKeyDown}
        onFocus={(event) => {
          undoFocusScroll(event);
          graph.revealCentre();
        }}
        onMouseEnter={() => graph.onHover(index)}
        onMouseLeave={() => graph.onHover(null)}
        style={
          {
            "--node-width": `${GRAPH.nodeWidth}px`,
            "--node-height": `${GRAPH.nodeHeight}px`,
            "--node-color": style?.color ?? HAIRLINE_INK,
            "--node-border": `${style?.color ? CARD_BORDER.result : CARD_BORDER.neutral}px`,
          } as CSSProperties
        }
      >
        <Group component="span" gap="xxs" wrap="nowrap" justify="space-between">
          <Text span size="md" fw={WEIGHT.medium} truncate>
            {getAenTitle(aen)}
          </Text>
          {ResultIcon && (
            <ResultIcon
              {...CARD_ICON}
              color={style?.color ?? undefined}
              aria-hidden
            />
          )}
          {/* 12 px, so a three-digit step's title still fits beside it. */}
          {result === "unknown" && (
            <Text span size="xs" c="dimmed" aria-hidden>
              {RESULT_STYLES.unknown.label}
            </Text>
          )}
        </Group>
        <Group component="span" gap="xxs" wrap="nowrap">
          <KindIcon {...CARD_ICON} color={MUTED_COLOR} aria-hidden />
          <Text span size="sm" c="dimmed" truncate>
            {kindLabel}
          </Text>
        </Group>
      </button>
      <Handle
        type="source"
        id="out"
        position={Position.Right}
        isConnectable={false}
        className={classes.handle}
      />
    </>
  );
}

// A polyline through the given points, with each corner rounded.
function getRoundedPath(points: [number, number][], radius: number): string {
  let path = `M ${points[0][0]} ${points[0][1]}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [px, py] = points[i - 1];
    const [x, y] = points[i];
    const [nx, ny] = points[i + 1];
    const into = Math.hypot(x - px, y - py);
    const out = Math.hypot(nx - x, ny - y);
    const r = Math.min(radius, into / 2, out / 2);
    if (r === 0) continue;
    const before = [x - ((x - px) / into) * r, y - ((y - py) / into) * r];
    const after = [x + ((nx - x) / out) * r, y + ((ny - y) / out) * r];
    path += ` L ${before[0]} ${before[1]} Q ${x} ${y} ${after[0]} ${after[1]}`;
  }
  const [lx, ly] = points[points.length - 1];
  return `${path} L ${lx} ${ly}`;
}

// "Comes next" is a faint curve; a file link is darker, with an arrow at the step that
// builds on the change. A link to the next column is a curve too. A longer one is routed
// through the empty room: down or up the gap after its source's column, along the gap
// above its target's lane, then into the target from above, so it never runs through a
// node or a lane name.
function ProvenanceEdgeView({
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
}: EdgeProps<ProvenanceEdge>) {
  const graph = useGraph();
  const outsideLane = useSpotlightIs(
    graph.spotlight,
    (spotlight) =>
      data !== undefined && isEdgeOutsideLane(spotlight.lane, data.lanes),
  );
  if (data === undefined) return null;
  const dimmed = data.chipDimmed || outsideLane;
  const arrowLength = GRAPH.arrow;
  const isLink = data.variant === "link";
  let path: string;
  let arrow: string;
  if (data.routed) {
    const channelX = sourceX + GRAPH.columnGap / 2;
    const gapY = targetY - (GRAPH.laneHeight - GRAPH.nodeHeight) / 2;
    path = getRoundedPath(
      [
        [sourceX, sourceY],
        [channelX, sourceY],
        [channelX, gapY],
        [targetX, gapY],
        [targetX, targetY - arrowLength],
      ],
      GRAPH.cornerRadius,
    );
    arrow = getArrowhead(targetX, targetY, "down");
  } else {
    [path] = getBezierPath({
      sourceX,
      sourceY,
      sourcePosition,
      targetX: isLink ? targetX - arrowLength : targetX,
      targetY,
      targetPosition,
    });
    arrow = getArrowhead(targetX, targetY, "right");
  }
  return (
    <>
      <path
        d={path}
        className={classes.edge}
        data-variant={data.variant}
        data-current={data.current || undefined}
        data-dimmed={dimmed || undefined}
      />
      {isLink && (
        <path
          d={arrow}
          className={classes.arrow}
          data-current={data.current || undefined}
          data-dimmed={dimmed || undefined}
        />
      )}
    </>
  );
}

const NODE_TYPES = { aen: AenNodeView };
const EDGE_TYPES = { provenance: ProvenanceEdgeView };

function getEdges(
  provenance: Provenance,
  centre: number,
  chipDimmed: boolean[],
): ProvenanceEdge[] {
  const { laneOf, links } = provenance;
  const linked = new Set(links.map((link) => `${link.from}-${link.to}`));
  const edges: ProvenanceEdge[] = [];

  for (let i = 1; i < laneOf.length; i++) {
    if (linked.has(`${i - 1}-${i}`)) continue; // the link says more than "comes next"
    edges.push({
      id: `order-${i}`,
      type: "provenance",
      source: String(i - 1),
      target: String(i),
      sourceHandle: "out",
      targetHandle: "in",
      data: {
        variant: "order",
        routed: false,
        current: false,
        chipDimmed: isEdgeDimmed(chipDimmed, i - 1, i),
        lanes: [laneOf[i - 1], laneOf[i]],
      },
    });
  }

  for (const { from, to } of links) {
    const routed = to - from > 1;
    const current = from === centre || to === centre;
    edges.push({
      id: `link-${from}-${to}`,
      type: "provenance",
      source: String(from),
      target: String(to),
      sourceHandle: "out",
      targetHandle: routed ? "top-in" : "in",
      // The centre's links are drawn over the others, so their colour isn't hidden.
      zIndex: current ? 1 : 0,
      data: {
        variant: "link",
        routed,
        current,
        chipDimmed: isEdgeDimmed(chipDimmed, from, to),
        lanes: [laneOf[from], laneOf[to]],
      },
    });
  }
  return edges;
}

type GraphCanvasProps = Omit<
  RunGraphProps,
  "aside" | "asideToggle" | "compact"
> & {
  provenance: Provenance;
  chipDimmed: boolean[]; // the AENs the chips leave out, without a lane's highlight
  compact: boolean; // the compact page (#47): one Fit button, and a zoom readout
};

// The graph itself: React Flow in its frame, with the lane names, the zoom buttons and the
// minimap.
function GraphCanvas({
  aens,
  centre,
  hover,
  onSelect,
  onOpenFull,
  centreNodeRef,
  minHeight,
  provenance,
  chipDimmed,
  compact,
}: GraphCanvasProps) {
  const { ref, width, height } = useElementSize<HTMLDivElement>();
  const { wide, narrow, narrowBelow } = GRAPH.laneLabelWidth;
  const gutter = width < narrowBelow ? narrow : wide;
  const { setCenter, getViewport } = useReactFlow<AenNode, ProvenanceEdge>();
  const motion = useMotion();
  const [ready, setReady] = useState(false);
  // Whether the first view has been set; after it, the zoom is the user's.
  const viewSet = useRef(false);
  // Set with the first view, so the compact page's zoom readout can start from it.
  const [viewShown, setViewShown] = useState(false);
  const focusNext = useRef(false);
  // The lane whose name is under the pointer or focused (#51); the pointer wins.
  const [hoveredLane, setHoveredLane] = useState<number | null>(null);
  const [focusedLane, setFocusedLane] = useState<number | null>(null);
  const highlightedLane = hoveredLane ?? focusedLane;

  // Every AEN's dimming, for the map: the chips' part with the lane's added, as each node
  // adds it from the spotlight.
  const dimmed = useMemo(
    () =>
      chipDimmed.map(
        (dimmedByChips, index) =>
          dimmedByChips ||
          isOutsideLane(highlightedLane, provenance.laneOf[index]),
      ),
    [highlightedLane, chipDimmed, provenance.laneOf],
  );
  const labels = useMemo(
    () => aens.map((_, index) => getNodeLabel(aens, provenance, index)),
    [aens, provenance],
  );
  const stepCounts = useMemo(
    () => getLaneStepCounts(aens, provenance.laneOf, provenance.lanes.length),
    [aens, provenance],
  );

  const nodes = useMemo<AenNode[]>(
    () =>
      aens.map((aen, index) => ({
        id: String(index),
        type: "aen",
        position: {
          x: getNodeX(index),
          y: getAenY(provenance, index),
        },
        width: GRAPH.nodeWidth,
        height: GRAPH.nodeHeight,
        data: {
          aen,
          index,
          // Screen readers hear what the chips leave out; a lane's highlight lasts only
          // while the focus is on its name, away from the nodes.
          label: chipDimmed[index]
            ? `${labels[index]}, doesn't match the highlight`
            : labels[index],
          lane: provenance.laneOf[index],
          chipDimmed: chipDimmed[index],
        },
      })),
    [aens, provenance, labels, chipDimmed],
  );
  const edges = useMemo(
    () => getEdges(provenance, centre, chipDimmed),
    [provenance, centre, chipDimmed],
  );
  // The frame and the run's size, which the view's centre (getViewCentre), the fit and the
  // drag limit (getViewExtent) all work from.
  const bounds = useMemo<ViewBounds>(
    () => ({
      frame: { width, height },
      gutter,
      pad: GRAPH.columnGap,
      runWidth: getRunWidth(aens.length),
      runHeight: getLanesBottom(provenance),
    }),
    [width, height, gutter, aens.length, provenance],
  );

  // Puts the centre AEN in the middle of the view at the given zoom (getViewCentre).
  const showCentre = useCallback(
    (zoom: number, duration: number) => {
      const { x, y } = getViewCentre({
        ...bounds,
        zoom,
        node: {
          left: getNodeX(centre),
          top: getAenY(provenance, centre),
          width: GRAPH.nodeWidth,
          height: GRAPH.nodeHeight,
        },
      });
      void setCenter(x, y, { zoom, duration });
    },
    [bounds, centre, provenance, setCenter],
  );

  // The first view and the fit button: the whole run if it fits at GRAPH.minFitZoom, else the
  // centre AEN at that zoom.
  const showFit = useCallback(
    (duration: number) => {
      const zoom = getFitZoom(
        {
          width: bounds.runWidth + 2 * bounds.pad,
          height: bounds.runHeight,
        },
        {
          width: bounds.frame.width - bounds.gutter,
          height: bounds.frame.height,
        },
      );
      showCentre(zoom, duration);
    },
    [bounds, showCentre],
  );

  // Pans to the centre AEN only when it is out of view or near a side, at the zoom the
  // user chose, so a clicked node stays under the pointer.
  const revealCentre = useCallback(() => {
    if (!ready || width === 0 || height === 0) return;
    const viewport = getViewport();
    const { zoom } = viewport;
    const { x: left, y: top } = toScreen(viewport, {
      x: getNodeX(centre),
      y: getAenY(provenance, centre),
    });
    const margin = GRAPH.viewMargin;
    const inView =
      left >= gutter + margin &&
      left + GRAPH.nodeWidth * zoom <= width - margin &&
      // Up and down the lanes are centred and the top one sits near the edge, so the
      // node only has to be whole.
      top >= 0 &&
      top + GRAPH.nodeHeight * zoom <= height;
    if (!inView) showCentre(zoom, motion.duration);
  }, [
    ready,
    width,
    height,
    getViewport,
    centre,
    provenance,
    gutter,
    showCentre,
    motion.duration,
  ]);

  // The centre AEN stays in view wherever it moves from: the timeline, a card's arrow, a
  // key or a click (#15: the graph and the timeline stay in sync). The first view appears
  // in place; later pans glide, unless motion is reduced (useMotion).
  useEffect(() => {
    if (!ready || width === 0 || height === 0) return;
    if (viewSet.current) {
      revealCentre();
      return;
    }
    viewSet.current = true;
    showFit(0);
    setViewShown(true);
  }, [ready, width, height, revealCentre, showFit]);

  const [spotlight] = useState(() =>
    createSpotlight({ centre, hovered: hover.get(), lane: highlightedLane }),
  );
  // Before paint, so the ring moves in the same frame as the card and the timeline.
  useLayoutEffect(() => {
    spotlight.set({ centre, hovered: hover.get(), lane: highlightedLane });
  }, [spotlight, centre, hover, highlightedLane]);
  // The hovered AEN goes straight to the nodes, without re-rendering the canvas.
  useEffect(
    () =>
      hover.subscribe(() =>
        spotlight.set({ ...spotlight.get(), hovered: hover.get() }),
      ),
    [spotlight, hover],
  );

  // The latest handlers, called through stable wrappers: the page passes new ones on
  // every render, and revealCentre changes with the centre, but the nodes mustn't re-render
  // for that.
  const handlers = useRef({ onSelect, onOpenFull, revealCentre });
  useLayoutEffect(() => {
    handlers.current = { onSelect, onOpenFull, revealCentre };
  });

  const state = useMemo<GraphState>(
    () => ({
      spotlight,
      total: aens.length,
      onSelect: (index) => handlers.current.onSelect(index),
      onHover: hover.set,
      onOpenFull: () => handlers.current.onOpenFull(),
      centreNodeRef,
      revealCentre: () => handlers.current.revealCentre(),
      focusNext,
    }),
    [spotlight, aens.length, centreNodeRef, hover],
  );

  // The Fit button, in both zoom boxes: the compact page's box has no other button.
  const fitButton = (
    <ControlButton
      onClick={() => showFit(motion.duration)}
      aria-label="fit view"
      title="fit view"
    >
      <FitIcon />
    </ControlButton>
  );

  return (
    <GraphContext value={state}>
      <Box
        ref={ref}
        className={classes.graph}
        role="group"
        aria-label="Provenance graph"
        style={{
          "--graph-min-height": `${minHeight}px`,
          "--graph-centre-ring": `${GRAPH.centreRing}px`,
          "--graph-control-size": `${GRAPH.controlSize}px`,
          // The Fit button on the compact page (#47): a finger's target (§1 targets).
          "--graph-touch-control-size": `${TOUCH_TARGET_SIZE}px`,
          "--graph-touch-icon-size": `${NAV_ICON.size}px`,
          "--graph-dimmed-opacity": GRAPH.dimmedOpacity,
          "--graph-layer-band": GRAPH.layers.band,
          "--graph-layer-lane-names": GRAPH.layers.laneNames,
          "--graph-layer-panels": GRAPH.layers.panels,
        }}
      >
        {/* Before React Flow, so the lane names come before the nodes in the tab order, as
            they sit left of them. Outside React Flow's own layer, so they also stay over
            it; the zoom buttons below move out with them to stay on top. */}
        <LaneLabels
          lanes={provenance.lanes}
          stepCounts={stepCounts}
          width={gutter}
          centreLane={provenance.laneOf[centre]}
          highlight={{
            highlighted: highlightedLane,
            onHover: setHoveredLane,
            onFocus: setFocusedLane,
          }}
          onEscape={() => centreNodeRef.current?.focus({ preventScroll: true })}
        />
        {/* Pinned to the frame's edges, so React Flow has a height to measure also where
            the frame's own height comes only from its min-height (a phone's column). React
            Flow sets its own position inline, so it can't be pinned itself. */}
        <div className={classes.fill}>
          <ReactFlow<AenNode, ProvenanceEdge>
            nodes={nodes}
            edges={edges}
            nodeTypes={NODE_TYPES}
            edgeTypes={EDGE_TYPES}
            onInit={() => setReady(true)}
            // A view of the run, not an editor: nothing moves, connects or gets deleted.
            nodesDraggable={false}
            nodesConnectable={false}
            nodesFocusable={false}
            edgesFocusable={false}
            elementsSelectable={false}
            deleteKeyCode={null}
            // A wheel or trackpad scrolls the page, also over the graph, so the page never
            // gets stuck under the pointer; the graph moves by dragging, and zooms with a
            // pinch or the buttons, never by surprise (decision 9).
            zoomOnScroll={false}
            panOnScroll={false}
            preventScrolling={false}
            zoomOnDoubleClick={false}
            minZoom={GRAPH.minZoom}
            maxZoom={GRAPH.maxZoom}
            // The zoom buttons sit in a row at the bottom of the lane names' column,
            // where they never cover a node; React Flow's credit moves to the top.
            attributionPosition="top-right"
            // Every node stays drawn, also out of view: culling would unmount the focused
            // node while the graph pans to it, and the keyboard focus would be lost (§1).
            // A node is one small button, and React Flow re-renders only the nodes that
            // change, so a run of hundreds of steps stays light (§4).
          >
            {highlightedLane !== null && <LaneBand lane={highlightedLane} />}
            <ViewExtent bounds={bounds} />
          </ReactFlow>
        </div>
        {/* React Flow's fit button runs its own fit, down to GRAPH.minZoom, before calling
            onFitView, so it is replaced with one that only runs ours. The compact page's one
            control (#47) is a Fit button the size of a finger, with the zoom readout beside
            it; the desktop page has the zoom level under its buttons instead. */}
        <Controls
          position="bottom-left"
          orientation="horizontal"
          showInteractive={false}
          showFitView={false}
          showZoom={!compact}
          className={compact ? classes.touchControls : undefined}
        >
          {fitButton}
          {!compact && <ZoomLevel />}
        </Controls>
        {compact && <ZoomReadout armed={viewShown} />}
        {/* The map (#51). To remove it, see GraphMinimap.tsx. The compact page has no room
            for it (#47). */}
        {!compact && width >= GRAPH.minimapFrom && (
          <GraphMinimap
            aens={aens}
            laneOf={provenance.laneOf}
            laneCount={provenance.lanes.length}
            dimmed={dimmed}
            frame={{ width, height, gutter }}
          />
        )}
      </Box>
    </GraphContext>
  );
}

// React Flow's own fit icon, which it doesn't export, so the replaced button looks the same.
function FitIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 30" aria-hidden>
      <path d="M3.692 4.63c0-.53.4-.938.939-.938h5.215V0H4.708C2.13 0 0 2.054 0 4.63v5.216h3.692V4.631zM27.354 0h-5.2v3.692h5.17c.53 0 .984.4.984.939v5.215H32V4.631A4.624 4.624 0 0027.354 0zm.954 24.83c0 .532-.4.94-.939.94h-5.215v3.768h5.215c2.577 0 4.631-2.13 4.631-4.707v-5.139h-3.692v5.139zm-23.677.94c-.531 0-.939-.4-.939-.94v-5.138H0v5.139c0 2.577 2.13 4.707 4.708 4.707h5.138V25.77H4.631z" />
    </svg>
  );
}

// Dragging stops at the run's edges, the same edges getViewCentre keeps to, so the view
// never shows empty room (decision 9). The limit depends on the zoom, since the lane names
// cover a fixed width on screen, so it is set here, where only this reads the zoom: the
// canvas doesn't re-render on every step of a pinch (§4).
function ViewExtent({ bounds }: { bounds: ViewBounds }) {
  const store = useReactFlowStoreApi<AenNode, ProvenanceEdge>();
  const zoom = useViewportStore((state) => state.transform[2]);
  useEffect(() => {
    if (bounds.frame.width === 0 || bounds.frame.height === 0) return;
    store.optionsStore
      .getState()
      .setTranslateExtent(getViewExtent({ ...bounds, zoom }));
  }, [store, zoom, bounds]);
  return null;
}

// The zoom in percent, read by the zoom readouts. It reads only the zoom, so panning doesn't
// re-render its reader.
function useZoomPercent(): number {
  return useViewportStore((state) => Math.round(state.transform[2] * 100));
}

// The zoom as a percentage beside the buttons, so + − and a pinch show how far they went.
// Not a live region: a pinch would announce every step.
function ZoomLevel() {
  const percent = useZoomPercent();
  return <span className={classes.zoomLevel}>{percent} %</span>;
}

// On the compact page, which has no + and − buttons, the zoom shows while it changes and fades
// out after GRAPH.zoomReadoutHide. Not on load, and aria-hidden, since a pinch would announce
// every step (decision 9, #47).
function ZoomReadout({ armed }: { armed: boolean }) {
  const percent = useZoomPercent();
  const motion = useMotion();
  const [shown, setShown] = useState(false);
  // The percentage last seen, so the first one after the first view isn't a change.
  const last = useRef<number | null>(null);

  useEffect(() => {
    if (!armed) {
      last.current = null;
      return;
    }
    if (last.current === null) {
      last.current = percent;
      return;
    }
    if (percent === last.current) return;
    last.current = percent;
    setShown(true);
    const timer = window.setTimeout(
      () => setShown(false),
      GRAPH.zoomReadoutHide,
    );
    return () => window.clearTimeout(timer);
  }, [percent, armed]);

  return (
    <span
      className={classes.zoomReadout}
      data-shown={shown || undefined}
      aria-hidden
      style={{ transitionDuration: `${motion.duration}ms` }}
    >
      {percent} %
    </span>
  );
}

// One sample of each line, so the legend reads like the graph (§2: label every mark).
function LegendLine({ variant }: { variant: EdgeVariant }) {
  const { width, height } = GRAPH.legendLine;
  const middle = height / 2;
  const end = width - 1;
  const lineEnd = variant === "link" ? end - GRAPH.arrow : end;
  return (
    <svg
      width={width}
      height={height}
      aria-hidden
      className={classes.legendLine}
    >
      <path
        d={`M 1 ${middle} L ${lineEnd} ${middle}`}
        className={classes.edge}
        data-variant={variant}
      />
      {variant === "link" && (
        <path
          d={getArrowhead(end, middle, "right")}
          className={classes.arrow}
        />
      )}
    </svg>
  );
}

// The provenance graph (#15). Each AEN is a node: left to right in run order, one lane per
// file it works on. A faint line joins each AEN to the next; a darker arrow runs from the
// step that last changed a file to each later step that works on that file, so an error
// can be followed back to the change it builds on. Selecting a node makes it the centre
// AEN, so the card beside the graph (aside) and the timeline follow. The legend spans the
// graph and the card, so their tops line up, and the card's toggle at its right end stays
// in one place whether the card is open or not. On the compact page (#47) there is no card:
// the row holds the page's start button and the Filter button, and the legend sits in the
// Filter panel.
export default function RunGraph({
  aside,
  asideToggle,
  compact,
  ...props
}: RunGraphProps) {
  const { aens } = props;
  const provenance = useMemo(() => getProvenance(aens), [aens]);
  // The chips that are on (#51). The run page opens a new graph for each run, so they
  // start off for every run.
  const [highlight, setHighlight] = useState<Highlight>(NO_HIGHLIGHT);
  const chipDimmed = useMemo(
    () => getDimmed(aens, provenance.laneOf, highlight, null),
    [aens, provenance.laneOf, highlight],
  );
  const stats = useMemo(() => getRunStats(aens), [aens]);
  const available = useMemo(
    () => getAvailableChips(aens, highlight),
    [aens, highlight],
  );
  // While a chip is on the task is dimmed, so every bright AEN is a step.
  const matching = chipDimmed.filter((dimmed) => !dimmed).length;

  return (
    <Box
      className={classes.layout}
      style={{ "--graph-edge-width": `${GRAPH.edgeWidth}px` }}
    >
      {compact ? (
        <>
          <Group gap="sm" mb="xs" wrap="wrap" align="center">
            {compact.start}
            <FilterMenu
              counts={stats}
              available={available}
              highlight={highlight}
              onChange={setHighlight}
              matching={matching}
              total={stats.steps}
              legend={<Legend provenance={provenance} />}
            />
          </Group>
          {compact.notice}
        </>
      ) : (
        /* The chips, then the legend, which wraps under them where the row is too narrow,
           so the graph keeps its height; the card's toggle stays at the right end. */
        <Group gap="md" mb="xs" wrap="nowrap" align="flex-start">
          <Group gap="md" wrap="wrap" className={classes.toolbar}>
            <GraphFilters
              counts={stats}
              available={available}
              highlight={highlight}
              onChange={setHighlight}
            />
            <Legend provenance={provenance} />
            <MatchCount
              highlight={highlight}
              matching={matching}
              total={stats.steps}
            />
          </Group>
          <Box ml="auto">{asideToggle}</Box>
        </Group>
      )}
      <Box className={classes.body}>
        <ReactFlowProvider>
          <GraphCanvas
            {...props}
            compact={compact !== null}
            provenance={provenance}
            chipDimmed={chipDimmed}
          />
        </ReactFlowProvider>
        {!compact && aside}
      </Box>
    </Box>
  );
}

function Legend({ provenance }: { provenance: Provenance }) {
  return (
    <Group gap="md" wrap="wrap" className={classes.legend}>
      <Group gap="xs" wrap="nowrap">
        <LegendLine variant="order" />
        <Text size="xs" c="dimmed">
          Next step
        </Text>
      </Group>
      <Group gap="xs" wrap="nowrap">
        <LegendLine variant="link" />
        <Text size="xs" c="dimmed">
          Works on the file an earlier step changed
        </Text>
      </Group>
      {provenance.links.length === 0 && (
        <Text size="xs" c="dimmed">
          No step builds on another step's change to a file, so only the order
          is drawn
        </Text>
      )}
    </Group>
  );
}
