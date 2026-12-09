import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { Box, Button, Group, Text } from "@mantine/core";
import { useElementSize } from "@mantine/hooks";
import { IconRefresh } from "@tabler/icons-react";
import { useLocation, useNavigate } from "react-router";
import {
  ControlButton,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useReactFlowStoreApi,
  useViewportStore,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { Aen } from "./aens";
import type { RunPhases } from "./api";
import {
  getClusterGraph,
  openForJump,
  type ArrowStyle,
  type ClusterGraph,
} from "./clusters";
import {
  getClusterFlow,
  type ClusterFlowEdge,
  type ClusterFlowNode,
} from "./clusterFlow";
import {
  assembleLayout,
  expandPositions,
  getArrowShape,
  getArrowWidth,
  interpolatePositions,
  layoutOverview,
  type BasePositions,
  type ClusterLayout,
  type ExpandedPositions,
  type Rect,
} from "./clusterLayout";
import {
  getClusterFitZoom,
  getClusterViewCentre,
  getNodeRect,
  getPanExtent,
} from "./clusterView";
import {
  ClusterArrowView,
  ClusterBoxView,
  PhaseBoxView,
  StepLineView,
} from "./ClusterNodes";
import clusterClasses from "./ClusterNodes.module.css";
import { ErrorMessage } from "./ErrorMessage";
import GraphFilters, { FilterMenu, MatchCount } from "./GraphFilters";
import GraphMinimap from "./GraphMinimap";
import {
  getAvailableChips,
  getDimmed,
  isHighlightOn,
  NO_HIGHLIGHT,
  type Highlight,
} from "./graphHighlight";
import { toScreen } from "./graphShapes";
import {
  AenNodeView,
  createSpotlight,
  GraphContext,
  type GraphState,
} from "./GraphNodes";
import { useLoginState } from "./loginStore";
import { useMotion, useRememberedOpen } from "./hooks";
import type { HoverStore } from "./hoverStore";
import PhasesPanel from "./PhasesPanel";
import { hasFindPhasesNote, isSearchRunning } from "./phasesView";
import { runRoutePath, withStep } from "./routes";
import { FIND_PHASES_QUESTION } from "./text";
import { getRunStats } from "./runStats";
import { ConfirmFirst, ConfirmPopup } from "./Popup";
import { StatusLine } from "./StatusLine";
import {
  CLUSTER_GRAPH,
  GRAPH,
  MUTED_ICON,
  NAV_ICON,
  ROW_BUTTON,
  SECONDARY_BUTTON,
  TOUCH_TARGET_SIZE,
} from "./theme";
import { usePhases } from "./usePhases";
import classes from "./RunGraph.module.css";

// The button that starts a new phase search, and its confirmation (#62).
const FIND_AGAIN = "Find phases again";
// The room the open map takes at the frame's bottom: its height, its "Hide map" button, its
// padding and border, and its distance from the edge.
const MAP_ROOM = GRAPH.minimap.height + 56;
// The least frame height left above the map for the picture; a lower frame keeps it all.
const MIN_FRAME_ABOVE_MAP = 160;

// A step a flag points at (#60), for the graph to open its box and pan to. The seq makes a
// repeat of the same step a new jump. RunView imports it as a type, so RunGraph stays lazy.
export type GraphJump = { index: number; seq: number };

interface RunGraphProps {
  aens: Aen[];
  runId: number; // the run's id, for its phases (usePhases)
  centre: number; // the centre AEN's index, shared with the cards and the timeline
  // A step a flag or the analysis points at (#60, #62): its box opens if closed, and the view
  // pans to the step. The seq makes a repeat of the same step a new jump.
  jump?: GraphJump | null;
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
  // Hears every answer of the graph's phases, so the analysis panel knows them (#62).
  onPhases?: (answer: RunPhases | null) => void;
  // Where the desktop page wants "Find phases again": the flag row's right end, under "Steps"
  // (#64). Null on the compact page, where it stays in the graph's row.
  pageActionSlot?: HTMLElement | null;
}

const NODE_TYPES = {
  aen: AenNodeView,
  cluster: ClusterBoxView,
  phase: PhaseBoxView,
};
const EDGE_TYPES = {
  clusterArrow: ClusterArrowView,
  stepLine: StepLineView,
};

type GraphCanvasProps = Omit<
  RunGraphProps,
  "aside" | "asideToggle" | "compact" | "runId" | "onPhases" | "pageActionSlot"
> & {
  graph: ClusterGraph;
  chipDimmed: boolean[]; // the AENs the chips leave out
  highlightOn: boolean; // a chip is on (#51)
  compact: boolean; // the compact page (#47): one Fit button, and a zoom readout
};

// The positions on screen: the target of the open boxes, or the way to it, kept with the graph
// they are for.
interface Shown {
  graph: ClusterGraph;
  positions: ExpandedPositions;
}

// The graph itself: React Flow in its frame, with the cluster boxes, the zoom buttons and the
// map. The boxes open and close by a click or Escape; the view stays where it is while they do.
function GraphCanvas({
  aens,
  centre,
  jump,
  hover,
  onSelect,
  onOpenFull,
  centreNodeRef,
  minHeight,
  graph,
  chipDimmed,
  highlightOn,
  compact,
}: GraphCanvasProps) {
  const { ref, width, height } = useElementSize<HTMLDivElement>();
  const { setCenter, getViewport } = useReactFlow<
    ClusterFlowNode,
    ClusterFlowEdge
  >();
  const motion = useMotion();
  const [ready, setReady] = useState(false);
  // Whether the first view has been set; after it, the zoom is the user's.
  const viewSet = useRef(false);
  // Set with the first view, so the compact page's zoom readout can start from it.
  const [viewShown, setViewShown] = useState(false);
  const focusNext = useRef(false);
  // A jump to a step in a closed box (#60): the view waits for the box to open and the glide
  // to end, then pans to the step, and not to the closed box first. The seq of the last jump
  // taken starts at the jump the canvas mounted with, so a stale one isn't taken again.
  const pendingReveal = useRef(false);
  const jumpTaken = useRef(jump?.seq);

  // The open boxes (#59). A new graph starts with none open: reset during render, so the
  // layout never runs with the boxes of the last graph.
  const [open, setOpen] = useState<Set<number>>(() => new Set());
  const [openFor, setOpenFor] = useState(graph);
  if (openFor !== graph) {
    setOpenFor(graph);
    setOpen(new Set());
  }

  // The base positions: every box closed, laid out once per graph (#59). Kept with their graph,
  // so the base of another graph is never used. Opening and closing never run ELK again.
  const [base, setBase] = useState<{
    graph: ClusterGraph;
    positions: BasePositions;
  } | null>(null);
  const basePositions =
    base !== null && base.graph === graph ? base.positions : null;
  // The graph whose layout failed, kept like the base, so another graph's failure is not shown.
  // Try again clears it and bumps `attempt`, which runs the layout once more.
  const [failed, setFailed] = useState<ClusterGraph | null>(null);
  const [attempt, setAttempt] = useState(0);
  const layoutFailed = failed !== null && failed === graph;
  useEffect(() => {
    let cancelled = false;
    layoutOverview(graph).then(
      (positions) => {
        if (!cancelled) setBase({ graph, positions });
      },
      () => {
        if (!cancelled) setFailed(graph);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [graph, attempt]);
  function retryLayout() {
    setFailed(null);
    setAttempt((n) => n + 1);
  }

  // Where the picture should be for the open boxes now.
  const target = useMemo<ExpandedPositions | null>(
    () =>
      basePositions === null
        ? null
        : expandPositions(basePositions, graph, open),
    [basePositions, graph, open],
  );

  // What is drawn: the target, or the way to it. A toggle that comes mid-glide starts from
  // where the picture is at that moment. The ref is read by the tween, the state re-renders.
  const [shown, setShown] = useState<Shown | null>(null);
  const shownNow = useRef<Shown | null>(null);
  useEffect(() => {
    if (target === null) return;
    const put = (positions: ExpandedPositions) => {
      const next = { graph, positions };
      shownNow.current = next;
      setShown(next);
    };
    const from = shownNow.current;
    // Set at once under reduced motion, for the first layout and for a new graph.
    if (motion.duration === 0 || from === null || from.graph !== graph) {
      put(target);
      return;
    }
    // An ease-out cubic over CLUSTER_GRAPH.openMs, from the picture as it is now.
    const start = performance.now();
    let frame = 0;
    const step = () => {
      const t = Math.min(1, (performance.now() - start) / CLUSTER_GRAPH.openMs);
      // The last frame is the target itself: `shown.positions === target` means the glide ended.
      put(
        t >= 1
          ? target
          : interpolatePositions(from.positions, target, 1 - (1 - t) ** 3),
      );
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, graph, motion.duration]);

  // The picture as drawn. The arrows are routed again on every frame of the glide.
  const layout = useMemo<ClusterLayout | null>(
    () =>
      shown !== null && shown.graph === graph
        ? assembleLayout(shown.positions, graph)
        : null,
    [shown, graph],
  );

  // Opens or closes a box, as a click on it does. The rest of the picture moves to make room,
  // so nothing needs remembering here.
  function toggle(cluster: number) {
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(cluster)) next.delete(cluster);
      else next.add(cluster);
      return next;
    });
  }

  // The rect of the centre AEN's node: a step, a box or the task.
  const centreRect = useMemo<Rect | null>(
    () => (layout === null ? null : getNodeRect(layout, graph, centre)),
    [layout, graph, centre],
  );

  // Puts the centre AEN in the middle of the view at the given zoom.
  const showCentre = useCallback(
    (zoom: number, duration: number) => {
      if (layout === null || centreRect === null) return;
      const { x, y } = getClusterViewCentre(
        layout.bounds,
        { width, height },
        zoom,
        centreRect,
      );
      void setCenter(x, y, { zoom, duration });
    },
    [layout, centreRect, width, height, setCenter],
  );

  // The first view and the fit button: the whole picture if it fits, else the centre AEN at
  // the fit's zoom. While the map shows, the picture fits and centres in the frame above it,
  // so the map in the bottom right corner covers no box (unslop, #62). A run is a row of
  // boxes, wider than tall, so the room is taken from the height, not the width; a picture
  // too tall for the room above the map keeps the whole frame, so its top isn't cut.
  const { open: mapOpen } = useRememberedOpen("graphMap");
  const mapRoom =
    !compact &&
    mapOpen &&
    width >= GRAPH.minimapFrom &&
    height - MAP_ROOM >= MIN_FRAME_ABOVE_MAP
      ? MAP_ROOM
      : 0;
  const showFit = useCallback(
    (duration: number) => {
      if (layout === null || centreRect === null) return;
      const above = { width, height: height - mapRoom };
      const aboveZoom = getClusterFitZoom(layout.bounds, above);
      const room =
        layout.bounds.height * aboveZoom <= above.height ? mapRoom : 0;
      const frame = { width, height: height - room };
      const zoom = getClusterFitZoom(layout.bounds, frame);
      const { x, y } = getClusterViewCentre(
        layout.bounds,
        frame,
        zoom,
        centreRect,
      );
      // The frame's middle is room / 2 below the lower frame's.
      void setCenter(x, y + room / 2 / zoom, { zoom, duration });
    },
    [layout, centreRect, width, height, mapRoom, setCenter],
  );

  // Pans to the centre AEN only when it is out of view or near a side, at the zoom the
  // user chose, so a clicked node stays under the pointer.
  const revealCentre = useCallback(() => {
    if (!ready || centreRect === null || width === 0 || height === 0) return;
    const viewport = getViewport();
    const { zoom } = viewport;
    const { x: left, y: top } = toScreen(viewport, {
      x: centreRect.x,
      y: centreRect.y,
    });
    const margin = GRAPH.viewMargin;
    const inView =
      left >= margin &&
      left + centreRect.width * zoom <= width - margin &&
      top >= 0 &&
      top + centreRect.height * zoom <= height;
    if (!inView) showCentre(zoom, motion.duration);
  }, [
    ready,
    centreRect,
    width,
    height,
    getViewport,
    showCentre,
    motion.duration,
  ]);

  const [spotlight] = useState(() =>
    createSpotlight({ centre, hovered: hover.get() }),
  );
  // Before paint, so the ring moves in the same frame as the card and the timeline.
  useLayoutEffect(() => {
    spotlight.set({ centre, hovered: hover.get() });
  }, [spotlight, centre, hover]);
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
  const handlers = useRef({
    onSelect,
    onOpenFull,
    revealCentre,
    showFit,
    toggle,
  });
  useLayoutEffect(() => {
    handlers.current = { onSelect, onOpenFull, revealCentre, showFit, toggle };
  });

  // A flag's or the analysis's step (#60, #62) opens its box when it is closed, so the step has a node to pan to. It
  // is declared before the centre effect below, so it runs first in the same commit. The
  // reveal waits for the box and the glide (the effect after the centre effect).
  useEffect(() => {
    if (!jump || jump.seq === jumpTaken.current) return;
    jumpTaken.current = jump.seq;
    pendingReveal.current = true;
    setOpen((current) => openForJump(current, graph.clusterOf, jump.index));
  }, [jump, graph]);

  // The centre AEN stays in view wherever it moves from: the timeline, a card's arrow, a
  // key or a click (#15: the graph and the timeline stay in sync). The first view appears
  // in place, once the layout is there; later pans glide, unless motion is reduced
  // (useMotion). The effect runs when the centre changes, not on each frame of a glide, so
  // a box opening or closing doesn't move the view.
  const hasLayout = layout !== null;
  useEffect(() => {
    if (!ready || !hasLayout || width === 0 || height === 0) return;
    if (!viewSet.current) {
      viewSet.current = true;
      handlers.current.showFit(0);
      setViewShown(true);
      return;
    }
    // A pending jump pans once the glide has ended, below.
    if (!pendingReveal.current) handlers.current.revealCentre();
  }, [ready, hasLayout, width, height, centre]);

  // The jump's pan (#60), once the jumped step's box is open and the glide has ended, so the
  // view moves to the step and not to the closed box. In the jump's own commit `open` still
  // has the box closed, so this waits; the next render opens it and starts the glide. A jump
  // that opens nothing (the task, or a box that is open already) pans at once. If the canvas
  // isn't ready yet, the reveal stays pending until it is.
  useEffect(() => {
    if (!pendingReveal.current) return;
    const cluster = jump ? (graph.clusterOf[jump.index] ?? -1) : -1;
    const opened = cluster < 0 || open.has(cluster);
    if (
      !opened ||
      !ready ||
      layout === null ||
      target === null ||
      shown?.positions !== target ||
      width === 0 ||
      height === 0
    )
      return;
    pendingReveal.current = false;
    handlers.current.revealCentre();
  }, [jump, graph, open, target, shown, layout, ready, width, height]);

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
      clusterOf: graph.clusterOf,
      onToggle: (cluster) => handlers.current.toggle(cluster),
    }),
    [spotlight, aens.length, centreNodeRef, hover, graph],
  );

  const flow = useMemo<{ nodes: ClusterFlowNode[]; edges: ClusterFlowEdge[] }>(
    () =>
      layout === null
        ? { nodes: [], edges: [] }
        : getClusterFlow(layout, graph, aens, chipDimmed, highlightOn),
    [layout, graph, aens, chipDimmed, highlightOn],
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
        aria-label="Cluster graph"
        style={{
          "--graph-min-height": `${minHeight}px`,
          "--graph-centre-ring": `${GRAPH.centreRing}px`,
          "--graph-control-size": `${GRAPH.controlSize}px`,
          // The Fit button on the compact page (#47): a finger's target (§1 targets).
          "--graph-touch-control-size": `${TOUCH_TARGET_SIZE}px`,
          "--graph-touch-icon-size": `${NAV_ICON.size}px`,
          "--graph-dimmed-opacity": GRAPH.dimmedOpacity,
          "--graph-layer-panels": GRAPH.layers.panels,
        }}
      >
        {/* Always in the page, so screen readers hear when the layout is ready (§1 live
            updates). */}
        <Box className={classes.laying}>
          <StatusLine>
            {layout === null && !layoutFailed ? "Laying out the graph …" : null}
          </StatusLine>
        </Box>
        {/* Pinned to the frame's edges, so React Flow has a height to measure also where
            the frame's own height comes only from its min-height (a phone's column). React
            Flow sets its own position inline, so it can't be pinned itself. */}
        <div className={classes.fill}>
          <ReactFlow<ClusterFlowNode, ClusterFlowEdge>
            nodes={flow.nodes}
            edges={flow.edges}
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
            // Demir asked for wheel zoom inside the graph: the wheel zooms it, and the page
            // doesn't scroll while it does (preventScrolling). Dragging pans it; the wheel
            // doesn't pan (panOnScroll is off).
            zoomOnScroll
            panOnScroll={false}
            preventScrolling
            zoomOnDoubleClick={false}
            minZoom={GRAPH.minZoom}
            maxZoom={GRAPH.maxZoom}
            // The zoom buttons sit in a row at the bottom left, where they never cover a
            // box; React Flow's credit moves to the top.
            attributionPosition="top-right"
            // Every node stays drawn, also out of view: culling would unmount the focused
            // node while the graph pans to it, and the keyboard focus would be lost (§1).
            // A node is one small button, and React Flow re-renders only the nodes that
            // change, so a run of hundreds of steps stays light (§4).
          >
            {layout !== null && (
              <ViewExtent
                bounds={layout.bounds}
                width={width}
                height={height}
              />
            )}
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
        {!compact && width >= GRAPH.minimapFrom && <GraphMinimap />}
        {/* Over the frame, the buttons and the map too: with no picture, Try again is the only
            thing to do. */}
        {layoutFailed && (
          <Box className={classes.failed}>
            <ErrorMessage onRetry={retryLayout}>
              The graph couldn't be laid out.
            </ErrorMessage>
          </Box>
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

// The view may pan well past the picture's edges, so a picture can leave the screen and be
// brought back (#59). The limit depends on the zoom, so it is set here, where only this reads
// the zoom: the canvas doesn't re-render on every step of a pinch (§4). It follows the picture
// as it glides; the frame's room keeps it loose enough for that.
function ViewExtent({
  bounds,
  width,
  height,
}: {
  bounds: Rect;
  width: number;
  height: number;
}) {
  const store = useReactFlowStoreApi<ClusterFlowNode, ClusterFlowEdge>();
  const zoom = useViewportStore((state) => state.transform[2]);
  useEffect(() => {
    if (width === 0 || height === 0) return;
    store.optionsStore
      .getState()
      .setTranslateExtent(
        getPanExtent(bounds, { width, height }, zoom, CLUSTER_GRAPH.panArea),
      );
  }, [store, zoom, bounds, width, height]);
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

// The three arrows of the graph, each with its words (§2: label every mark).
const LEGEND_ARROWS: { style: ArrowStyle; label: string }[] = [
  { style: "normal", label: "First visit" },
  { style: "return", label: "Return" },
  { style: "loop", label: "Loop" },
];

// One sample arrow, drawn as ClusterArrowView draws one: its style's ink, and a loop dashed.
function LegendArrow({ style }: { style: ArrowStyle }) {
  const { width, height } = GRAPH.legendLine;
  const middle = height / 2;
  const lineWidth = getArrowWidth(1);
  const { line, head } = getArrowShape(
    [
      { x: 1, y: middle },
      { x: width - 1, y: middle },
    ],
    lineWidth,
  );
  return (
    <svg
      width={width}
      height={height}
      aria-hidden
      className={classes.legendLine}
    >
      <path
        d={line}
        className={clusterClasses.arrowLine}
        data-style={style}
        strokeWidth={lineWidth}
        style={
          style === "loop"
            ? { strokeDasharray: `${3 * lineWidth} ${2 * lineWidth}` }
            : undefined
        }
      />
      <polygon
        points={head}
        className={clusterClasses.arrowHead}
        data-style={style}
      />
    </svg>
  );
}

// What the arrows mean, and that a thicker one is passed more often (the width is the count).
function Legend() {
  return (
    <Group gap="md" wrap="wrap" className={classes.legend}>
      {LEGEND_ARROWS.map(({ style, label }) => (
        <Group key={style} gap="xs" wrap="nowrap">
          <LegendArrow style={style} />
          <Text size="xs" c="dimmed">
            {label}
          </Text>
        </Group>
      ))}
      <Text size="xs" c="dimmed">
        Thicker: passed more often
      </Text>
    </Group>
  );
}

// The cluster graph (#59): the run's phases, grouped into boxes, drawn as a page of its own.
// Each step is a node; a box holds its phases and their steps when it is open. The centre AEN
// sits beside the graph (aside) and the timeline follow it. The legend spans the graph and the
// card, so their tops line up, and the card's toggle at its right end stays in one place. On
// the compact page (#47) there is no card: the row holds the page's start button, the Filter
// button and the phases' "Find again" button, and the legend sits in the Filter panel. Until
// the run has phases, the graph's place shows the search, a wait, a stop, a log in, or an error.
export default function RunGraph({
  aside,
  asideToggle,
  compact,
  runId,
  onPhases,
  pageActionSlot,
  ...props
}: RunGraphProps) {
  const { aens, centre } = props;
  const navigate = useNavigate();
  const location = useLocation();
  // The run screen's "Graph" button already asked (#64): it opens this page with
  // state.findPhases, for the run it was on, so a run chosen in the sidebar later still asks.
  const [findPhasesConfirmedFor, setFindPhasesConfirmedFor] = useState(() =>
    hasFindPhasesNote(location.state) ? runId : null,
  );
  // Forgotten once another run shows, so coming back to that run asks again.
  if (findPhasesConfirmedFor !== null && findPhasesConfirmedFor !== runId)
    setFindPhasesConfirmedFor(null);
  // Read once, then taken out of the history entry, so a reload asks again.
  useEffect(() => {
    if (!hasFindPhasesNote(location.state)) return;
    void navigate(location.pathname + location.search, {
      replace: true,
      state: null,
    });
  }, [location, navigate]);
  const phases = usePhases(runId, findPhasesConfirmedFor === runId);
  const login = useLoginState();
  const view = phases.view;
  // "Show steps", Esc, × or a click outside: the run's steps page instead (#64). replace, so
  // Back doesn't open the question again.
  const showSteps = () =>
    void navigate(withStep(runRoutePath("run", runId), centre), {
      replace: true,
    });
  // The page's analysis hears every answer of the phases (#62).
  useEffect(() => {
    onPhases?.(phases.answer);
  }, [phases.answer, onPhases]);

  // The graph is built only when the phases change, not on each poll: the key holds the
  // phases themselves, so an unchanged answer keeps the same graph.
  const phasesKey = phases.answer?.phases
    ? JSON.stringify([phases.answer.phases, phases.answer.clusters])
    : null;
  const graph = useMemo(() => {
    if (phasesKey === null) return null;
    const [phaseList, clusters] = JSON.parse(phasesKey) as [
      RunPhases["phases"],
      RunPhases["clusters"],
    ];
    return getClusterGraph({ phases: phaseList, clusters }, aens.length);
  }, [phasesKey, aens.length]);

  // The chips that are on (#51). The run page opens a new graph for each run, so they
  // start off for every run.
  const [highlight, setHighlight] = useState<Highlight>(NO_HIGHLIGHT);
  const highlightOn = isHighlightOn(highlight);
  const chipDimmed = useMemo(
    () => getDimmed(aens, highlight),
    [aens, highlight],
  );
  const stats = useMemo(() => getRunStats(aens), [aens]);
  const available = useMemo(
    () => getAvailableChips(aens, highlight),
    [aens, highlight],
  );
  // While a chip is on the task is dimmed, so every bright AEN is a step.
  const matching = chipDimmed.filter((dimmed) => !dimmed).length;

  // The phases' line for the page: a rerun's progress or failure, empty otherwise.
  const status = view.kind === "done" ? view.status : null;
  // Only a logged-in visitor can start a search, so only then the button is offered. It asks
  // first (Demir, #62): a new search runs the AI model for a while and replaces the phases,
  // their AI concerns and the verdicts given on them, which can't be brought back.
  const findAgain =
    login === "logged-in" && view.kind === "done" ? (
      <ConfirmFirst
        trigger={(ask) => (
          <Button
            {...SECONDARY_BUTTON}
            {...(compact !== null ? ROW_BUTTON : {})}
            leftSection={<IconRefresh {...MUTED_ICON} aria-hidden />}
            disabled={isSearchRunning(phases.answer)}
            onClick={ask}
          >
            {FIND_AGAIN}
          </Button>
        )}
        onConfirm={phases.findAgain}
        title={`${FIND_AGAIN}?`}
        confirmLabel={FIND_AGAIN}
      >
        The AI model reads all the run's steps again, which takes a minute or
        more. The new phases replace the current ones, with their AI concerns
        and any verdicts given on them.
      </ConfirmFirst>
    ) : null;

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
              legend={<Legend />}
            />
            {findAgain}
            <StatusLine>{status}</StatusLine>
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
            <Legend />
            <MatchCount
              highlight={highlight}
              matching={matching}
              total={stats.steps}
            />
            {/* In the flag row under "Steps" when the page gives a place for it (#64). */}
            {pageActionSlot
              ? createPortal(findAgain, pageActionSlot)
              : findAgain}
            <StatusLine>{status}</StatusLine>
          </Group>
          <Box ml="auto">{asideToggle}</Box>
        </Group>
      )}
      <Box className={classes.body}>
        {graph !== null && view.kind === "done" ? (
          <ReactFlowProvider>
            <GraphCanvas
              {...props}
              graph={graph}
              chipDimmed={chipDimmed}
              highlightOn={highlightOn}
              compact={compact !== null}
            />
          </ReactFlowProvider>
        ) : (
          <PhasesPanel
            // A done view without a graph can't happen: the phases come with their clusters.
            // It is shown as the failure the phases view gives for that case.
            view={
              view.kind === "done"
                ? { kind: "failed", text: "No phases were found" }
                : view
            }
            minHeight={props.minHeight}
            onCancel={phases.cancel}
            onShowProgress={phases.showProgress}
            onRetry={phases.retry}
            onStart={phases.start}
          />
        )}
        {/* Before a run's first phase search (#64): a search costs a minute or more of the AI
            model, so it never starts by itself. Only logged in: the view is "logged-out"
            otherwise. */}
        <ConfirmPopup
          {...FIND_PHASES_QUESTION}
          opened={view.kind === "unstarted"}
          onClose={showSteps}
          onConfirm={phases.start}
        />
        {!compact && aside}
      </Box>
    </Box>
  );
}
