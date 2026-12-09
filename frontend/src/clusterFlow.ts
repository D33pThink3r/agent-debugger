import type { Edge, Node } from "@xyflow/react";
import { getAenTitle, isTask, type Aen } from "./aens";
import type { AenNode } from "./GraphNodes";
import {
  describeSteps,
  describeStepList,
  type ArrowStyle,
  type ClusterArrow,
  type ClusterGraph,
  type ClusterInfo,
  type PhaseInfo,
} from "./clusters";
import type { ClusterLayout, Point } from "./clusterLayout";
import { KINDS } from "./stepKinds";
import { getResult, RESULT_STYLES } from "./stepResults";
import { AI_CONCERN } from "./text";
import { GRAPH } from "./theme";

// The data of a cluster box in the graph: its cluster, whether it is open, and how the chips
// (#51) see it.
export interface ClusterBoxData extends Record<string, unknown> {
  cluster: ClusterInfo;
  open: boolean;
  label: string; // accessible name: cluster.label, plus `, ${m} of ${n} steps match` while a chip is on
  chipDimmed: boolean; // a chip is on and none of its steps match
}

// The data of a phase box inside an open cluster box.
export interface PhaseBoxData extends Record<string, unknown> {
  phase: PhaseInfo;
}

// The data of an arrow between two boxes: its route, its width and style, and what it says.
export interface ClusterArrowData extends Record<string, unknown> {
  points: Point[];
  width: number;
  style: ArrowStyle;
  tooltip: string; // "Reproduce → Explore · first visit at step 13", see getArrowTooltip
  chipDimmed: boolean; // a chip is on and either end is dimmed
}

// The data of a line between two neighbouring steps in an open box.
export interface StepLineData extends Record<string, unknown> {
  chipDimmed: boolean; // either end is dimmed
}

// A cluster box, as a React Flow node.
export type ClusterBoxNode = Node<ClusterBoxData, "cluster">;

// A phase box, as a React Flow node.
export type PhaseBoxNode = Node<PhaseBoxData, "phase">;

// Any node of the cluster graph: a step (or the task), a cluster box or a phase box.
export type ClusterFlowNode = AenNode | ClusterBoxNode | PhaseBoxNode;

// An arrow between two cluster boxes, or from the task.
export type ClusterArrowEdge = Edge<ClusterArrowData, "clusterArrow">;

// A line between two neighbouring steps in an open box.
export type StepLineEdge = Edge<StepLineData, "stepLine">;

// Any edge of the cluster graph.
export type ClusterFlowEdge = ClusterArrowEdge | StepLineEdge;

// The name of an AEN for people, such as "Step 14, Command, Error" or "Task, User input": its
// title, its kind, and its result when it has one.
export function getStepLabel(aen: Aen): string {
  const parts = [getAenTitle(aen), KINDS[aen.kind].label];
  const result = getResult(aen);
  if (result !== null) parts.push(RESULT_STYLES[result].label);
  return parts.join(", ");
}

// How often a pass happened: "once", "twice", then "3 times".
function describeCount(n: number): string {
  if (n === 1) return "once";
  if (n === 2) return "twice";
  return `${n} times`;
}

// "Reproduce (steps 1–12 and 15–16) → Explore (step 13) · first visit at step 13" for a normal move. A
// box is named by its kind and its steps, since many boxes share a kind; the task by "Task".
// The passes are listed past five steps as "…, and N more" (describeStepList).
function getArrowTooltip(arrow: ClusterArrow, graph: ClusterGraph): string {
  const name = (end: number | "task"): string =>
    end === "task"
      ? "Task"
      : `${graph.clusters[end].kindLabel} (${describeSteps(graph.clusters[end].steps)})`;
  const route = `${name(arrow.from)} → ${name(arrow.to)}`;
  const at = describeStepList(arrow.at, { max: 5 });
  if (arrow.style === "normal") return `${route} · first visit at ${at}`;
  if (arrow.style === "return") {
    return `${route} · returned ${describeCount(arrow.count)}, at ${at}`;
  }
  return `${route} · loop, ${describeCount(arrow.count)}, at ${at}`;
}

