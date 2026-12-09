import { describe, expect, it } from "vitest";
import type { Aen } from "../src/aens";
import type { RunPhases, Step } from "../src/api";
import { getClusterFlow, getStepLabel } from "../src/clusterFlow";
import {
  assembleLayout,
  type ClusterLayout,
  expandPositions,
  layoutOverview,
} from "../src/clusterLayout";
import {
  type ClusterArrow,
  getClusterGraph,
  type ClusterGraph,
} from "../src/clusters";
import { GRAPH } from "../src/theme";
// The fixtures are read as text: the tsconfig doesn't allow importing JSON directly.
import run2Text from "./fixtures/phases-run2.json?raw";

const run2 = JSON.parse(run2Text) as RunPhases;
const run2Graph = getClusterGraph(run2, 18) as ClusterGraph;

// The task, then 17 steps, all successful commands.
function makeAens(): Aen[] {
  const steps: Step[] = Array.from({ length: 17 }, (_, i) => ({
    position: i,
    kind: "command",
    text: "",
    command: null,
    output: null,
    result: "success",
  }));
  return [{ kind: "user_input", text: "Fix it" }, ...steps];
}

const AENS = makeAens();
const NO_CHIPS = AENS.map(() => false);

// The layout the canvas draws for the open boxes: the base positions, expanded in place.
async function layoutFor(
  graph: ClusterGraph,
  open: Set<number>,
): Promise<ClusterLayout> {
  const base = await layoutOverview(graph);
  return assembleLayout(expandPositions(base, graph, open), graph);
}

describe("getStepLabel", () => {
  it("names the task by its title and kind, with no result", () => {
    expect(getStepLabel(AENS[0])).toBe("Task, User input");
  });

  it("names a step by its number, kind and result", () => {
    const step15 = AENS[15];
    expect(getStepLabel(step15)).toBe("Step 15, Command, Success");
  });

  it("reads a step with no result as unknown", () => {
    const step: Step = {
      position: 1,
      kind: "command",
      text: "",
      command: null,
      output: null,
    };
    expect(getStepLabel(step)).toBe("Step 2, Command, Unknown");
  });
});

