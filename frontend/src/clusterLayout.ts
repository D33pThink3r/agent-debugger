import ELK, {
  type ElkExtendedEdge,
  type ElkNode,
} from "elkjs/lib/elk.bundled.js";
import {
  type ClusterArrow,
  type ClusterGraph,
  type ClusterInfo,
} from "./clusters";
import { countLines } from "./textLines";
import { CLUSTER_GRAPH, GRAPH } from "./theme";

// The layout engine. One instance is enough for the whole page.
const elk = new ELK();

// A point on the graph's canvas, in px.
export interface Point {
  x: number;
  y: number;
}

// A box on the canvas: its top left corner and its size, in px.
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

// What an open cluster box holds: one box per phase, and a position for each of its steps.
// All positions are relative to the cluster box's top left corner, in px.
export interface OpenBox {
  width: number;
  height: number;
  // One box per phase, with the phase's index from 0.
  phaseBoxes: (Rect & { phase: number })[];
  // One position per step. `index` is the step's AEN index, so it is the step's number.
  steps: { index: number; x: number; y: number }[];
}

// Where one arrow runs: its points go from the source box to the target box, already moved
// into the arrow's own track, so arrows between the same two boxes don't overlap.
export interface ArrowRoute {
  arrow: ClusterArrow;
  points: Point[];
  width: number;
}

// The whole picture: the task, every cluster box, and every arrow, in px.
export interface ClusterLayout {
  task: Rect;
  // One per cluster, in cluster id order. `open` is set when the box is open.
  boxes: (Rect & { cluster: number; open: OpenBox | null })[];
  // In the same order as the graph's arrows.
  arrows: ArrowRoute[];
  // The area the picture takes up, from its top left corner.
  bounds: Rect;
}

// The height of a phase's concern sentence, in px, in a phase box `width` px wide. The sentence
// wraps to as many lines as the text width needs, then leaves the clearance under them. A
// phase with no concern has no line, so 0.
export function concernHeight(concern: string | null, width: number): number {
  if (concern === null) return 0;
  const { fontPx, charPx, linePx, pad, clearance } = CLUSTER_GRAPH.concern;
  // Measured in the page's font (textLines.ts).
  const lines = countLines(concern, fontPx, width - pad * 2, charPx);
  return lines * linePx + clearance;
}

// The height of an open cluster box's header, in px, in a box `width` px wide: its heading and
// files, its summary's lines (one or two, as many as the width needs), the notes row when the
// box has returns, loops or a concern, and a gap before the first phase box. The header is as
// tall as its content, so a short header leaves no empty band (#62).
export function openHeaderHeight(
  cluster: Pick<ClusterInfo, "summary" | "returns" | "loops" | "concerns">,
  width: number,
): number {
  const { top, fontPx, charPx, linePx, inset, notes, gap } =
    CLUSTER_GRAPH.header;
  // Measured in the page's font (textLines.ts), clamped to two lines.
  const lines = Math.min(
    2,
    countLines(cluster.summary, fontPx, width - inset, charPx),
  );
  const hasNotes =
    cluster.returns > 0 || cluster.loops > 0 || cluster.concerns.length > 0;
  return top + lines * linePx + (hasNotes ? notes : 0) + gap;
}

// The height of one phase box in an open cluster box, in px: its heading, its concern's
// lines when it has a concern (`concernPx`, from concernHeight), its rows of steps, and the
// padding under them.
function phaseHeight(steps: number, cols: number, concernPx: number): number {
  const { phaseHeader, pad, stepGap } = CLUSTER_GRAPH;
  const { nodeHeight } = GRAPH;
  const rows = Math.ceil(steps / cols);
  return (
    phaseHeader +
    concernPx +
    rows * nodeHeight +
    Math.max(rows - 1, 0) * stepGap +
    pad
  );
}

