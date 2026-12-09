import { describe, expect, it } from "vitest";
import type { RunPhases } from "../src/api";
import {
  assembleLayout,
  type BasePositions,
  concernHeight,
  expandPositions,
  getArrowShape,
  getArrowWidth,
  getOpenBox,
  getSplinePoints,
  openHeaderHeight,
  interpolatePositions,
  layoutOverview,
  offsetPolyline,
  type Point,
  type Rect,
  routeArrows,
  routeArrowsDetailed,
} from "../src/clusterLayout";
import {
  type ClusterArrow,
  getClusterGraph,
  type ClusterGraph,
} from "../src/clusters";
import { CLUSTER_GRAPH, GRAPH } from "../src/theme";
// The fixtures are read as text: the tsconfig doesn't allow importing JSON directly.
import run1Text from "./fixtures/phases-run1.json?raw";
import run2Text from "./fixtures/phases-run2.json?raw";
import sweChatText from "./fixtures/phases-swe-chat-244.json?raw";

const run1 = JSON.parse(run1Text) as RunPhases;
const run2 = JSON.parse(run2Text) as RunPhases;
const sweChat = JSON.parse(sweChatText) as RunPhases;

const run1Graph = getClusterGraph(run1, 37) as ClusterGraph;
const run2Graph = getClusterGraph(run2, 18) as ClusterGraph;
const sweChatGraph = getClusterGraph(sweChat, 245) as ClusterGraph;

describe("concernHeight", () => {
  const {
    linePx: concernLinePx,
    clearance: concernClearance,
    pad: concernPad,
  } = CLUSTER_GRAPH.concern;

  it("is 0 for a phase with no concern", () => {
    expect(concernHeight(null, 620)).toBe(0);
  });

  it("is one line and the clearance for a short sentence", () => {
    expect(concernHeight("Edits the wrong file.", 620)).toBeCloseTo(
      concernLinePx + concernClearance,
    );
  });

  it("is three lines and the clearance for a sentence three times the text width", () => {
    // The text width is the box's width less the padding on both sides: 116 - 16 = 100 px.
    // 45 characters at 6.6 px each is 297 px, so three lines.
    const width = 100 + 2 * concernPad;
    expect(concernHeight("a".repeat(45), width)).toBeCloseTo(
      3 * concernLinePx + concernClearance,
    );
  });
});

describe("openHeaderHeight", () => {
  const { top, linePx, notes, gap } = CLUSTER_GRAPH.header;
  const plain = { summary: "Read cli.py.", returns: 0, loops: 0, concerns: [] };

  it("fits a one-line summary with no notes, so no empty band is left", () => {
    expect(openHeaderHeight(plain, 644)).toBeCloseTo(top + linePx + gap);
  });

  it("adds the notes row for a box with a return or a concern", () => {
    expect(openHeaderHeight({ ...plain, returns: 1 }, 644)).toBeCloseTo(
      top + linePx + notes + gap,
    );
    expect(
      openHeaderHeight({ ...plain, concerns: ["Edits the wrong file."] }, 644),
    ).toBeCloseTo(top + linePx + notes + gap);
  });

  it("gives a summary too long for one line two lines, never more", () => {
    const long = { ...plain, summary: "a".repeat(400) };
    expect(openHeaderHeight(long, 264)).toBeCloseTo(top + 2 * linePx + gap);
  });
});