// The nodes and edges of the cluster graph for React Flow, from a laid out picture. Nodes come
// parent first, since React Flow needs a parent before its children. A chip (#51) is on when
// highlightOn is true; chipDimmed says per AEN whether the chips leave it out.
export function getClusterFlow(
  layout: ClusterLayout,
  graph: ClusterGraph,
  aens: Aen[],
  chipDimmed: boolean[],
  highlightOn: boolean,
): { nodes: ClusterFlowNode[]; edges: ClusterFlowEdge[] } {
  const nodes: ClusterFlowNode[] = [];
  const edges: ClusterFlowEdge[] = [];

  // The label of a step or the task: its name, its phase, and whether the chips leave it out.
  const getNodeLabel = (index: number): string => {
    const aen = aens[index];
    let label = getStepLabel(aen);
    const phase = graph.phases[graph.phaseOf[index]];
    if (!isTask(aen) && phase) {
      label += `, in ${phase.label}`;
      // A phase with a concern says so in each of its steps' names too (§1: the words reach
      // screen readers, not only the hover).
      if (phase.concern !== null) label += `, ${AI_CONCERN}: ${phase.concern}`;
    }
    if (chipDimmed[index]) label += ", doesn't match the highlight";
    return label;
  };

  nodes.push({
    id: "0",
    type: "aen",
    position: { x: layout.task.x, y: layout.task.y },
    width: GRAPH.nodeWidth,
    height: GRAPH.nodeHeight,
    data: {
      aen: aens[0],
      index: 0,
      label: getNodeLabel(0),
      chipDimmed: chipDimmed[0],
    },
    draggable: false,
    selectable: false,
  });

  const dimmedBox = new Map<number, boolean>();
  const openBoxes = new Set<number>();

  for (const box of layout.boxes) {
    const cluster = graph.clusters[box.cluster];
    const steps = cluster.steps;
    const matching = steps.filter((index) => !chipDimmed[index]).length;
    const boxDimmed = highlightOn && matching === 0;
    dimmedBox.set(box.cluster, boxDimmed);
    const label = highlightOn
      ? `${cluster.label}, ${matching} of ${steps.length} steps match`
      : cluster.label;

    nodes.push({
      id: `c${box.cluster}`,
      type: "cluster",
      position: { x: box.x, y: box.y },
      width: box.width,
      height: box.height,
      data: {
        cluster,
        open: box.open !== null,
        label,
        chipDimmed: boxDimmed,
      },
      draggable: false,
      selectable: false,
    });

    const open = box.open;
    if (open === null) continue;
    openBoxes.add(box.cluster);
    const parentId = `c${box.cluster}`;

    for (const phaseBox of open.phaseBoxes) {
      nodes.push({
        id: `p${phaseBox.phase}`,
        type: "phase",
        parentId,
        position: { x: phaseBox.x, y: phaseBox.y },
        width: phaseBox.width,
        height: phaseBox.height,
        data: { phase: graph.phases[phaseBox.phase] },
        draggable: false,
        selectable: false,
      });
    }

    for (const step of open.steps) {
      nodes.push({
        id: String(step.index),
        type: "aen",
        parentId,
        position: { x: step.x, y: step.y },
        width: GRAPH.nodeWidth,
        height: GRAPH.nodeHeight,
        data: {
          aen: aens[step.index],
          index: step.index,
          label: getNodeLabel(step.index),
          chipDimmed: chipDimmed[step.index],
        },
        draggable: false,
        selectable: false,
      });
    }
  }

  // Whether one end of an arrow is dimmed: the task counts as dimmed while a chip is on.
  const endDimmed = (from: number | "task"): boolean =>
    from === "task" ? highlightOn : dimmedBox.get(from) === true;

  for (const route of layout.arrows) {
    const { arrow } = route;
    edges.push({
      id: arrow.id,
      type: "clusterArrow",
      source: arrow.from === "task" ? "0" : `c${arrow.from}`,
      target: `c${arrow.to}`,
      data: {
        points: route.points,
        width: route.width,
        style: arrow.style,
        tooltip: getArrowTooltip(arrow, graph),
        chipDimmed:
          highlightOn && (endDimmed(arrow.from) || endDimmed(arrow.to)),
      },
    });
  }

  for (let i = 1; i <= aens.length - 2; i++) {
    const cluster = graph.clusterOf[i];
    if (cluster !== graph.clusterOf[i + 1] || !openBoxes.has(cluster)) continue;
    edges.push({
      id: `line-${i}`,
      type: "stepLine",
      source: String(i),
      target: String(i + 1),
      data: { chipDimmed: chipDimmed[i] || chipDimmed[i + 1] },
    });
  }

  return { nodes, edges };
}