// The open box of one cluster: its phases stacked under its closed content, each with its
// steps in a grid in run order, and the box as big as they need.
// Phases of one cluster all share one width, so the box looks tidy.
export function getOpenBox(cluster: ClusterInfo, graph: ClusterGraph): OpenBox {
  const { boxWidth, pad, phaseGap, columns, stepGap, phaseHeader } =
    CLUSTER_GRAPH;
  const { nodeWidth, nodeHeight } = GRAPH;

  const phases = cluster.phases.map((index) => graph.phases[index]);
  // Never more columns than the widest phase has steps, so a small phase isn't wider than it
  // needs to be. At least one, so an empty cluster still has a width.
  const widest = Math.max(0, ...phases.map((phase) => phase.steps.length));
  const cols = Math.max(1, Math.min(columns, widest));
  const phaseWidth = pad * 2 + cols * nodeWidth + (cols - 1) * stepGap;
  const width = Math.max(boxWidth, pad * 2 + phaseWidth);
  // The closed content sits on top, as tall as it is at this width.
  const header = openHeaderHeight(cluster, width);

  const phaseBoxes: OpenBox["phaseBoxes"] = [];
  const steps: OpenBox["steps"] = [];
  let stacked = 0;
  phases.forEach((phase, k) => {
    // Every phase box is phaseWidth wide, so a sentence wraps the same way it shows.
    const sentence = concernHeight(phase.concern, phaseWidth);
    const height = phaseHeight(phase.steps.length, cols, sentence);
    const y = header + stacked + k * phaseGap;
    // A phase with a concern has its sentence's lines under the heading, so its steps sit lower.
    const stepsTop = y + phaseHeader + sentence;
    phaseBoxes.push({
      phase: phase.index,
      x: pad,
      y,
      width: phaseWidth,
      height,
    });
    phase.steps.forEach((index, j) => {
      steps.push({
        index,
        x: pad + pad + (j % cols) * (nodeWidth + stepGap),
        y: stepsTop + Math.floor(j / cols) * (nodeHeight + stepGap),
      });
    });
    stacked += height;
  });

  const bottom =
    phaseBoxes.length > 0
      ? phaseBoxes[phaseBoxes.length - 1].y +
        phaseBoxes[phaseBoxes.length - 1].height
      : header;
  return {
    width,
    height: bottom + pad,
    phaseBoxes,
    steps,
  };
}

// How wide an arrow is, in px, from how many times the run passes along it: a little wider
// with each pass, up to a most.
export function getArrowWidth(count: number): number {
  const { min, max, perRoot } = CLUSTER_GRAPH.arrow;
  return Math.min(max, min + perRoot * Math.sqrt(Math.max(count - 1, 0)));
}

// The curve from ELK's sections as a polyline. The bend points and the end come in groups
// of three (two control points, then the end of one cubic Bézier curve), so each group is
// sampled into `samples` straight pieces. Not whole groups: the points are returned as they
// are, joined by straight lines.
export function getSplinePoints(
  start: Point,
  bendPoints: Point[],
  end: Point,
  samples = 16,
): Point[] {
  const rest = [...bendPoints, end];
  if (rest.length % 3 !== 0) return [start, ...bendPoints, end];

  const points: Point[] = [start];
  let from = start;
  for (let group = 0; group < rest.length; group += 3) {
    const [c1, c2, to] = [rest[group], rest[group + 1], rest[group + 2]];
    for (let i = 1; i <= samples; i++) {
      const t = i / samples;
      const u = 1 - t;
      const a = u * u * u;
      const b = 3 * u * u * t;
      const c = 3 * u * t * t;
      const d = t * t * t;
      points.push({
        x: a * from.x + b * c1.x + c * c2.x + d * to.x,
        y: a * from.y + b * c1.y + c * c2.y + d * to.y,
      });
    }
    from = to;
  }
  return points;
}

// The line moved sideways by `offset` px, to the left of its direction for a positive
// offset (in screen coordinates, y goes down). At a bend, the two segments' normals are
// averaged so the line stays `offset` away from both segments.
export function offsetPolyline(points: Point[], offset: number): Point[] {
  if (points.length < 2) return points.map((p) => ({ ...p }));

  // The unit normal of each segment: its direction turned by +90°.
  const normals: Point[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const dx = points[i + 1].x - points[i].x;
    const dy = points[i + 1].y - points[i].y;
    const len = Math.hypot(dx, dy) || 1;
    normals.push({ x: -dy / len, y: dx / len });
  }

  return points.map((point, i) => {
    let normal: Point;
    if (i === 0) {
      normal = normals[0];
    } else if (i === points.length - 1) {
      normal = normals[normals.length - 1];
    } else {
      // The average of two normals, scaled so the offset stays the same distance from both
      // segments. The scale is capped, so a sharp turn doesn't throw the line far away.
      const a = normals[i - 1];
      const b = normals[i];
      const scale = 1 / Math.max(1 + a.x * b.x + a.y * b.y, 0.5);
      normal = { x: (a.x + b.x) * scale, y: (a.y + b.y) * scale };
    }
    return {
      x: point.x + offset * normal.x,
      y: point.y + offset * normal.y,
    };
  });
}