describe("getOpenBox", () => {
  const cluster = run2Graph.clusters[0];
  const box = getOpenBox(cluster, run2Graph);

  it("gives every phase box the same width, from the widest step grid", () => {
    // Phase 0 has 12 steps, so 4 columns: 12*2 + 4*140 + 3*12 = 620.
    expect(box.phaseBoxes[0].width).toBe(620);
    expect(box.phaseBoxes[1].width).toBe(620);
  });

  it("grows the box to fit its phase boxes", () => {
    // 620 + 2 * 12 = 644, wider than the closed box's 264. The closed content is 128.4 px tall
    // (openHeaderHeight: a two-line summary and the notes row, without the concern line), and
    // phase 0's concern wraps to two lines (39.2 px, from concernHeight), so the height is 503.6.
    expect(box.width).toBe(644);
    expect(box.height).toBeCloseTo(503.6);
  });

  it("stacks the phase boxes under the closed content, with a gap", () => {
    // Phase 0's sentence takes 39.2 px, so its box is 259.2 px tall.
    const [first, second] = box.phaseBoxes;
    expect(first.phase).toBe(0);
    expect(first.x).toBe(12);
    expect(first.y).toBeCloseTo(128.4);
    expect(first.width).toBe(620);
    expect(first.height).toBeCloseTo(259.2);
    expect(second.phase).toBe(3);
    expect(second.x).toBe(12);
    expect(second.y).toBeCloseTo(399.6);
    expect(second.width).toBe(620);
    expect(second.height).toBe(92);
  });

  it("places each step in a grid in run order, 4 per row", () => {
    // Step 15 is the first step of phase 3, which has no concern: its heading row is 28 px.
    const step15 = box.steps.find((step) => step.index === 15)!;
    expect(step15.x).toBe(24);
    expect(step15.y).toBeCloseTo(427.6);
    // Step 6 is the sixth step of phase 0: column 1, row 1. Phase 0's concern lines sit
    // under its heading, so its steps start 39.2 px lower than the heading's bottom.
    const step6 = box.steps.find((step) => step.index === 6)!;
    expect(step6.x).toBe(176);
    expect(step6.y).toBeCloseTo(259.6);
  });

  it("gives one position for every step in the cluster", () => {
    expect(box.steps).toHaveLength(14);
  });

  it("uses one column for phases with one step each", () => {
    const small = getClusterGraph(
      {
        phases: [
          {
            kind: "explore",
            first_step: 1,
            last_step: 1,
            summary: "",
            files: [],
            concern: null,
            returns_to: null,
            loop: false,
            loop_reason: null,
          },
          {
            kind: "change",
            first_step: 2,
            last_step: 2,
            summary: "",
            files: [],
            concern: null,
            returns_to: null,
            loop: false,
            loop_reason: null,
          },
        ],
        clusters: [[0, 1]],
      },
      3,
    ) as ClusterGraph;
    const smallBox = getOpenBox(small.clusters[0], small);
    // A phase box is 12*2 + 1*140 = 164 wide, so the cluster box is 164 + 12*2 = 188,
    // less than the closed box's 264: the closed width wins.
    expect(smallBox.phaseBoxes[0].width).toBe(164);
    expect(smallBox.width).toBe(CLUSTER_GRAPH.boxWidth);
  });
});

describe("getArrowWidth", () => {
  it("gives the least width for one pass", () => {
    expect(getArrowWidth(1)).toBe(2);
  });

  it("grows with the square root of the passes beyond the first", () => {
    expect(getArrowWidth(5)).toBe(6);
  });

  it("stops at the most width", () => {
    expect(getArrowWidth(17)).toBe(10);
    expect(getArrowWidth(100)).toBe(10);
  });
});

describe("getSplinePoints", () => {
  const start = { x: 0, y: 0 };
  const end = { x: 3, y: 0 };

  it("samples one cubic Bézier into a polyline from start to end", () => {
    const points = getSplinePoints(
      start,
      [
        { x: 1, y: 1 },
        { x: 2, y: 1 },
      ],
      end,
      4,
    );
    expect(points).toHaveLength(5);
    expect(points[0]).toEqual(start);
    expect(points[4]).toEqual(end);
  });

  it("returns the points unchanged when they are not whole cubics", () => {
    const points = getSplinePoints(start, [{ x: 1, y: 1 }], end);
    expect(points).toEqual([start, { x: 1, y: 1 }, end]);
  });
});

describe("offsetPolyline", () => {
  it("moves a horizontal line sideways along its normal", () => {
    expect(
      offsetPolyline(
        [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
        ],
        2,
      ),
    ).toEqual([
      { x: 0, y: 2 },
      { x: 10, y: 2 },
    ]);
  });
});

describe("getArrowShape", () => {
  it("cuts the line back and puts the head at the end", () => {
    // The head is 8 long (the least) and 4.8 across each side (0.6 * 8).
    expect(
      getArrowShape(
        [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
        ],
        2,
      ),
    ).toEqual({
      line: "M 0 0 L 92 0",
      head: "100,0 92,4.8 92,-4.8",
    });
  });
});

