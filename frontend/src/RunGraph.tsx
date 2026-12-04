import {
  createContext,
  use,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { Box, Group, Text } from "@mantine/core";
import { clamp, useElementSize } from "@mantine/hooks";
import {
  Controls,
  getBezierPath,
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useViewport,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { getAenTitle, type Aen } from "./aens";
import { useMotion } from "./hooks";
import { getProvenance, type AenFile, type Provenance } from "./provenance";
import { KINDS } from "./stepKinds";
import { getResult, RESULT_STYLES } from "./stepResults";
import {
  CARD_BORDER,
  GRAPH,
  HAIRLINE_INK,
  ICON,
  MUTED_COLOR,
  WEIGHT,
} from "./theme";
import classes from "./RunGraph.module.css";

interface RunGraphProps {
  aens: Aen[];
  centre: number; // the centre AEN's index, shared with the cards and the timeline
  onSelect: (index: number) => void;
}

interface AenNodeData extends Record<string, unknown> {
  aen: Aen;
  index: number;
  label: string; // what screen readers hear
}

type AenNode = Node<AenNodeData, "aen">;

interface ProvenanceEdgeData extends Record<string, unknown> {
  variant: "order" | "link";
  routed: boolean; // a link that skips a column, drawn through the gaps between nodes
  current: boolean; // a link to or from the centre AEN
}

type ProvenanceEdge = Edge<ProvenanceEdgeData, "provenance">;

// What every node needs but no node owns: the centre, and how to move it.
interface GraphState {
  centre: number;
  total: number;
  onSelect: (index: number) => void;
  // Set by a key press on a node, so the next centre node takes the focus; a click on the
  // timeline doesn't move the focus into the graph.
  focusNext: RefObject<boolean>;
}

const GraphContext = createContext<GraphState | null>(null);

const PITCH = GRAPH.nodeWidth + GRAPH.columnGap;

function getNodeX(index: number): number {
  return index * PITCH;
}

function getNodeY(lane: number): number {
  return GRAPH.top + lane * GRAPH.laneHeight;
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

function AenNodeView({ data }: NodeProps<AenNode>) {
  const graph = use(GraphContext);
  const ref = useRef<HTMLButtonElement>(null);
  const isCentre = graph !== null && data.index === graph.centre;

  useEffect(() => {
    if (!isCentre || graph === null || !graph.focusNext.current) return;
    graph.focusNext.current = false;
    // The graph pans to the node itself; a browser scroll would shift the canvas.
    ref.current?.focus({ preventScroll: true });
  }, [isCentre, graph]);

  if (graph === null) return null;
  const { aen, index, label } = data;
  const { icon: KindIcon, label: kindLabel } = KINDS[aen.kind];
  const result = getResult(aen);
  const style = result === null ? null : RESULT_STYLES[result];
  const ResultIcon = style?.icon ?? null;

  function onKeyDown(event: KeyboardEvent) {
    if (graph === null) return;
    const target = getKeyTarget(event.key, index, graph.total);
    if (target === null) return;
    event.preventDefault();
    event.stopPropagation();
    const next = clamp(target, 0, graph.total - 1);
    if (next === graph.centre) return;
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
      {/* A result is the border's colour with its icon, as on the cards: colour is
          never the only cue (§1). */}
      <button
        ref={ref}
        type="button"
        className={`${classes.node} nodrag`}
        data-centre={isCentre || undefined}
        aria-current={isCentre ? "step" : undefined}
        aria-label={label}
        tabIndex={isCentre ? 0 : -1}
        onClick={() => graph.onSelect(index)}
        onKeyDown={onKeyDown}
        style={
          {
            "--node-width": `${GRAPH.nodeWidth}px`,
            "--node-height": `${GRAPH.nodeHeight}px`,
            "--node-color": style?.color ?? HAIRLINE_INK,
            "--node-border": `${style?.color ? CARD_BORDER.result : CARD_BORDER.neutral}px`,
          } as CSSProperties
        }
      >
        <Group component="span" gap={4} wrap="nowrap" justify="space-between">
          <Text span size="sm" fw={WEIGHT.strong} truncate>
            {getAenTitle(aen)}
          </Text>
          {ResultIcon && (
            <ResultIcon
              {...ICON}
              color={style?.color ?? undefined}
              aria-hidden
            />
          )}
        </Group>
        <Group component="span" gap={4} wrap="nowrap">
          <KindIcon {...ICON} color={MUTED_COLOR} aria-hidden />
          <Text span size="xs" c="dimmed" truncate>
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
  if (data === undefined) return null;
  const a = GRAPH.arrow;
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
        [targetX, targetY - a],
      ],
      GRAPH.cornerRadius,
    );
    arrow = `M ${targetX - a * 0.6} ${targetY - a} L ${targetX} ${targetY} L ${targetX + a * 0.6} ${targetY - a} Z`;
  } else {
    [path] = getBezierPath({
      sourceX,
      sourceY,
      sourcePosition,
      targetX: isLink ? targetX - a : targetX,
      targetY,
      targetPosition,
    });
    arrow = `M ${targetX - a} ${targetY - a * 0.6} L ${targetX} ${targetY} L ${targetX - a} ${targetY + a * 0.6} Z`;
  }
  return (
    <>
      <path
        d={path}
        className={classes.edge}
        data-variant={data.variant}
        data-current={data.current || undefined}
      />
      {isLink && (
        <path
          d={arrow}
          className={classes.arrow}
          data-current={data.current || undefined}
        />
      )}
    </>
  );
}

const NODE_TYPES = { aen: AenNodeView };
const EDGE_TYPES = { provenance: ProvenanceEdgeView };

function getEdges(provenance: Provenance, centre: number): ProvenanceEdge[] {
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
      data: { variant: "order", routed: false, current: false },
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
      data: { variant: "link", routed, current },
    });
  }
  return edges;
}

