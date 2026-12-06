import { clamp } from "@mantine/hooks";
import { GRAPH } from "./theme";

// Its own module, so the homepage can draw the graph without loading React Flow, and the
// view's geometry can be tested without it.

interface Size {
  width: number;
  height: number;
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