// The SVG for one arrow: the line, which stops short of the end where the head begins, and the
// head, a triangle with its tip at the end. Numbers are rounded to 0.1 px.
export function getArrowShape(
  points: Point[],
  width: number,
): { line: string; head: string } {
  const { length, halfWidth, least } = CLUSTER_GRAPH.head;
  if (points.length < 2) return { line: "", head: "" };

  const headLength = Math.max(least, length * width);
  const half = Math.max(least * 0.6, halfWidth * width);
  const end = points[points.length - 1];
  const before = points[points.length - 2];
  const segment = Math.hypot(end.x - before.x, end.y - before.y) || 1;
  const ux = (end.x - before.x) / segment;
  const uy = (end.y - before.y) / segment;
  // The head's base: headLength back from the tip, along the last segment.
  const base = { x: end.x - ux * headLength, y: end.y - uy * headLength };
  const nx = -uy;
  const ny = ux;

  // The line stops at the base. A last segment too short for the head ends at its start.
  const kept = points.slice(0, -1);
  if (segment >= headLength) kept.push(base);
  const round = (n: number) => Math.round(n * 10) / 10;
  const line = kept
    .map((p, i) => `${i === 0 ? "M" : "L"} ${round(p.x)} ${round(p.y)}`)
    .join(" ");
  const corners = [
    `${round(base.x + nx * half)},${round(base.y + ny * half)}`,
    `${round(base.x - nx * half)},${round(base.y - ny * half)}`,
  ];
  const head = [`${round(end.x)},${round(end.y)}`, ...corners].join(" ");
  return { line, head };
}

// A box's name in an ELK edge: the task, or the cluster's own node.
type End = number | "task";

// The ELK node id of one end of an arrow.
function nodeId(end: End): string {
  return end === "task" ? "task" : `c${end}`;
}

// The same key for two ends in either order, so an arrow and its return share one key.
function pairKey(a: End, b: End): string {
  return [String(a), String(b)].sort().join("|");
}

// The task and every cluster box at their closed size, as ELK places them, left to right. Only
// the positions are kept: the arrows are routed by routeArrows.
export interface BasePositions {
  task: Rect;
  boxes: (Rect & { cluster: number })[];
}

// The positions after some boxes are opened: each box has its size and its open box, or null.
export interface ExpandedPositions extends BasePositions {
  boxes: (Rect & { cluster: number; open: OpenBox | null })[];
}

// How far an arrow's curve dips under the boxes it passes, and how much deeper each nested
// arc goes, in px.
const ARC_CLEARANCE = 40;
const ARC_STEP = 28;
// The least length of the first handle of a forward arrow, in px.
const FORWARD_HANDLE = 40;
// The least distance from a route end to the corner of its box's side, in px (#59 ports).
const PORT_MARGIN = 12;
// The order value of an arc's side leg on its side: past every other end, so it sits low (#59).
const LOW_ON_SIDE = 1e15;
// How far a route keeps from a box it would otherwise cross, in px (#59).
const ROUTE_CLEARANCE = 8;
// How far a channel runs beyond the edge of the boxes it goes round, in px, and the most times
// the channel is moved outward to find one that is clear (#59).
const CHANNEL_MARGIN = 24;
const CHANNEL_TRIES = 4;

// The pairs of ends: one per unordered pair, in the direction of the pair's first arrow, with
// all its arrows in graph order.
function groupPairs(graph: ClusterGraph): {
  source: End;
  target: End;
  arrows: ClusterArrow[];
}[] {
  const pairs = new Map<
    string,
    { source: End; target: End; arrows: ClusterArrow[] }
  >();
  for (const arrowInfo of graph.arrows) {
    const key = pairKey(arrowInfo.from, arrowInfo.to);
    const pair = pairs.get(key);
    if (pair) {
      pair.arrows.push(arrowInfo);
    } else {
      pairs.set(key, {
        source: arrowInfo.from,
        target: arrowInfo.to,
        arrows: [arrowInfo],
      });
    }
  }
  return [...pairs.values()];
}

// The rect of a placed node by its ELK id.
function placedRect(result: ElkNode, id: string): Rect {
  const node = result.children?.find((child) => child.id === id);
  return {
    x: node?.x ?? 0,
    y: node?.y ?? 0,
    width: node?.width ?? 0,
    height: node?.height ?? 0,
  };
}

// Places the task and every cluster box, all closed, from left to right. The same graph always
// gives the same positions.
export async function layoutOverview(
  graph: ClusterGraph,
): Promise<BasePositions> {
  const { boxWidth, boxHeight, spacing, arrow } = CLUSTER_GRAPH;

  const root: ElkNode = {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "RIGHT",
      "elk.edgeRouting": "SPLINES",
      "elk.randomSeed": "1",
      "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
      "elk.spacing.nodeNode": String(spacing.node),
      "elk.layered.spacing.nodeNodeBetweenLayers": String(spacing.layer),
      "elk.spacing.edgeNode": String(arrow.max * 2),
      "elk.spacing.edgeEdge": String(arrow.max * 2),
    },
    children: [
      { id: "task", width: GRAPH.nodeWidth, height: GRAPH.nodeHeight },
      ...graph.clusters.map((cluster) => ({
        id: `c${cluster.id}`,
        width: boxWidth,
        height: boxHeight,
      })),
    ],
    edges: groupPairs(graph).map((pair, i): ElkExtendedEdge => ({
      id: `p${i}`,
      sources: [nodeId(pair.source)],
      targets: [nodeId(pair.target)],
    })),
  };

  const result = await elk.layout(root);
  return {
    task: placedRect(result, "task"),
    boxes: graph.clusters.map((cluster) => ({
      ...placedRect(result, `c${cluster.id}`),
      cluster: cluster.id,
    })),
  };
}

