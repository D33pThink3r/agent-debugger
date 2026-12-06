import { GRAPH } from "./theme";

// Its own module, so the homepage can draw the graph without loading React Flow.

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
