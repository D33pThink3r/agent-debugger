import { clamp } from "@mantine/hooks";
import { GRAPH } from "./theme";

// Its own module, so the homepage can draw the graph without loading React Flow, and the
// view's geometry can be tested without it.

// A width and a height, in px.
export interface Size {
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

// The zoom at which the whole run fits the frame, zoomed in no further than maxFillZoom.
// A run that doesn't fit at GRAPH.minFitZoom opens at it, where a node's text can still be
// read, and getViewCentre keeps the centre AEN in view.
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
  frame: Size; // on screen
  pad: number; // the room kept left of the first AEN and right of the last, in graph px
  runWidth: number; // from the first AEN's left to the last AEN's right, in graph px
  runHeight: number; // the picture's height, with the room above and under it, in graph px
  node: { left: number; top: number; width: number; height: number }; // the centre AEN
}

// The graph point to put in the frame's middle: the centre AEN in the middle of the frame, but
// never empty room the run doesn't fill. Sideways the view stops at the first and last AEN, and
// up and down at the top and bottom of the run. A run narrower or shorter than the view is
// centred in it (Demir, #62: a short run at the left left most of the graph page empty).
export function getViewCentre({
  zoom,
  frame,
  pad,
  runWidth,
  runHeight,
  node,
}: ViewInput): { x: number; y: number } {
  const minX = -pad + frame.width / 2 / zoom;
  const maxX = runWidth + pad - frame.width / 2 / zoom;
  const centredX = node.left + node.width / 2;
  const x = maxX < minX ? runWidth / 2 : clamp(centredX, minX, maxX);
  const halfView = frame.height / 2 / zoom;
  const y =
    runHeight * zoom <= frame.height
      ? runHeight / 2
      : clamp(node.top + node.height / 2, halfView, runHeight - halfView);
  return { x, y };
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

// A polyline through the given points, with each corner rounded.
export function getRoundedPath(
  points: [number, number][],
  radius: number,
): string {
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