// Opens the boxes in `open` in place, without running ELK again: an open box keeps its centre
// line, the boxes to its right slide right by its extra width, and the boxes in its column move
// apart by half its extra height each way. Every shift is worked out from the base positions, so
// the result does not depend on the order of `open`.
export function expandPositions(
  base: BasePositions,
  graph: ClusterGraph,
  open: ReadonlySet<number>,
): ExpandedPositions {
  // Sorted by cluster, so the sums below always add in the same order.
  const opened = base.boxes
    .filter((box) => open.has(box.cluster))
    .sort((a, b) => a.cluster - b.cluster)
    .map((box) => {
      const cluster = graph.clusters.find((c) => c.id === box.cluster)!;
      const openBox = getOpenBox(cluster, graph);
      return {
        base: box,
        open: openBox,
        dx: openBox.width - box.width,
        dy: openBox.height - box.height,
      };
    });

  const centreY = (rect: Rect) => rect.y + rect.height / 2;
  const overlapsInX = (a: Rect, b: Rect) =>
    a.x < b.x + b.width && b.x < a.x + a.width;

  // The horizontal shift of a rect: every open box wholly to its left adds its extra width.
  const shiftX = (rect: Rect): number => {
    let shift = 0;
    for (const o of opened) {
      if (o.base.x + o.base.width <= rect.x) shift += o.dx;
    }
    return shift;
  };

  // The vertical shift of a rect in an open box's column: half the extra height, away from the
  // open box's centre line. `self` is the cluster id, or null for the task: an open box does
  // not move itself.
  const shiftY = (rect: Rect, self: number | null): number => {
    let shift = 0;
    for (const o of opened) {
      if (o.base.cluster === self || !overlapsInX(rect, o.base)) continue;
      shift += centreY(rect) < centreY(o.base) ? -o.dy / 2 : o.dy / 2;
    }
    return shift;
  };

  const task = base.task;
  const openByCluster = new Map(opened.map((o) => [o.base.cluster, o.open]));

  return {
    task: {
      x: task.x + shiftX(task),
      y: task.y + shiftY(task, null),
      width: task.width,
      height: task.height,
    },
    boxes: base.boxes.map((box) => {
      const openBox = openByCluster.get(box.cluster) ?? null;
      const x = box.x + shiftX(box);
      if (openBox === null) {
        return {
          cluster: box.cluster,
          x,
          y: box.y + shiftY(box, box.cluster),
          width: box.width,
          height: box.height,
          open: null,
        };
      }
      // An open box keeps its centre line, so its top moves up by half its new height.
      return {
        cluster: box.cluster,
        x,
        y: centreY(box) - openBox.height / 2 + shiftY(box, box.cluster),
        width: openBox.width,
        height: openBox.height,
        open: openBox,
      };
    }),
  };
}

// How the forward routes were cleared of the boxes in their way (#59): how many needed a channel,
// the most tries any one took, and how many were still touching a box after the last try.
export interface RouteDetail {
  arrows: ArrowRoute[];
  channels: number;
  maxTries: number;
  unresolved: number;
  // How many arcs have a leg from a side, because a box is under the end (#59), and how many legs.
  sideArcs: number;
  sideLegs: number;
}

// One end of a route on one side of a box. `other` is where the route's other end is, along this
// side: its y on a left or right side, its x on the bottom. `normal` is whether the route's first
// arrow is of the normal style.
interface SideEnd {
  pair: number;
  role: "start" | "end";
  other: number;
  thickness: number;
  normal: boolean;
}

// A side of a box: the stretch [lo, hi] along it, its middle, and the route ends on it.
interface Side {
  lo: number;
  hi: number;
  mid: number;
  ends: SideEnd[];
}