describe("getClusterFlow with cluster 0 open", () => {
  it("lists the nodes in parent-first order", async () => {
    const layout = await layoutFor(run2Graph, new Set([0]));
    const { nodes } = getClusterFlow(layout, run2Graph, AENS, NO_CHIPS, false);
    const steps = Array.from({ length: 12 }, (_, i) => String(i + 1));
    expect(nodes.map((node) => node.id)).toEqual([
      "0",
      "c0",
      "p0",
      "p3",
      ...steps,
      "15",
      "16",
      "c1",
      "c2",
      "c3",
    ]);
  });

  it("places step 15 inside cluster 0 at its open-box position", async () => {
    const layout = await layoutFor(run2Graph, new Set([0]));
    const { nodes } = getClusterFlow(layout, run2Graph, AENS, NO_CHIPS, false);
    const step15 = nodes.find((node) => node.id === "15")!;
    expect(step15.parentId).toBe("c0");
    expect(step15.position.x).toBe(24);
    expect(step15.position.y).toBeCloseTo(427.6);
  });

  it("puts every child after its parent", async () => {
    const layout = await layoutFor(run2Graph, new Set([0]));
    const { nodes } = getClusterFlow(layout, run2Graph, AENS, NO_CHIPS, false);
    nodes.forEach((node, index) => {
      if (!node.parentId) return;
      const parent = nodes.findIndex((other) => other.id === node.parentId);
      expect(parent).toBeGreaterThanOrEqual(0);
      expect(parent).toBeLessThan(index);
    });
  });

  it("makes every node neither draggable nor selectable", async () => {
    const layout = await layoutFor(run2Graph, new Set([0]));
    const { nodes } = getClusterFlow(layout, run2Graph, AENS, NO_CHIPS, false);
    for (const node of nodes) {
      expect(node.draggable).toBe(false);
      expect(node.selectable).toBe(false);
    }
  });

  it("sizes a step node to the step grid cell", async () => {
    const layout = await layoutFor(run2Graph, new Set([0]));
    const { nodes } = getClusterFlow(layout, run2Graph, AENS, NO_CHIPS, false);
    const step15 = nodes.find((node) => node.id === "15")!;
    expect(step15.width).toBe(GRAPH.nodeWidth);
    expect(step15.height).toBe(GRAPH.nodeHeight);
  });

  it("labels step 15 with its phase", async () => {
    const layout = await layoutFor(run2Graph, new Set([0]));
    const { nodes } = getClusterFlow(layout, run2Graph, AENS, NO_CHIPS, false);
    const step15 = nodes.find((node) => node.id === "15")!;
    expect(step15.data).toMatchObject({
      index: 15,
      chipDimmed: false,
      label:
        "Step 15, Command, Success, in Phase 4, Verify, steps 15–16, returns to Phase 1",
    });
  });

  it("gives the arrows their ids and tooltips", async () => {
    const layout = await layoutFor(run2Graph, new Set([0]));
    const { edges } = getClusterFlow(layout, run2Graph, AENS, NO_CHIPS, false);
    const arrows = edges.filter((edge) => edge.type === "clusterArrow");
    expect(arrows.map((edge) => edge.id)).toEqual(
      run2Graph.arrows.map((arrow) => arrow.id),
    );
    // A box is named by its kind and its steps, so boxes of one kind still read apart.
    const expected: Record<string, string> = {
      "task-0-normal":
        "Task → Reproduce (steps 1–12 and 15–16) · first visit at step 1",
      "0-1-normal":
        "Reproduce (steps 1–12 and 15–16) → Explore (step 13) · first visit at step 13",
      "0-3-normal":
        "Reproduce (steps 1–12 and 15–16) → Wrap up (step 17) · first visit at step 17",
      "1-2-normal":
        "Explore (step 13) → Change (step 14) · first visit at step 14",
      "2-0-return":
        "Change (step 14) → Reproduce (steps 1–12 and 15–16) · returned once, at step 15",
    };
    for (const edge of arrows) {
      expect(edge.data).toMatchObject({ tooltip: expected[edge.id] });
    }
  });

  it("connects the task arrow from node 0 and the others from their boxes", async () => {
    const layout = await layoutFor(run2Graph, new Set([0]));
    const { edges } = getClusterFlow(layout, run2Graph, AENS, NO_CHIPS, false);
    const task = edges.find((edge) => edge.id === "task-0-normal")!;
    expect(task.source).toBe("0");
    expect(task.target).toBe("c0");
    const ret = edges.find((edge) => edge.id === "2-0-return")!;
    expect(ret.source).toBe("c2");
    expect(ret.target).toBe("c0");
  });

  it("draws one line between each pair of neighbouring steps in an open box", async () => {
    const layout = await layoutFor(run2Graph, new Set([0]));
    const { edges } = getClusterFlow(layout, run2Graph, AENS, NO_CHIPS, false);
    const lines = edges.filter((edge) => edge.type === "stepLine");
    const expected = [
      ...Array.from({ length: 11 }, (_, i) => `line-${i + 1}`),
      "line-15",
    ];
    expect(lines.map((edge) => edge.id)).toEqual(expected);
    expect(lines).toHaveLength(12);
    expect(lines[0]).toMatchObject({
      source: "1",
      target: "2",
      data: { chipDimmed: false },
    });
  });
});

describe("getClusterFlow with every box closed", () => {
  it("has the task and four boxes, and no step lines", async () => {
    const layout = await layoutFor(run2Graph, new Set());
    const { nodes, edges } = getClusterFlow(
      layout,
      run2Graph,
      AENS,
      NO_CHIPS,
      false,
    );
    expect(nodes.map((node) => node.id)).toEqual(["0", "c0", "c1", "c2", "c3"]);
    expect(edges.some((edge) => edge.type === "stepLine")).toBe(false);
  });
});

describe("getClusterFlow with a highlight on", () => {
  // Every step is left out by the chips except step 13, and the task is too.
  const chips = AENS.map((_, index) => index !== 13);

  async function flow() {
    const layout: ClusterLayout = await layoutFor(run2Graph, new Set([0, 1]));
    return getClusterFlow(layout, run2Graph, AENS, chips, true);
  }

  it("dims a box whose steps all miss the chips, and counts its matches", async () => {
    const { nodes } = await flow();
    const box0 = nodes.find((node) => node.id === "c0")!;
    expect(box0.data).toMatchObject({ chipDimmed: true });
    expect(
      (box0.data as { label: string }).label.endsWith(", 0 of 14 steps match"),
    ).toBe(true);
  });

  it("keeps a box with a matching step lit, and counts its matches", async () => {
    const { nodes } = await flow();
    const box1 = nodes.find((node) => node.id === "c1")!;
    expect(box1.data).toMatchObject({ chipDimmed: false });
    expect(
      (box1.data as { label: string }).label.endsWith(", 1 of 1 steps match"),
    ).toBe(true);
  });

  it("marks a step that misses the chips, and not one that matches", async () => {
    const { nodes } = await flow();
    const step1 = nodes.find((node) => node.id === "1")!;
    expect(step1.data).toMatchObject({ chipDimmed: true });
    expect(
      (step1.data as { label: string }).label.endsWith(
        ", doesn't match the highlight",
      ),
    ).toBe(true);
    const step13 = nodes.find((node) => node.id === "13")!;
    expect(step13.data).toMatchObject({ chipDimmed: false });
    expect(
      (step13.data as { label: string }).label.endsWith(
        ", doesn't match the highlight",
      ),
    ).toBe(false);
  });

  it("dims an arrow when either of its ends is dimmed", async () => {
    const { edges } = await flow();
    const normal = edges.find((edge) => edge.id === "0-1-normal")!;
    expect(normal.data).toMatchObject({ chipDimmed: true });
    const task = edges.find((edge) => edge.id === "task-0-normal")!;
    expect(task.data).toMatchObject({ chipDimmed: true });
  });

  it("dims a step line when either of its steps is dimmed", async () => {
    const { edges } = await flow();
    const line15 = edges.find((edge) => edge.id === "line-15")!;
    expect(line15.data).toMatchObject({ chipDimmed: true });
  });
});