// Whether a point lies inside a rect, edges included.
function insideRect(point: Point, rect: Rect): boolean {
  return (
    point.x >= rect.x &&
    point.x <= rect.x + rect.width &&
    point.y >= rect.y &&
    point.y <= rect.y + rect.height
  );
}

describe("layoutOverview", () => {
  it("gives the same positions twice on the 244-step run", async () => {
    const first = await layoutOverview(sweChatGraph);
    const second = await layoutOverview(sweChatGraph);
    expect(second).toEqual(first);
  });

  it("runs the boxes from left to right, in under a second", async () => {
    const start = performance.now();
    const base = await layoutOverview(sweChatGraph);
    const ms = performance.now() - start;
    console.log(`layoutOverview, 244 steps, all closed: ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(1000);
    expect(base.boxes[0].x).toBeLessThan(base.boxes[base.boxes.length - 1].x);
  });
});

describe("expandPositions", () => {
  it("leaves every box at its base place when nothing is open", async () => {
    const base = await layoutOverview(run2Graph);
    expect(expandPositions(base, run2Graph, new Set())).toEqual({
      task: base.task,
      boxes: base.boxes.map((box) => ({ ...box, open: null })),
    });
  });

  it("opens a box in place and moves the boxes to its right by the extra width", async () => {
    const base = await layoutOverview(run2Graph);
    const open = getOpenBox(run2Graph.clusters[0], run2Graph);
    const before = base.boxes.find((b) => b.cluster === 0)!;
    const dx = open.width - before.width;
    const expanded = expandPositions(base, run2Graph, new Set([0]));
    const after = expanded.boxes.find((b) => b.cluster === 0)!;

    expect(after.x).toBe(before.x);
    expect(after.y + after.height / 2).toBeCloseTo(
      before.y + before.height / 2,
    );
    expect(after.width).toBe(open.width);
    expect(after.height).toBe(open.height);
    expect(after.open).toEqual(open);

    for (const box of base.boxes) {
      if (box.x < before.x + before.width) continue;
      const moved = expanded.boxes.find((b) => b.cluster === box.cluster)!;
      expect(moved.x).toBe(box.x + dx);
    }
    expect(expanded.task).toEqual(base.task);
  });

  it("moves a box below an open box down by half the extra height, and a box to its right by the extra width", () => {
    const base: BasePositions = {
      task: {
        x: -300,
        y: 1000,
        width: GRAPH.nodeWidth,
        height: GRAPH.nodeHeight,
      },
      boxes: [
        { cluster: 0, x: 0, y: 0, width: 264, height: 128 },
        { cluster: 1, x: 0, y: 200, width: 264, height: 128 },
        { cluster: 2, x: 400, y: 0, width: 264, height: 128 },
      ],
    };
    const open = getOpenBox(run2Graph.clusters[0], run2Graph);
    const dx = open.width - 264;
    const dy = open.height - 128;
    const expanded = expandPositions(base, run2Graph, new Set([0]));
    const a = expanded.boxes.find((b) => b.cluster === 0)!;
    const b = expanded.boxes.find((box) => box.cluster === 1)!;
    const c = expanded.boxes.find((box) => box.cluster === 2)!;

    expect(a.open).toEqual(open);
    expect(a.x).toBe(0);
    expect(a.y + a.height / 2).toBeCloseTo(64);
    expect(b.x).toBe(0);
    expect(b.y).toBe(200 + dy / 2);
    expect(b.open).toBeNull();
    expect(c.x).toBe(400 + dx);
    expect(c.y).toBe(0);
    expect(expanded.task).toEqual(base.task);
  });

  it("gives the same positions whatever order the open set was built in", async () => {
    const base2 = await layoutOverview(run2Graph);
    expect(expandPositions(base2, run2Graph, new Set([0, 2]))).toEqual(
      expandPositions(base2, run2Graph, new Set([2, 0])),
    );
    // Run 1 has only two clusters, so its check opens both.
    const base1 = await layoutOverview(run1Graph);
    expect(expandPositions(base1, run1Graph, new Set([0, 1]))).toEqual(
      expandPositions(base1, run1Graph, new Set([1, 0])),
    );
  });
});

describe("routeArrows", () => {
  it("runs a forward arrow from the source's right side to the target's left side", async () => {
    const base = await layoutOverview(run2Graph);
    const route = routeArrows(base, run2Graph).find(
      (r) => r.arrow.id === "task-0-normal",
    )!;
    const box0 = base.boxes.find((b) => b.cluster === 0)!;
    // The ends sit on the sides, somewhere along each side's height (#59 ports).
    expect(route.points[0].x).toBe(base.task.x + base.task.width);
    expect(route.points[0].y).toBeGreaterThanOrEqual(base.task.y);
    expect(route.points[0].y).toBeLessThanOrEqual(
      base.task.y + base.task.height,
    );
    const last = route.points[route.points.length - 1];
    expect(last.x).toBe(box0.x);
    expect(last.y).toBeGreaterThanOrEqual(box0.y);
    expect(last.y).toBeLessThanOrEqual(box0.y + box0.height);
  });

  it("runs an arrow back to an earlier box under the row", async () => {
    const base = await layoutOverview(run2Graph);
    const route = routeArrows(base, run2Graph).find(
      (r) => r.arrow.id === "2-0-return",
    )!;
    const source = base.boxes.find((b) => b.cluster === 2)!;
    const target = base.boxes.find((b) => b.cluster === 0)!;
    // The start sits on the source's bottom, somewhere along its width (#59 ports).
    expect(route.points[0].y).toBe(source.y + source.height);
    expect(route.points[0].x).toBeGreaterThanOrEqual(source.x);
    expect(route.points[0].x).toBeLessThanOrEqual(source.x + source.width);
    // The two ends sit on their own bottoms, which differ, so the arc never rises above the
    // higher one, and it dips below both.
    const ends = [source.y + source.height, target.y + target.height];
    for (const point of route.points) {
      expect(point.y).toBeGreaterThanOrEqual(Math.min(...ends) - 1);
    }
    expect(Math.max(...route.points.map((p) => p.y))).toBeGreaterThan(
      Math.max(...ends),
    );
  });

  it("runs the loop arrow from box 1 to box 0 along the same pair as the normal one", async () => {
    const base = await layoutOverview(run1Graph);
    const routes = routeArrows(base, run1Graph);
    const loop = routes.find((r) => r.arrow.id === "1-0-loop")!;
    const box0 = base.boxes.find((b) => b.cluster === 0)!;
    const box1 = base.boxes.find((b) => b.cluster === 1)!;
    const margin = 10;
    const near = (p: Point, box: Rect) =>
      p.x >= box.x - margin &&
      p.x <= box.x + box.width + margin &&
      p.y >= box.y - margin &&
      p.y <= box.y + box.height + margin;
    expect(near(loop.points[0], box1)).toBe(true);
    expect(near(loop.points[loop.points.length - 1], box0)).toBe(true);
  });

  it("gives the three arrows between the same two boxes three tracks", async () => {
    const base = await layoutOverview(run1Graph);
    const routes = routeArrows(base, run1Graph);
    const middles = ["0-1-normal", "0-1-return", "1-0-loop"].map((id) => {
      const points = routes.find((r) => r.arrow.id === id)!.points;
      const mid = points[Math.floor(points.length / 2)];
      return `${mid.x},${mid.y}`;
    });
    expect(new Set(middles).size).toBe(3);
  });
});

describe("interpolatePositions", () => {
  it("gives from at 0, to at 1, and the halfway place for a moved box at 0.5", async () => {
    const base = await layoutOverview(run2Graph);
    const from = expandPositions(base, run2Graph, new Set());
    const to = expandPositions(base, run2Graph, new Set([0]));
    expect(interpolatePositions(from, to, 0)).toEqual(from);
    expect(interpolatePositions(from, to, 1)).toEqual(to);

    const mid = interpolatePositions(from, to, 0.5);
    const start = from.boxes.find((b) => b.cluster === 3)!;
    const end = to.boxes.find((b) => b.cluster === 3)!;
    expect(end.x).toBeGreaterThan(start.x);
    const moved = mid.boxes.find((b) => b.cluster === 3)!;
    expect(moved.x).toBeCloseTo((start.x + end.x) / 2);
    expect(moved.open).toBeNull();
    expect(mid.task).toEqual(from.task);
  });

  it("keeps the steps of a box open at both ends, but not of one that opens during the tween", async () => {
    const base = await layoutOverview(run2Graph);
    const from = expandPositions(base, run2Graph, new Set([0]));
    const to = expandPositions(base, run2Graph, new Set([0, 2]));
    const mid = interpolatePositions(from, to, 0.5);
    expect(mid.boxes.find((b) => b.cluster === 0)!.open).not.toBeNull();
    expect(mid.boxes.find((b) => b.cluster === 2)!.open).toBeNull();
  });

  it("clamps t to 0 and 1", async () => {
    const base = await layoutOverview(run2Graph);
    const from = expandPositions(base, run2Graph, new Set());
    const to = expandPositions(base, run2Graph, new Set([0]));
    expect(interpolatePositions(from, to, -1)).toEqual(from);
    expect(interpolatePositions(from, to, 2)).toEqual(to);
  });
});

describe("assembleLayout", () => {
  it("bounds every box, the task and every arrow point", async () => {
    const base = await layoutOverview(run2Graph);
    const positions = expandPositions(base, run2Graph, new Set([0]));
    const layout = assembleLayout(positions, run2Graph);
    expect(layout.arrows.map((route) => route.arrow)).toEqual(run2Graph.arrows);
    expect(layout.boxes.find((b) => b.cluster === 0)!.open).toEqual(
      getOpenBox(run2Graph.clusters[0], run2Graph),
    );

    const bounds = layout.bounds;
    const boxRects: Rect[] = [layout.task, ...layout.boxes];
    for (const rect of boxRects) {
      expect(insideRect({ x: rect.x, y: rect.y }, bounds)).toBe(true);
      expect(
        insideRect({ x: rect.x + rect.width, y: rect.y + rect.height }, bounds),
      ).toBe(true);
    }
    for (const route of layout.arrows) {
      for (const point of route.points) {
        expect(insideRect(point, bounds)).toBe(true);
      }
    }
  });
});

// A hand-made graph with only the arrows, for routing tests: routeArrows reads nothing else.
function graphWith(arrows: ClusterArrow[]): ClusterGraph {
  return { arrows } as unknown as ClusterGraph;
}

// The arrow with the given id, made the way getClusterGraph makes one.
function arrowOf(
  from: number | "task",
  to: number,
  style: ClusterArrow["style"],
): ClusterArrow {
  return {
    id: `${from}-${to}-${style}`,
    from,
    to,
    style,
    count: 1,
    at: [0], // one pass, from the first step
    twoWay: false,
  };
}

describe("routeArrows ports", () => {
  it("spreads three forward ends on the target's left side, the normal one in the middle", () => {
    const base: BasePositions = {
      task: {
        x: -400,
        y: 1000,
        width: GRAPH.nodeWidth,
        height: GRAPH.nodeHeight,
      },
      boxes: [
        { cluster: 0, x: 0, y: 0, width: 264, height: 128 },
        { cluster: 1, x: 0, y: 200, width: 264, height: 128 },
        { cluster: 2, x: 0, y: 400, width: 264, height: 128 },
        { cluster: 3, x: 400, y: 200, width: 264, height: 128 },
      ],
    };
    const graph = graphWith([
      arrowOf(0, 3, "return"),
      arrowOf(1, 3, "normal"),
      arrowOf(2, 3, "return"),
    ]);
    const ends = routeArrows(base, graph).map(
      (route) => route.points[route.points.length - 1],
    );
    const target = base.boxes[3];

    for (const end of ends) {
      expect(end.x).toBe(target.x);
      expect(end.y).toBeGreaterThanOrEqual(target.y);
      expect(end.y).toBeLessThanOrEqual(target.y + target.height);
    }
    // Distinct, at least 6 px apart.
    for (let i = 0; i < ends.length; i++) {
      for (let j = i + 1; j < ends.length; j++) {
        expect(Math.abs(ends[i].y - ends[j].y)).toBeGreaterThanOrEqual(6);
      }
    }
    // The normal one takes the middle slot, and the others follow their sources' y.
    expect(ends[1].y).toBeCloseTo(target.y + target.height / 2);
    expect(ends[0].y).toBeLessThan(ends[1].y);
    expect(ends[1].y).toBeLessThan(ends[2].y);
  });

  it("spreads two under-arcs on a box's bottom, ordered by the other end's x", () => {
    const base: BasePositions = {
      task: {
        x: -400,
        y: 1000,
        width: GRAPH.nodeWidth,
        height: GRAPH.nodeHeight,
      },
      boxes: [
        { cluster: 0, x: 0, y: 0, width: 264, height: 128 },
        { cluster: 1, x: 400, y: 0, width: 264, height: 128 },
        { cluster: 2, x: 800, y: 0, width: 264, height: 128 },
      ],
    };
    // Both arcs end at box 0, from the right; 2 is further right than 1.
    const graph = graphWith([arrowOf(2, 0, "return"), arrowOf(1, 0, "return")]);
    const routes = routeArrows(base, graph);
    const fromTwo = routes[0].points[routes[0].points.length - 1];
    const fromOne = routes[1].points[routes[1].points.length - 1];
    const box0 = base.boxes[0];

    for (const end of [fromTwo, fromOne]) {
      expect(end.y).toBe(box0.y + box0.height);
      expect(end.x).toBeGreaterThanOrEqual(box0.x);
      expect(end.x).toBeLessThanOrEqual(box0.x + box0.width);
    }
    expect(Math.abs(fromTwo.x - fromOne.x)).toBeGreaterThanOrEqual(6);
    // Box 1's end is further left, as its other end is.
    expect(fromOne.x).toBeLessThan(fromTwo.x);
  });
});

describe("routeArrows clears the boxes", () => {
  // Whether a point lies inside a rect grown by `margin` px on every side.
  const insideGrown = (point: Point, rect: Rect, margin: number) =>
    point.x >= rect.x - margin &&
    point.x <= rect.x + rect.width + margin &&
    point.y >= rect.y - margin &&
    point.y <= rect.y + rect.height + margin;

  const fixtures: [string, ClusterGraph][] = [
    ["phases-run1", run1Graph],
    ["phases-run2", run2Graph],
    ["phases-swe-chat-244", sweChatGraph],
  ];

  for (const [name, graph] of fixtures) {
    // Nothing open, the first cluster, clusters 0, 2 and 5 (those that exist), and all.
    const ids = graph.clusters.map((cluster) => cluster.id);
    const openSets: [string, number[]][] = [
      ["nothing open", []],
      ["the first cluster open", ids.slice(0, 1)],
      ["clusters 0, 2, 5 open", ids.filter((id) => [0, 2, 5].includes(id))],
      ["all open", ids],
    ];

    for (const [label, open] of openSets) {
      it(`keeps every route clear of the other boxes, ${name} with ${label}`, async () => {
        const base = await layoutOverview(graph);
        const positions = expandPositions(base, graph, new Set(open));
        const detail = routeArrowsDetailed(positions, graph);
        const layout = assembleLayout(positions, graph);
        const obstacles = [
          { key: "task", rect: layout.task },
          ...layout.boxes.map((box) => ({
            key: String(box.cluster),
            rect: box,
          })),
        ];

        const violations: string[] = [];
        for (const route of layout.arrows) {
          const own = new Set([
            String(route.arrow.from),
            String(route.arrow.to),
          ]);
          for (const obstacle of obstacles) {
            if (own.has(obstacle.key)) continue;
            const hit = route.points.filter((point) =>
              insideGrown(point, obstacle.rect, 8),
            );
            if (hit.length > 0) {
              violations.push(
                `${route.arrow.id} inside box ${obstacle.key} (${hit.length} points)`,
              );
            }
          }
        }
        console.log(
          `${name}, ${label}: ${detail.channels} channel routes, max tries ${detail.maxTries}, unresolved ${detail.unresolved}`,
        );
        expect(violations).toEqual([]);
        expect(detail.unresolved).toBe(0);
      });
    }
  }
});