// The lane names, in a column at the left edge that the graph slides under, like a frozen
// first column. They follow the graph up and down and with the zoom. Screen readers hear
// each node's file in its own label instead.
function LaneLabels({
  provenance,
  width,
}: {
  provenance: Provenance;
  width: number;
}) {
  const { y, zoom } = useViewport();
  return (
    <Box
      className={classes.laneLabels}
      style={{ "--lane-label-width": `${width}px` }}
      aria-hidden
    >
      {provenance.lanes.map((lane, index) => (
        <Text
          key={lane.key}
          span
          size="xs"
          c="dimmed"
          ff={lane.path === null ? undefined : "monospace"}
          className={classes.laneLabel}
          style={{ top: y + (getNodeY(index) + GRAPH.nodeHeight / 2) * zoom }}
        >
          {lane.label}
        </Text>
      ))}
    </Box>
  );
}

interface FlowProps extends RunGraphProps {
  provenance: Provenance;
  minHeight: number;
}

function Flow({ aens, centre, onSelect, provenance, minHeight }: FlowProps) {
  const { ref, width, height } = useElementSize<HTMLDivElement>();
  const { wide, narrow, narrowBelow } = GRAPH.laneLabelWidth;
  const gutter = width < narrowBelow ? narrow : wide;
  const { setCenter, getZoom } = useReactFlow<AenNode, ProvenanceEdge>();
  const motion = useMotion();
  const [ready, setReady] = useState(false);
  const panned = useRef(false);
  const focusNext = useRef(false);

  const nodes = useMemo<AenNode[]>(
    () =>
      aens.map((aen, index) => ({
        id: String(index),
        type: "aen",
        position: {
          x: getNodeX(index),
          y: getNodeY(provenance.laneOf[index]),
        },
        width: GRAPH.nodeWidth,
        height: GRAPH.nodeHeight,
        data: { aen, index, label: getNodeLabel(aens, provenance, index) },
      })),
    [aens, provenance],
  );
  const edges = useMemo(
    () => getEdges(provenance, centre),
    [provenance, centre],
  );

  // The centre AEN stays in view: when the timeline, a card's arrow or a key moves it, the
  // graph pans to it, at the user's zoom (#15: the graph and the timeline stay in sync).
  // Sideways it sits in the middle of the room right of the lane names. Up and down, all
  // lanes stay centred while they fit, else the centre's lane is.
  useEffect(() => {
    if (!ready || width === 0 || height === 0) return;
    const lanesBottom =
      getNodeY(provenance.lanes.length - 1) + GRAPH.nodeHeight + GRAPH.top;
    // The first view fits every lane if it can (§2 overview first); later ones keep the
    // zoom the user chose.
    const zoom = panned.current
      ? getZoom()
      : clamp(height / lanesBottom, GRAPH.minFitZoom, 1);
    const x = getNodeX(centre) + GRAPH.nodeWidth / 2 - gutter / 2 / zoom;
    const y =
      lanesBottom * zoom <= height
        ? lanesBottom / 2
        : getNodeY(provenance.laneOf[centre]) + GRAPH.nodeHeight / 2;
    // The first view appears in place; later ones glide, unless motion is reduced.
    void setCenter(x, y, {
      zoom,
      duration: panned.current ? motion.duration : 0,
    });
    panned.current = true;
  }, [
    ready,
    centre,
    width,
    height,
    provenance,
    setCenter,
    getZoom,
    motion.duration,
    gutter,
  ]);

  const state = useMemo<GraphState>(
    () => ({ centre, total: aens.length, onSelect, focusNext }),
    [centre, aens.length, onSelect],
  );

  return (
    <GraphContext value={state}>
      <Box
        ref={ref}
        className={classes.graph}
        role="group"
        aria-label="Provenance graph"
        style={{ "--graph-min-height": `${minHeight}px` }}
      >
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
            // A wheel or trackpad pans; zooming takes a pinch or the buttons, so scrolling
            // over the graph never zooms it by surprise.
            zoomOnScroll={false}
            panOnScroll
            zoomOnDoubleClick={false}
            minZoom={0.25}
            maxZoom={1.5}
            // Every node stays drawn, also out of view: culling would unmount the focused
            // node while the graph pans to it, and the keyboard focus would be lost (§1).
            // A node is one small button, and React Flow re-renders only the nodes that
            // change, so a run of hundreds of steps stays light (§4).
          >
            <LaneLabels provenance={provenance} width={gutter} />
            <Controls position="top-right" showInteractive={false} />
          </ReactFlow>
        </div>
      </Box>
    </GraphContext>
  );
}