describe("arrow tooltips", () => {
  // The tooltip of an arrow from box 1 (Explore) to box 0 (Reproduce) with the given style, count
  // and steps, drawn over the run 2 boxes.
  async function tooltipOf(
    style: ClusterArrow["style"],
    count: number,
    at: number[],
  ): Promise<string> {
    const layout = await layoutFor(run2Graph, new Set());
    const handMade: ClusterLayout = {
      ...layout,
      arrows: [
        {
          arrow: {
            id: `1-0-${style}`,
            from: 1,
            to: 0,
            style,
            count,
            at,
            twoWay: false,
          },
          points: [
            { x: 0, y: 0 },
            { x: 10, y: 10 },
          ],
          width: 2,
        },
      ],
    };
    const { edges } = getClusterFlow(
      handMade,
      run2Graph,
      AENS,
      NO_CHIPS,
      false,
    );
    return (edges[0].data as { tooltip: string }).tooltip;
  }

  it("says a loop's passes with their count and steps", async () => {
    expect(await tooltipOf("loop", 3, [4, 9, 12])).toBe(
      "Explore (step 13) → Reproduce (steps 1–12 and 15–16) · loop, 3 times, at steps 4, 9 and 12",
    );
    expect(await tooltipOf("loop", 2, [40, 52])).toBe(
      "Explore (step 13) → Reproduce (steps 1–12 and 15–16) · loop, twice, at steps 40 and 52",
    );
    expect(await tooltipOf("loop", 1, [40])).toBe(
      "Explore (step 13) → Reproduce (steps 1–12 and 15–16) · loop, once, at step 40",
    );
  });

  it("says a return's passes with their count and steps", async () => {
    expect(await tooltipOf("return", 3, [14, 22, 30])).toBe(
      "Explore (step 13) → Reproduce (steps 1–12 and 15–16) · returned 3 times, at steps 14, 22 and 30",
    );
    expect(await tooltipOf("return", 2, [14, 22])).toBe(
      "Explore (step 13) → Reproduce (steps 1–12 and 15–16) · returned twice, at steps 14 and 22",
    );
    expect(await tooltipOf("return", 1, [14])).toBe(
      "Explore (step 13) → Reproduce (steps 1–12 and 15–16) · returned once, at step 14",
    );
  });

  it("lists the first four steps of more than five, then how many are left", async () => {
    const seven = [14, 22, 30, 38, 46, 54, 62];
    expect(await tooltipOf("return", 7, seven)).toBe(
      "Explore (step 13) → Reproduce (steps 1–12 and 15–16) · returned 7 times, at steps 14, 22, 30, 38, … and 3 more",
    );
  });

  it("lists exactly five steps in full", async () => {
    expect(await tooltipOf("return", 5, [1, 2, 3, 4, 5])).toBe(
      "Explore (step 13) → Reproduce (steps 1–12 and 15–16) · returned 5 times, at steps 1, 2, 3, 4 and 5",
    );
  });
});

describe("step names with a phase's concern", () => {
  it("adds the phase's concern to the name of each step in it", async () => {
    // Phase 3 (step 14) has a concern; phase 4 (steps 15–16) has none.
    const layout = await layoutFor(run2Graph, new Set([2]));
    const { nodes } = getClusterFlow(layout, run2Graph, AENS, NO_CHIPS, false);
    const step14 = nodes.find((node) => node.id === "14")!;
    expect(step14.data).toMatchObject({
      label: `Step 14, Command, Success, in Phase 3, Change, step 14, AI concern: ${run2.phases![2].concern}`,
    });
  });

  it("leaves the name of a step whose phase has no concern unchanged", async () => {
    const layout = await layoutFor(run2Graph, new Set([0]));
    const { nodes } = getClusterFlow(layout, run2Graph, AENS, NO_CHIPS, false);
    const step15 = nodes.find((node) => node.id === "15")!;
    expect((step15.data as { label: string }).label).not.toContain(
      "AI concern",
    );
  });
});
