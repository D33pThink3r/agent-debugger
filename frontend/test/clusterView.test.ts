import { describe, expect, it } from "vitest";
import type { RunPhases } from "../src/api";
import {
  assembleLayout,
  type ClusterLayout,
  expandPositions,
  layoutOverview,
  type Rect,
} from "../src/clusterLayout";
import {
  getClusterFitZoom,
  getClusterViewCentre,
  getNodeRect,
  getPanExtent,
} from "../src/clusterView";
import { type ClusterGraph, getClusterGraph } from "../src/clusters";
import { getFitZoom, getViewCentre } from "../src/graphShapes";
import { CLUSTER_GRAPH, GRAPH } from "../src/theme";

// The fixtures are read as text: the tsconfig doesn't allow importing JSON directly.
import run2Text from "./fixtures/phases-run2.json?raw";

const run2 = JSON.parse(run2Text) as RunPhases;
const run2Graph = getClusterGraph(run2, 18) as ClusterGraph;

// The layout the canvas draws for the open boxes: the base positions, expanded in place.
async function layoutFor(
  graph: ClusterGraph,
  open: Set<number>,
): Promise<ClusterLayout> {
  const base = await layoutOverview(graph);
  return assembleLayout(expandPositions(base, graph, open), graph);
}

describe("getNodeRect", () => {
  it("gives the task's rect for AEN 0", async () => {
    const layout = await layoutFor(run2Graph, new Set([0]));
    expect(getNodeRect(layout, run2Graph, 0)).toEqual(layout.task);
  });

  it("gives a closed cluster's box for each of its steps", async () => {
    const layout = await layoutFor(run2Graph, new Set());
    const box = layout.boxes.find((b) => b.cluster === run2Graph.clusterOf[6])!;
    expect(getNodeRect(layout, run2Graph, 6)).toEqual({
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
    });
  });

  it("gives an open step's rect, at its place in the open box", async () => {
    // Run 2, cluster 0 open: step 15 is at (24, 427.6) inside the box.
    const layout = await layoutFor(run2Graph, new Set([0]));
    const box = layout.boxes.find((b) => b.cluster === 0)!;
    const rect = getNodeRect(layout, run2Graph, 15);
    expect(rect.x).toBe(box.x + 24);
    expect(rect.y).toBeCloseTo(box.y + 427.6);
    expect(rect.width).toBe(GRAPH.nodeWidth);
    expect(rect.height).toBe(GRAPH.nodeHeight);
  });
});

describe("getClusterViewCentre and getClusterFitZoom", () => {
  const frame = { width: 600, height: 300 };
  const pad = CLUSTER_GRAPH.spacing.node;
  const bounds = { x: 0, y: 0, width: 800, height: 400 };
  const node = { x: 100, y: 50, width: 140, height: 52 };

  it("gives the same centre as getViewCentre when the bounds start at 0,0", () => {
    const zoom = 1;
    expect(getClusterViewCentre(bounds, frame, zoom, node)).toEqual(
      getViewCentre({
        zoom,
        frame,
        pad,
        runWidth: bounds.width,
        runHeight: bounds.height,
        node: {
          left: node.x,
          top: node.y,
          width: node.width,
          height: node.height,
        },
      }),
    );
  });

  it("gives the same fit zoom as getFitZoom on the bounds, with the pad on both sides", () => {
    expect(getClusterFitZoom(bounds, frame)).toBe(
      getFitZoom(
        { width: bounds.width + 2 * pad, height: bounds.height },
        frame,
      ),
    );
  });

  it("shifts the centre by the same amount as the bounds and the node", () => {
    const zoom = 1;
    const dx = 230;
    const dy = -70;
    const shiftedBounds = { ...bounds, x: bounds.x + dx, y: bounds.y + dy };
    const shiftedNode = { ...node, x: node.x + dx, y: node.y + dy };
    const base = getClusterViewCentre(bounds, frame, zoom, node);
    const moved = getClusterViewCentre(shiftedBounds, frame, zoom, shiftedNode);
    expect(moved).toEqual({ x: base.x + dx, y: base.y + dy });
  });
});

describe("getPanExtent", () => {
  const frame = { width: 800, height: 600 };

  // The extent's size, as [width, height].
  const sizeOf = ([[x0, y0], [x1, y1]]: [[number, number], [number, number]]) =>
    [x1 - x0, y1 - y0] as const;

  it("gives a small picture the room of one whole frame on every side", () => {
    // 100 × 50 at zoom 1: 1.5 times the picture is less than the picture plus two frames.
    const bounds = { x: 0, y: 0, width: 100, height: 50 };
    const extent = getPanExtent(bounds, frame, 1, 1.5);
    expect(sizeOf(extent)).toEqual([100 + 2 * 800, 50 + 2 * 600]);
  });

  it("gives a wide picture k times its width, and the frame's room vertically", () => {
    // 10000 × 200: k times the width is more than the picture plus two frames.
    const bounds = { x: 0, y: 0, width: 10000, height: 200 };
    const extent = getPanExtent(bounds, frame, 1, 1.5);
    expect(sizeOf(extent)).toEqual([1.5 * 10000, 200 + 2 * 600]);
  });

  it("gives a larger extent for k 2 than for k 1.5", () => {
    const bounds = { x: 0, y: 0, width: 10000, height: 4000 };
    const [w15, h15] = sizeOf(getPanExtent(bounds, frame, 1, 1.5));
    const [w2, h2] = sizeOf(getPanExtent(bounds, frame, 1, 2));
    expect(w2).toBeGreaterThanOrEqual(w15);
    expect(h2).toBeGreaterThanOrEqual(h15);
  });

  it("always contains the picture, also when it is moved", () => {
    const pictures: Rect[] = [
      { x: 0, y: 0, width: 100, height: 50 },
      { x: -300, y: 120, width: 10000, height: 200 },
      { x: 40, y: -900, width: 2000, height: 3000 },
    ];
    for (const bounds of pictures) {
      for (const zoom of [0.47, 1, 1.5]) {
        const [[x0, y0], [x1, y1]] = getPanExtent(bounds, frame, zoom, 1.5);
        expect(x0).toBeLessThanOrEqual(bounds.x);
        expect(y0).toBeLessThanOrEqual(bounds.y);
        expect(x1).toBeGreaterThanOrEqual(bounds.x + bounds.width);
        expect(y1).toBeGreaterThanOrEqual(bounds.y + bounds.height);
      }
    }
  });

  it("centres the extent on the picture", () => {
    const bounds = { x: 200, y: -100, width: 1000, height: 400 };
    const [[x0, y0], [x1, y1]] = getPanExtent(bounds, frame, 1, 1.5);
    expect((x0 + x1) / 2).toBe(bounds.x + bounds.width / 2);
    expect((y0 + y1) / 2).toBe(bounds.y + bounds.height / 2);
  });
});
