import { GRAPH } from "./theme";

// The provenance graph's shapes (#15), in their own module so the homepage's drawing of the
// graph (#44) uses them without loading the graph itself (React Flow loads with its tab).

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