// Spreads the route ends on one side (#59 ports). The normal end nearest the middle takes the
// middle slot, the others go above or below it in the order of their other ends. With no normal
// end the group is centred on the middle. Neighbouring slots are apart by half of each route's
// thickness plus three arrow gaps. Slots stay PORT_MARGIN px from the side's corners: the group
// moves to fit, and if it is too long for the side its spacing shrinks evenly. One coordinate
// per end, in the order given.
function spreadSlots(side: Side): number[] {
  const { ends, lo, hi, mid } = side;
  if (ends.length === 0) return [];
  const gap = CLUSTER_GRAPH.arrow.gap * 3;

  // The ends by their other end's coordinate, in the order given for ties.
  const order = ends
    .map((_, i) => i)
    .sort((a, b) => ends[a].other - ends[b].other || a - b);
  const normals = order.filter((i) => ends[i].normal);
  const anchor =
    normals.length > 0
      ? normals.reduce((best, i) =>
          Math.abs(ends[i].other - mid) < Math.abs(ends[best].other - mid)
            ? i
            : best,
        )
      : null;

  // The spacing from the first end on, before the group is placed.
  const packed = new Array<number>(ends.length).fill(0);
  order.slice(1).forEach((i, n) => {
    const prev = order[n];
    packed[i] =
      packed[prev] + ends[prev].thickness / 2 + ends[i].thickness / 2 + gap;
  });
  const shift =
    anchor !== null
      ? mid - packed[anchor]
      : mid - (packed[order[0]] + packed[order[order.length - 1]]) / 2;
  let slots = packed.map((p) => p + shift);

  const low = lo + PORT_MARGIN;
  const high = hi - PORT_MARGIN;
  const top = Math.min(...slots);
  const bottom = Math.max(...slots);
  if (bottom > top && bottom - top > high - low) {
    const scale = (high - low) / (bottom - top);
    const centre = (top + bottom) / 2;
    const target = (low + high) / 2;
    slots = slots.map((s) => target + (s - centre) * scale);
  } else if (top < low) {
    slots = slots.map((s) => s + (low - top));
  } else if (bottom > high) {
    slots = slots.map((s) => s - (bottom - high));
  }
  return slots;
}

// A straight line from a to b, as a list of points, in the same form as getSplinePoints.
function straightPoints(a: Point, b: Point): Point[] {
  return getSplinePoints(
    a,
    [
      { x: a.x + (b.x - a.x) / 3, y: a.y + (b.y - a.y) / 3 },
      { x: a.x + (2 * (b.x - a.x)) / 3, y: a.y + (2 * (b.y - a.y)) / 3 },
    ],
    b,
  );
}

// The S-curve from start to end, its handles as long as FORWARD_HANDLE or half the span.
function sCurvePoints(start: Point, end: Point): Point[] {
  const handle = Math.max(FORWARD_HANDLE, Math.abs(end.x - start.x) / 2);
  return getSplinePoints(
    start,
    [
      { x: start.x + handle, y: start.y },
      { x: end.x - handle, y: end.y },
    ],
    end,
  );
}

// The under-arc from start down to `depth`, along the depth to above end, and up to end (#59). The
// legs are straight down from each end, so the arc stays clear of the boxes in its span: a curve
// with both handles at the depth dips into the corners of the boxes under it.
function arcPoints(startLeg: Point[], endLeg: Point[]): Point[] {
  const down = startLeg[startLeg.length - 1];
  const up = endLeg[endLeg.length - 1];
  return [
    ...startLeg,
    ...straightPoints(down, up).slice(1),
    ...[...endLeg].reverse().slice(1),
  ];
}

// One leg of an arc, from its end on a box to the arc's depth. From a bottom it goes straight
// down. From a side it goes out to the turn x, the gap beside the box, and turns down there in
// one short cubic, so it passes no box in its column (#59).
function arcLeg(end: Point, depth: number, turn: number | null): Point[] {
  if (turn === null) return straightPoints(end, { x: end.x, y: depth });
  const corner = { x: turn, y: depth };
  return getSplinePoints(
    end,
    [
      { x: turn, y: end.y },
      { x: turn, y: depth - (depth - end.y) / 3 },
    ],
    corner,
  );
}

// The x of a box's left or right edge.
function edgeX(rect: Rect, side: "left" | "right"): number {
  return side === "left" ? rect.x : rect.x + rect.width;
}

// The x a side leg turns down at: the gap beside the box, CHANNEL_MARGIN out, or the midpoint of
// the gap to the nearest box beyond that side if it is nearer the box (#59).
function turnX(rect: Rect, side: "left" | "right", rects: Rect[]): number {
  if (side === "left") {
    const edges = rects
      .filter((r) => r.x + r.width <= rect.x)
      .map((r) => r.x + r.width);
    const near = edges.length > 0 ? Math.max(...edges) : -Infinity;
    return Math.max(rect.x - CHANNEL_MARGIN, (rect.x + near) / 2);
  }
  const right = rect.x + rect.width;
  const edges = rects.filter((r) => r.x >= right).map((r) => r.x);
  const near = edges.length > 0 ? Math.min(...edges) : Infinity;
  return Math.min(right + CHANNEL_MARGIN, (right + near) / 2);
}

