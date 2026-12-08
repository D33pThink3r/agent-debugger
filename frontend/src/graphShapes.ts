import { clamp } from "@mantine/hooks";
import { GRAPH } from "./theme";

// Its own module, so the homepage can draw the graph without loading React Flow, and the
// view's geometry can be tested without it.

const PITCH = GRAPH.nodeWidth + GRAPH.columnGap;

// Where an AEN's node sits in the graph's px: one column per AEN, one lane per file.
export function getNodeX(index: number): number {
  return index * PITCH;
}

export function getNodeY(lane: number): number {
  return GRAPH.top + lane * GRAPH.laneHeight;
}

// From the first AEN's left edge to the last one's right edge, in the graph's px.
export function getRunWidth(total: number): number {
  return getNodeX(total - 1) + GRAPH.nodeWidth;
}

// The top of a lane's row: its node with half the gap above it, so the rows tile.
export function getLaneTop(lane: number): number {
  return getNodeY(lane) + GRAPH.nodeHeight / 2 - GRAPH.laneHeight / 2;
}

interface Size {
  width: number;
  height: number;
}

interface Point {
  x: number;
  y: number;
}

// React Flow's view: the graph's px are moved by (x, y) and scaled by zoom on screen.
export interface Viewport extends Point {
  zoom: number;
}

// A graph point on screen, in px from the frame's top left corner.
export function toScreen({ x, y, zoom }: Viewport, point: Point): Point {
  return { x: x + point.x * zoom, y: y + point.y * zoom };
}

// The graph point at a place on screen, the reverse of toScreen.
export function toGraph({ x, y, zoom }: Viewport, point: Point): Point {
  return { x: (point.x - x) / zoom, y: (point.y - y) / zoom };
}

// The view, at `zoom`, that shows the graph point `graph` at the place `screen`.
export function getViewportShowing(
  graph: Point,
  screen: Point,
  zoom: number,
): Viewport {
  return { x: screen.x - graph.x * zoom, y: screen.y - graph.y * zoom, zoom };
}

// The zoom at which the whole run fits the frame, zoomed in no further than maxFillZoom.
// A run that doesn't fit at GRAPH.minFitZoom opens at it, where a node's text can still be
// read, and getViewCentre keeps the centre AEN in view. Both sizes leave out the
// lane names' column.
export function getFitZoom(run: Size, frame: Size): number {
  const zoom = Math.min(
    frame.width / run.width,
    frame.height / run.height,
    GRAPH.maxFillZoom,
  );
  return Math.max(zoom, GRAPH.minFitZoom);
}

interface ViewInput {
  zoom: number;
  frame: Size; // on screen, lane names included
  gutter: number; // the lane names' column, on screen
  pad: number; // the room kept left of the first AEN and right of the last, in graph px
  runWidth: number; // from the first AEN's left to the last AEN's right, in graph px
  runHeight: number; // the lanes and the room above and under them, in graph px
  node: { left: number; top: number; width: number; height: number }; // the centre AEN
}

// The frame and the run's size, without the zoom and the centre AEN: what the view's centre,
// its fit and its drag limit are worked out from, so a caller builds it once.
export type ViewBounds = Omit<ViewInput, "zoom" | "node">;

// The graph point to put in the frame's middle: the centre AEN in the middle of the room
// right of the lane names, but never empty room the run doesn't fill. Sideways the view
// stops at the first and last AEN (a run narrower than the view starts at the left), and up
// and down at the first and last lane, or centres all lanes while they fit.
export function getViewCentre({
  zoom,
  frame,
  gutter,
  pad,
  runWidth,
  runHeight,
  node,
}: ViewInput): { x: number; y: number } {
  const minX = -pad + (frame.width / 2 - gutter) / zoom;
  const maxX = runWidth + pad - frame.width / 2 / zoom;
  const centredX = node.left + node.width / 2 - gutter / 2 / zoom;
  const x = maxX < minX ? minX : clamp(centredX, minX, maxX);
  const halfView = frame.height / 2 / zoom;
  const y =
    runHeight * zoom <= frame.height
      ? runHeight / 2
      : clamp(node.top + node.height / 2, halfView, runHeight - halfView);
  return { x, y };
}

// The area of the graph, in graph px, the view may show: React Flow's translateExtent. Its
// centre range is the one getViewCentre clamps to.
export function getViewExtent({
  zoom,
  frame,
  gutter,
  pad,
  runWidth,
  runHeight,
}: ViewBounds & { zoom: number }): [[number, number], [number, number]] {
  const x0 = -pad - gutter / zoom;
  const x1 = Math.max(runWidth + pad, x0 + frame.width / zoom);
  if (runHeight * zoom <= frame.height) {
    const y0 = runHeight / 2 - frame.height / (2 * zoom);
    return [
      [x0, y0],
      [x1, y0 + frame.height / zoom],
    ];
  }
  return [
    [x0, 0],
    [x1, runHeight],
  ];
}

// An arrowhead whose tip is at (x, y), pointing right or down, as an SVG path.
export function getArrowhead(
  x: number,
  y: number,
  direction: "right" | "down",
): string {
  const length = GRAPH.arrow;
  const half = length * 0.6;
  return direction === "right"
    ? `M ${x - length} ${y - half} L ${x} ${y} L ${x - length} ${y + half} Z`
    : `M ${x - half} ${y - length} L ${x} ${y} L ${x + half} ${y - length} Z`;
}
