import { getGraphTarget, type ClusterGraph } from "./clusters";
import type { ClusterLayout, Point, Rect } from "./clusterLayout";
import { getFitZoom, getViewCentre, type Size } from "./graphShapes";
import { CLUSTER_GRAPH, GRAPH } from "./theme";

// The view of the cluster picture (#59): where its centre sits, how far it may pan and how far
// it fits. The picture itself is laid out in clusterLayout.ts.

// The rect, in graph px, of the node that stands for AEN `index`: the task's rect for 0, the
// box's rect when its cluster is closed, and the step's rect inside the box when it is open.
export function getNodeRect(
  layout: ClusterLayout,
  graph: ClusterGraph,
  index: number,
): Rect {
  const open = new Set(
    layout.boxes.filter((box) => box.open !== null).map((box) => box.cluster),
  );
  const target = getGraphTarget(index, graph, open);
  if (target.kind === "task") {
    return { ...layout.task };
  }
  if (target.kind === "box") {
    const box = layout.boxes.find((b) => b.cluster === target.cluster)!;
    return { x: box.x, y: box.y, width: box.width, height: box.height };
  }
  const box = layout.boxes.find((b) => b.cluster === graph.clusterOf[index])!;
  const step = box.open!.steps.find((s) => s.index === index)!;
  return {
    x: box.x + step.x,
    y: box.y + step.y,
    width: GRAPH.nodeWidth,
    height: GRAPH.nodeHeight,
  };
}

// The inputs graphShapes needs for the cluster picture. Only the bounds' size is passed: the
// callers shift the result by the bounds' corner, which is the same as starting the picture at
// 0,0.
function viewInput(bounds: Rect, frame: Size) {
  return {
    frame,
    pad: CLUSTER_GRAPH.spacing.node,
    runWidth: bounds.width,
    runHeight: bounds.height,
  };
}

// The graph point to put in the frame's middle for the node, as getViewCentre gives it, for a
// picture whose bounds may not start at 0,0.
export function getClusterViewCentre(
  bounds: Rect,
  frame: Size,
  zoom: number,
  node: Rect,
): Point {
  const centre = getViewCentre({
    ...viewInput(bounds, frame),
    zoom,
    node: {
      left: node.x - bounds.x,
      top: node.y - bounds.y,
      width: node.width,
      height: node.height,
    },
  });
  return { x: centre.x + bounds.x, y: centre.y + bounds.y };
}

// The area the view may pan over (#59): centred on the picture, k times its size, but never
// less than the picture plus one whole frame on every side, so the picture can leave the
// screen completely and be brought back.
export function getPanExtent(
  bounds: Rect,
  frame: Size,
  zoom: number,
  k: number,
): [[number, number], [number, number]] {
  const halfWidth =
    Math.max(k * bounds.width, bounds.width + (2 * frame.width) / zoom) / 2;
  const halfHeight =
    Math.max(k * bounds.height, bounds.height + (2 * frame.height) / zoom) / 2;
  const centreX = bounds.x + bounds.width / 2;
  const centreY = bounds.y + bounds.height / 2;
  return [
    [centreX - halfWidth, centreY - halfHeight],
    [centreX + halfWidth, centreY + halfHeight],
  ];
}

// The zoom at which the whole picture fits the frame. The pad is kept on both sides, as the
// picture's own room.
export function getClusterFitZoom(bounds: Rect, frame: Size): number {
  const pad = CLUSTER_GRAPH.spacing.node;
  return getFitZoom(
    { width: bounds.width + 2 * pad, height: bounds.height },
    frame,
  );
}