// Whether any sampled point lies inside the rect grown by ROUTE_CLEARANCE on every side.
function touchesRect(points: Point[], rect: Rect): boolean {
  return points.some(
    (p) =>
      p.x >= rect.x - ROUTE_CLEARANCE &&
      p.x <= rect.x + rect.width + ROUTE_CLEARANCE &&
      p.y >= rect.y - ROUTE_CLEARANCE &&
      p.y <= rect.y + rect.height + ROUTE_CLEARANCE,
  );
}

interface ForwardRoute {
  points: Point[];
  // Whether the route goes round the boxes through a channel, and how many tries that took.
  channel: boolean;
  tries: number;
  // Whether the last try still touched a box.
  unresolved: boolean;
}

// The points of a forward route from start to end, clear of the other boxes (#59). The plain
// S-curve is used when it clears them all. Otherwise a channel line runs just above or below the
// boxes in the way, at CHANNEL_MARGIN beyond their edges, the one nearer the ends' average y. The
// route goes into the channel before the first blocking box and out after the last one. If the
// channel still touches a box between the ends, those boxes join the blocking set and the channel
// moves further out, up to CHANNEL_TRIES times.
function routeForward(start: Point, end: Point, others: Rect[]): ForwardRoute {
  const plain = sCurvePoints(start, end);
  const blocking = new Set(others.filter((rect) => touchesRect(plain, rect)));
  if (blocking.size === 0) {
    return { points: plain, channel: false, tries: 0, unresolved: false };
  }

  // Only the boxes whose x range lies between the ends can block the channel.
  const between = others.filter(
    (rect) => rect.x < end.x && rect.x + rect.width > start.x,
  );
  const middle = (start.y + end.y) / 2;
  for (let tries = 1; ; tries++) {
    const list = [...blocking];
    const top = Math.min(...list.map((rect) => rect.y));
    const bottom = Math.max(...list.map((rect) => rect.y + rect.height));
    const above = top - CHANNEL_MARGIN;
    const below = bottom + CHANNEL_MARGIN;
    const channelY =
      Math.abs(above - middle) <= Math.abs(below - middle) ? above : below;
    const crossing = between.filter(
      (rect) =>
        channelY >= rect.y - ROUTE_CLEARANCE &&
        channelY <= rect.y + rect.height + ROUTE_CLEARANCE,
    );
    const unresolved = crossing.length > 0 && tries === CHANNEL_TRIES;
    if (crossing.length === 0 || unresolved) {
      const xa = Math.min(...list.map((rect) => rect.x)) - CHANNEL_MARGIN;
      const xb =
        Math.max(...list.map((rect) => rect.x + rect.width)) + CHANNEL_MARGIN;
      const into = { x: xa, y: channelY };
      const out = { x: xb, y: channelY };
      // Each piece starts where the one before it ends, so the joints are dropped.
      return {
        points: [
          ...sCurvePoints(start, into),
          ...straightPoints(into, out).slice(1),
          ...sCurvePoints(out, end).slice(1),
        ],
        channel: true,
        tries,
        unresolved,
      };
    }
    crossing.forEach((rect) => blocking.add(rect));
  }
}