// One sample of each line, so the legend reads like the graph (§2: label every mark).
function LegendLine({ variant }: { variant: "order" | "link" }) {
  const a = GRAPH.arrow;
  return (
    <svg width={28} height={12} aria-hidden style={{ flexShrink: 0 }}>
      <path
        d={`M 1 6 L ${variant === "link" ? 27 - a : 27} 6`}
        className={classes.edge}
        data-variant={variant}
      />
      {variant === "link" && (
        <path
          d={`M ${27 - a} ${6 - a * 0.6} L 27 6 L ${27 - a} ${6 + a * 0.6} Z`}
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
// AEN, so the card beside the graph and the timeline follow.
export default function RunGraph({
  aens,
  centre,
  onSelect,
  minHeight,
}: RunGraphProps & { minHeight: number }) {
  const provenance = useMemo(() => getProvenance(aens), [aens]);

  return (
    <Box
      style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0 }}
    >
      <Group gap="md" mb="xs" wrap="wrap">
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
            is drawn.
          </Text>
        )}
      </Group>
      <ReactFlowProvider>
        <Flow
          aens={aens}
          centre={centre}
          onSelect={onSelect}
          provenance={provenance}
          minHeight={minHeight}
        />
      </ReactFlowProvider>
    </Box>
  );
}
