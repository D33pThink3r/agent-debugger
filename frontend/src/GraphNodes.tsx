// The graph's nodes and what they share: the spotlight (the centre and the hovered AEN), the
// graph's context, and the step node. Its own module so the cluster graph (#59) can reuse them.
import {
  createContext,
  use,
  useEffect,
  useRef,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { Group, Text } from "@mantine/core";
import { clamp } from "@mantine/hooks";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { getAenTitle, type Aen } from "./aens";
import { KINDS } from "./stepKinds";
import { getResult, RESULT_STYLES } from "./stepResults";
import { createStore, useStoreSelector, type Store } from "./store";
import {
  CARD_BORDER,
  CARD_ICON,
  GRAPH,
  HAIRLINE_INK,
  MUTED_COLOR,
  WEIGHT,
} from "./theme";
import classes from "./RunGraph.module.css";

export interface AenNodeData extends Record<string, unknown> {
  aen: Aen;
  index: number;
  label: string; // what screen readers hear
  chipDimmed: boolean; // left out by the chips (#51)
}

export type AenNode = Node<AenNodeData, "aen">;

// The centre AEN and the hovered one, which change on every step and on every move of the
// pointer over the timeline. Each node and edge reads only whether it is one of them, so a
// change re-renders only what it touches, not the whole run (§4 browser performance: a run of
// hundreds of steps lagged on every hover).
export interface Spotlight {
  centre: number;
  hovered: number | null;
}

export type SpotlightStore = Store<Spotlight>;

export function createSpotlight(initial: Spotlight): SpotlightStore {
  return createStore(
    initial,
    (a, b) => a.centre === b.centre && a.hovered === b.hovered,
  );
}

// Whether the spotlight is on this node or edge in some way. A yes or no, so it re-renders
// only when the answer changes.
export function useSpotlightIs(
  store: SpotlightStore,
  test: (spotlight: Spotlight) => boolean,
): boolean {
  return useStoreSelector(store, test);
}

// What every node needs but no node owns: the centre and the hovered AEN (spotlight), and
// what a node can do to them. Everything but the spotlight stays the same object, so a new
// step doesn't re-render every node through it.
export interface GraphState {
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
  // Per AEN, the id of its cluster (#59), -1 for the task. Empty on the graph without clusters.
  clusterOf: number[];
  // Opens or closes a cluster's box (#59), as a click on the box does.
  onToggle: (cluster: number) => void;
}

export const GraphContext = createContext<GraphState | null>(null);

export function useGraph(): GraphState {
  const graph = use(GraphContext);
  if (graph === null) throw new Error("A graph node needs its GraphCanvas");
  return graph;
}

// The keys that move the centre from a node (§1 keyboard), as the timeline's playhead does.
export function getKeyTarget(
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

// Moves the centre with a key from getKeyTarget, from the AEN `from`: a step passes its own
// index, a box the centre. Does nothing for any other key, so the caller handles it.
export function moveCentreByKey(
  event: KeyboardEvent,
  graph: GraphState,
  from: number,
): void {
  const target = getKeyTarget(event.key, from, graph.total);
  if (target === null) return;
  event.preventDefault();
  event.stopPropagation();
  const next = clamp(target, 0, graph.total - 1);
  if (next !== graph.spotlight.get().centre) {
    graph.focusNext.current = true;
    graph.onSelect(next);
  }
}

// A browser scrolls a focused element into view inside React Flow's own boxes, which only
// the graph's pan should move. This puts them back, from the node up to the frame.
export function undoFocusScroll(event: FocusEvent<HTMLElement>) {
  let element: HTMLElement | null = event.currentTarget;
  while (element && !element.classList.contains(classes.graph)) {
    element.scrollTop = 0;
    element.scrollLeft = 0;
    element = element.parentElement;
  }
}

export function AenNodeView({ data }: NodeProps<AenNode>) {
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
  const dimmed = data.chipDimmed;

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
    // Escape on a step of an open cluster closes its box (#59); the box then takes the focus.
    const cluster = graph.clusterOf[index] ?? -1;
    if (event.key === "Escape" && cluster >= 0) {
      event.preventDefault();
      graph.focusNext.current = true;
      graph.onToggle(cluster);
      return;
    }
    moveCentreByKey(event, graph, index);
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
          // A press on another node focuses it first; revealing the old centre then would pan
          // away from the pointer. Only Tab landing on the centre needs it.
          if (isCentre) graph.revealCentre();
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