// Routes every arrow over the positions, with how the forward routes were cleared (#59). Forward
// arrows (the target is wholly right of the source) are S-curves from the source's right side to
// the target's left side, and a forward route that would cross a box goes round it through a
// channel. Any other arrow is an arc under the row, deeper than the boxes it passes, and nested
// arcs are kept apart. The ends are spread along each side of a box (ports). Arrows between the
// same two boxes get their own tracks.
export function routeArrowsDetailed(
  positions: BasePositions,
  graph: ClusterGraph,
): RouteDetail {
  const { arrow } = CLUSTER_GRAPH;
  const rectOf = (end: End): Rect =>
    end === "task"
      ? positions.task
      : positions.boxes.find((box) => box.cluster === end)!;
  // Every box and the task, with its end, so a route can leave out its own two ends.
  const obstacles: { end: End; rect: Rect }[] = [
    { end: "task", rect: positions.task },
    ...positions.boxes.map((box) => ({ end: box.cluster, rect: box })),
  ];
  const centreX = (rect: Rect) => rect.x + rect.width / 2;
  const centreY = (rect: Rect) => rect.y + rect.height / 2;

  const pairs = groupPairs(graph).map((pair) => {
    const from = rectOf(pair.source);
    const to = rectOf(pair.target);
    const forward = to.x >= from.x + from.width;
    const fromMid = from.x + from.width / 2;
    const toMid = to.x + to.width / 2;
    const widths = pair.arrows.map((a) => getArrowWidth(a.count));
    const thickness =
      widths.reduce((sum, w) => sum + w, 0) +
      arrow.gap * (pair.arrows.length - 1);
    return {
      ...pair,
      from,
      to,
      forward,
      widths,
      thickness,
      normal: pair.arrows[0].style === "normal",
      lo: Math.min(fromMid, toMid),
      hi: Math.max(fromMid, toMid),
    };
  });

  // Whether a box has another box or the task under it in its own column (#59).
  const isBlockedBelow = (own: Rect, ownEnd: End): boolean =>
    obstacles.some(
      (o) =>
        o.end !== ownEnd &&
        o.rect.x < own.x + own.width &&
        o.rect.x + o.rect.width > own.x &&
        o.rect.y >= own.y + own.height,
    );
  // The arc ends that leave from a side, by `${pair}-${role}`: the side and the box.
  const sideLegOf = new Map<string, { side: "left" | "right"; rect: Rect }>();

  // The route ends on each side of each box. A forward route starts on its source's right side
  // and ends on its target's left; an arc starts and ends on the bottoms, or on a side when a box
  // is under it.
  const sides = new Map<string, Side>();
  const sideOf = (key: string, lo: number, hi: number): Side => {
    let side = sides.get(key);
    if (!side) {
      side = { lo, hi, mid: (lo + hi) / 2, ends: [] };
      sides.set(key, side);
    }
    return side;
  };
  pairs.forEach((pair, i) => {
    const { from, to } = pair;
    const end = (role: SideEnd["role"], other: number): SideEnd => ({
      pair: i,
      role,
      other,
      thickness: pair.thickness,
      normal: pair.normal,
    });
    if (pair.forward) {
      sideOf(
        `${String(pair.source)}-right`,
        from.y,
        from.y + from.height,
      ).ends.push(end("start", centreY(to)));
      sideOf(`${String(pair.target)}-left`, to.y, to.y + to.height).ends.push(
        end("end", centreY(from)),
      );
    } else {
      // An end with a box under it in its column leaves from the side facing the other end (#59),
      // low on that side, so its leg doesn't drop through the box.
      const attach = (
        role: SideEnd["role"],
        own: Rect,
        ownEnd: End,
        other: Rect,
      ) => {
        if (!isBlockedBelow(own, ownEnd)) {
          sideOf(
            `${String(ownEnd)}-bottom`,
            own.x,
            own.x + own.width,
          ).ends.push(end(role, centreX(other)));
          return;
        }
        const side = centreX(other) < centreX(own) ? "left" : "right";
        sideLegOf.set(`${i}-${role}`, { side, rect: own });
        sideOf(
          `${String(ownEnd)}-${side}`,
          own.y,
          own.y + own.height,
        ).ends.push(end(role, LOW_ON_SIDE));
      };
      attach("start", from, pair.source, to);
      attach("end", to, pair.target, from);
    }
  });
  const slotOf = new Map<string, number>();
  for (const side of sides.values()) {
    const slots = spreadSlots(side);
    side.ends.forEach((e, n) => slotOf.set(`${e.pair}-${e.role}`, slots[n]));
  }

  const stats = {
    channels: 0,
    maxTries: 0,
    unresolved: 0,
    sideArcs: 0,
    sideLegs: 0,
  };
  const rects = obstacles.map((o) => o.rect);
  const routeOfPair = new Map<number, Point[]>();
  const arcs = pairs.filter((pair) => !pair.forward);
  pairs.forEach((pair, i) => {
    const { from, to } = pair;
    if (pair.forward) {
      const start = { x: from.x + from.width, y: slotOf.get(`${i}-start`)! };
      const end = { x: to.x, y: slotOf.get(`${i}-end`)! };
      const others = obstacles
        .filter((o) => o.end !== pair.source && o.end !== pair.target)
        .map((o) => o.rect);
      const route = routeForward(start, end, others);
      if (route.channel) {
        stats.channels++;
        stats.maxTries = Math.max(stats.maxTries, route.tries);
      }
      if (route.unresolved) stats.unresolved++;
      routeOfPair.set(i, route.points);
      return;
    }

    // The arcs that span this one and are shorter, and so sit lower in a nest, cross it.
    const span = pair.hi - pair.lo;
    const level = arcs.filter(
      (other) =>
        other !== pair &&
        other.hi - other.lo < span &&
        other.lo < pair.hi &&
        pair.lo < other.hi,
    ).length;
    // Each end leaves from its bottom, or from a side when a box is under it (#59).
    const startSide = sideLegOf.get(`${i}-start`);
    const endSide = sideLegOf.get(`${i}-end`);
    const startPoint = startSide
      ? { x: edgeX(from, startSide.side), y: slotOf.get(`${i}-start`)! }
      : { x: slotOf.get(`${i}-start`)!, y: from.y + from.height };
    const endPoint = endSide
      ? { x: edgeX(to, endSide.side), y: slotOf.get(`${i}-end`)! }
      : { x: slotOf.get(`${i}-end`)!, y: to.y + to.height };
    const startTurn = startSide ? turnX(from, startSide.side, rects) : null;
    const endTurn = endSide ? turnX(to, endSide.side, rects) : null;

    // The depth clears every box in the columns the arc spans, its legs included.
    const xl = Math.min(
      pair.lo,
      startTurn ?? startPoint.x,
      endTurn ?? endPoint.x,
    );
    const xr = Math.max(
      pair.hi,
      startTurn ?? startPoint.x,
      endTurn ?? endPoint.x,
    );
    const passed = obstacles.filter(
      (o) => o.rect.x < xr && o.rect.x + o.rect.width > xl,
    );
    const depth =
      Math.max(...passed.map((o) => o.rect.y + o.rect.height)) +
      ARC_CLEARANCE +
      ARC_STEP * level;
    if (startSide || endSide) {
      stats.sideArcs++;
      stats.sideLegs += (startSide ? 1 : 0) + (endSide ? 1 : 0);
    }
    routeOfPair.set(
      i,
      arcPoints(
        arcLeg(startPoint, depth, startTurn),
        arcLeg(endPoint, depth, endTurn),
      ),
    );
  });

  // The tracks: each arrow of a pair gets a track, centred in the pair's total width.
  const routeById = new Map<string, ArrowRoute>();
  pairs.forEach((pair, i) => {
    const route = routeOfPair.get(i)!;
    const gap = arrow.gap;
    let before = 0;
    pair.arrows.forEach((arrowInfo, n) => {
      const width = pair.widths[n];
      const offset = -pair.thickness / 2 + before + width / 2;
      before += width + gap;
      let points = offsetPolyline(route, offset);
      // An arrow that goes the other way than the pair's route starts at its own source.
      if (arrowInfo.from !== pair.source) points = points.reverse();
      routeById.set(arrowInfo.id, { arrow: arrowInfo, points, width });
    });
  });

  return {
    arrows: graph.arrows.map((arrowInfo) => routeById.get(arrowInfo.id)!),
    ...stats,
  };
}

// The routes of every arrow over the positions. See routeArrowsDetailed.
export function routeArrows(
  positions: BasePositions,
  graph: ClusterGraph,
): ArrowRoute[] {
  return routeArrowsDetailed(positions, graph).arrows;
}

// The whole picture for the given positions: the task, the boxes (with their open boxes), the
// arrows from routeArrows, and the bounds around all of them.
export function assembleLayout(
  positions: ExpandedPositions,
  graph: ClusterGraph,
): ClusterLayout {
  const arrows = routeArrows(positions, graph);
  const rects: Rect[] = [positions.task, ...positions.boxes];
  const points: Point[] = [
    ...rects.flatMap((rect) => [
      { x: rect.x, y: rect.y },
      { x: rect.x + rect.width, y: rect.y + rect.height },
    ]),
    ...arrows.flatMap((route) => route.points),
  ];
  const left = points.reduce((min, p) => Math.min(min, p.x), Infinity);
  const top = points.reduce((min, p) => Math.min(min, p.y), Infinity);
  const right = points.reduce((max, p) => Math.max(max, p.x), -Infinity);
  const bottom = points.reduce((max, p) => Math.max(max, p.y), -Infinity);

  return {
    task: { ...positions.task },
    boxes: [...positions.boxes]
      .sort((a, b) => a.cluster - b.cluster)
      .map((box) => ({ ...box })),
    arrows,
    bounds: { x: left, y: top, width: right - left, height: bottom - top },
  };
}

// The open box a box shows at t of its tween. A box open at both ends keeps its steps; a box
// that opens or closes shows none until the tween ends, so they don't show while it grows.
function openDuringTween(
  from: OpenBox | null,
  to: OpenBox | null,
  t: number,
): OpenBox | null {
  if (t === 1) return to;
  if (t === 0) return from;
  return from !== null && to !== null ? to : null;
}

// The positions between two layouts at t, from 0 (from) to 1 (to), for the open and close
// tween.
export function interpolatePositions(
  from: ExpandedPositions,
  to: ExpandedPositions,
  t: number,
): ExpandedPositions {
  const k = Math.min(1, Math.max(0, t));
  // At 1 the end value is taken as it is, so the tween lands exactly on `to`.
  const lerp = (a: number, b: number) => (k === 1 ? b : a + (b - a) * k);
  const lerpRect = (a: Rect, b: Rect): Rect => ({
    x: lerp(a.x, b.x),
    y: lerp(a.y, b.y),
    width: lerp(a.width, b.width),
    height: lerp(a.height, b.height),
  });

  const fromBoxes = new Map(from.boxes.map((box) => [box.cluster, box]));
  return {
    task: lerpRect(from.task, to.task),
    boxes: to.boxes.map((box) => {
      const start = fromBoxes.get(box.cluster) ?? box;
      return {
        cluster: box.cluster,
        ...lerpRect(start, box),
        open: openDuringTween(start.open, box.open, k),
      };
    }),
  };
}
