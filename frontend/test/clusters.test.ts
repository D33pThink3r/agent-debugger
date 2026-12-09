import { describe, expect, it } from "vitest";
import type { Phase, PhaseKind, RunPhases } from "../src/api";
import {
  countMatching,
  describeConcernPhases,
  describeSteps,
  describeStepList,
  getClusterGraph,
  getGraphTarget,
  openForJump,
  PHASE_KIND_LABELS,
} from "../src/clusters";
// The fixtures are read as text: the tsconfig doesn't allow importing JSON directly.
import run1Text from "./fixtures/phases-run1.json?raw";
import run2Text from "./fixtures/phases-run2.json?raw";

const run1 = JSON.parse(run1Text) as RunPhases;
const run2 = JSON.parse(run2Text) as RunPhases;

// A phase with the given kind, steps and return, and no concern or loop unless given.
function phase(
  kind: PhaseKind,
  firstStep: number,
  lastStep: number,
  returnsTo: number | null = null,
  extra: Partial<Phase> = {},
): Phase {
  return {
    kind,
    first_step: firstStep,
    last_step: lastStep,
    summary: `${kind} work`,
    files: [],
    concern: null,
    returns_to: returnsTo,
    loop: false,
    loop_reason: null,
    ...extra,
  };
}

describe("PHASE_KIND_LABELS", () => {
  it("names every phase kind for people to read", () => {
    expect(PHASE_KIND_LABELS).toEqual({
      explore: "Explore",
      reproduce: "Reproduce",
      change: "Change",
      verify: "Verify",
      wrap_up: "Wrap up",
      other: "Other",
      unclear: "Unclear",
    });
  });
});

describe("describeSteps", () => {
  it("names one step by itself", () => {
    expect(describeSteps([13])).toBe("step 13");
  });

  it("names a run of consecutive steps as a range", () => {
    expect(describeSteps([4, 5, 6])).toBe("steps 4–6");
  });

  it("lists separate runs with commas and 'and' before the last", () => {
    expect(describeSteps([1, 2, 3, 4, 5, 6, 14, 15, 16, 20])).toBe(
      "steps 1–6, 14–16 and 20",
    );
  });

  it("joins two separate runs with 'and'", () => {
    expect(describeSteps([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 15, 16])).toBe(
      "steps 1–12 and 15–16",
    );
  });

  it("says no steps for an empty list", () => {
    expect(describeSteps([])).toBe("no steps");
  });
});

describe("getClusterGraph with run 2", () => {
  const graph = getClusterGraph(run2, 18);

  it("gives every phase its number, kind label and steps", () => {
    expect(graph).not.toBeNull();
    expect(graph!.phases[3]).toMatchObject({
      index: 3,
      number: 4,
      kind: "verify",
      kindLabel: "Verify",
      steps: [15, 16],
      returnsTo: 0,
      loop: false,
      cluster: 0,
    });
  });

  it("names the phase's heading, return and accessible label", () => {
    const info = graph!.phases[3];
    expect(info.heading).toBe("Phase 4 · Verify · steps 15–16");
    expect(info.returnLabel).toBe("returns to Phase 1");
    expect(info.label).toBe("Phase 4, Verify, steps 15–16, returns to Phase 1");
  });

  it("gives a phase with no return no return label", () => {
    expect(graph!.phases[1].returnLabel).toBeNull();
    expect(graph!.phases[1].label).toBe("Phase 2, Explore, step 13");
  });

  it("names a cluster from its first phase and its steps", () => {
    const cluster = graph!.clusters[0];
    // Phase 1 has a concern, so the cluster's name says "AI concern".
    expect(cluster.label).toBe(
      "Reproduce, steps 1–12 and 15–16, 14 steps, 1 return, AI concern",
    );
    expect(cluster.summary).toBe(run2.phases![0].summary);
    expect(cluster.kind).toBe("reproduce");
    expect(cluster.phases).toEqual([0, 3]);
    expect(cluster.steps).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 15, 16,
    ]);
    expect(cluster.returns).toBe(1);
    expect(cluster.loops).toBe(0);
  });

  it("gives a single phase's concern to its cluster without a phase prefix", () => {
    expect(graph!.clusters[0].concerns).toEqual([run2.phases![0].concern]);
  });

  it("draws the arrows in order, each passed once and none two-way", () => {
    expect(graph!.arrows.map((arrow) => arrow.id)).toEqual([
      "task-0-normal",
      "0-1-normal",
      "0-3-normal",
      "1-2-normal",
      "2-0-return",
    ]);
    for (const arrow of graph!.arrows) {
      expect(arrow.count).toBe(1);
      expect(arrow.twoWay).toBe(false);
    }
  });

  it("records the step each pass went into, in run order", () => {
    const arrow = (id: string) => graph!.arrows.find((a) => a.id === id)!;
    // The task's pass goes into phase 1, the return into phase 4 (steps 15–16).
    expect(arrow("task-0-normal").at).toEqual([1]);
    expect(arrow("0-1-normal").at).toEqual([13]);
    expect(arrow("2-0-return").at).toEqual([15]);
  });

  it("maps each AEN to its phase and cluster, with -1 for the task", () => {
    expect(graph!.clusterOf[0]).toBe(-1);
    expect(graph!.phaseOf[0]).toBe(-1);
    expect(graph!.clusterOf[13]).toBe(1);
    expect(graph!.clusterOf[16]).toBe(0);
    expect(graph!.phaseOf[16]).toBe(3);
    expect(graph!.phaseOf).toHaveLength(18);
    expect(graph!.clusterOf).toHaveLength(18);
  });

  it("cuts a last step past the run's end to the last AEN", () => {
    const short = getClusterGraph(run2, 10);
    expect(short!.phaseOf).toHaveLength(10);
    expect(short!.phases[0].steps.at(-1)).toBe(9);
    expect(short!.phaseOf[9]).toBe(0);
  });

  it("clamps a pass into a phase cut away past the run's end to the last AEN", () => {
    // A 14-AEN run (indexes 0 to 13) has no step 14 to 17, so phases 2 to 4 have no steps.
    // Phase 3 (steps 15–16) is entered at 15, which is past the end, so its pass is at 13.
    const short = getClusterGraph(run2, 14);
    const back = short!.arrows.find((arrow) => arrow.id === "2-0-return");
    expect(back!.at).toEqual([13]);
    expect(short!.phases[3].steps).toEqual([]);
  });
});

describe("getClusterGraph with run 1", () => {
  const graph = getClusterGraph(run1, 37);

  it("labels a cluster with its returns, loops and concern", () => {
    // Phases 3, 4 and 6 return and phases 5 and 7 are loops, so 3 returns and 2 loops.
    const cluster = graph!.clusters[1];
    expect(cluster.label).toBe(
      "Explore, steps 11–12 and 15–36, 24 steps, 3 returns, 2 loops, AI concern",
    );
  });

  it("lists every phase's concern in the cluster, each with its phase number", () => {
    // Phases 5, 6 and 8 (indexes 4, 5 and 7) of cluster 1 have a concern.
    const cluster = graph!.clusters[1];
    expect(cluster.concerns).toEqual([
      `Phase 5: ${run1.phases![4].concern}`,
      `Phase 6: ${run1.phases![5].concern}`,
      `Phase 8: ${run1.phases![7].concern}`,
    ]);
  });

  it("labels the first cluster from the fixture, counting its loop as a loop only", () => {
    // Phase 3 is a loop back to phase 1, so it is a loop and no return.
    const cluster = graph!.clusters[0];
    expect(cluster.label).toBe(
      "Reproduce, steps 1–10 and 13–14, 12 steps, 1 loop, AI concern",
    );
    expect(cluster.returns).toBe(0);
    expect(cluster.loops).toBe(1);
  });

  it("keeps each phase's own concern on its info", () => {
    expect(graph!.phases[2].concern).toBe(run1.phases![2].concern);
    expect(graph!.phases[1].concern).toBeNull();
  });

  it("labels a loop phase with its loop reason", () => {
    const info = graph!.phases[2];
    expect(info.returnLabel).toBe("Loop");
    expect(
      info.label.startsWith(
        "Phase 3, Other, steps 13–14, loops back to Phase 1: ",
      ),
    ).toBe(true);
  });

  it("draws the arrows, each passed once and two-way except the task's", () => {
    expect(graph!.arrows.map((arrow) => arrow.id)).toEqual([
      "task-0-normal",
      "0-1-normal",
      "0-1-return",
      "1-0-loop",
    ]);
    for (const arrow of graph!.arrows) {
      expect(arrow.count).toBe(1);
    }
    // The task has no arrow back to it, so its arrow is one way.
    expect(graph!.arrows[0].twoWay).toBe(false);
    expect(graph!.arrows.slice(1).every((arrow) => arrow.twoWay)).toBe(true);
  });

  it("records the loop's step, which is the first step of the loop phase", () => {
    // Phase 3 (steps 13–14) is the loop, so the loop pass went into step 13.
    const loop = graph!.arrows.find((arrow) => arrow.id === "1-0-loop")!;
    expect(loop.at).toEqual([13]);
  });
});

describe("getClusterGraph with a repeated arrow", () => {
  // Cluster 0 is phases 0, 2 and 4; cluster 1 is phases 1 and 3. The run goes
  // from cluster 1 back to cluster 0 twice, so that arrow is passed twice.
  const answer = {
    phases: [
      phase("explore", 1, 1),
      phase("explore", 2, 2),
      phase("explore", 3, 3, 0),
      phase("explore", 4, 4, 1),
      phase("explore", 5, 5, 0),
    ],
    clusters: [
      [0, 2, 4],
      [1, 3],
    ],
  };

  it("adds a repeated arrow's count instead of drawing it twice", () => {
    const graph = getClusterGraph(answer, 6);
    const back = graph!.arrows.filter((arrow) => arrow.id === "1-0-return");
    expect(back).toHaveLength(1);
    expect(back[0].count).toBe(2);
  });

  it("keeps the step of each repeated pass, in run order", () => {
    const graph = getClusterGraph(answer, 6);
    // The passes go into phases 2 and 4, which start at steps 3 and 5.
    const back = graph!.arrows.find((arrow) => arrow.id === "1-0-return");
    expect(back!.at).toEqual([3, 5]);
  });
});

describe("getClusterGraph without phases", () => {
  it("returns null when there are no phases", () => {
    expect(getClusterGraph({ phases: null, clusters: null }, 5)).toBeNull();
  });

  it("returns null when there are no clusters", () => {
    expect(
      getClusterGraph({ phases: run2.phases, clusters: null }, 18),
    ).toBeNull();
  });
});

describe("countMatching", () => {
  it("counts the steps that aren't dimmed", () => {
    // Only step 2 is dimmed, so steps 1, 3 and 4 count.
    const dimmed = [true, false, true, false, false];
    expect(countMatching([1, 2, 3, 4], dimmed)).toBe(3);
  });
});

describe("openForJump", () => {
  // AEN 0 is the task (-1); AENs 1 and 2 are in box 0, AEN 3 in box 1.
  const clusterOf = [-1, 0, 0, 1];

  it("opens the closed box of the jumped step", () => {
    expect([...openForJump(new Set(), clusterOf, 2)]).toEqual([0]);
    expect([...openForJump(new Set([0]), clusterOf, 3)]).toEqual([0, 1]);
  });

  it("returns the same set when the box is open already, or for the task", () => {
    const open = new Set([0]);
    expect(openForJump(open, clusterOf, 1)).toBe(open);
    expect(openForJump(open, clusterOf, 0)).toBe(open);
  });

  it("doesn't change the open boxes for the task's own step", () => {
    const open = new Set<number>();
    expect(openForJump(open, clusterOf, 0)).toBe(open);
  });

  it("never mutates the set it is given", () => {
    const open = new Set<number>();
    openForJump(open, clusterOf, 3);
    expect(open.size).toBe(0);
  });
});

describe("getGraphTarget", () => {
  const graph = getClusterGraph(run2, 18)!;

  it("gives the task for AEN 0", () => {
    expect(getGraphTarget(0, graph, new Set())).toEqual({ kind: "task" });
  });

  it("gives the step's node when its cluster is open", () => {
    expect(getGraphTarget(16, graph, new Set([0]))).toEqual({
      kind: "step",
      index: 16,
    });
  });

  it("gives the cluster's box when its cluster is closed", () => {
    expect(getGraphTarget(16, graph, new Set([1]))).toEqual({
      kind: "box",
      cluster: 0,
    });
  });
});

describe("getClusterGraph counts returns apart from loops", () => {
  // One cluster of four phases: phase 2 returns once, phases 3 and 4 are loops that return.
  const answer = {
    phases: [
      phase("explore", 1, 1),
      phase("change", 2, 2, 0),
      phase("verify", 3, 3, 0, { loop: true, loop_reason: "Back to start" }),
      phase("verify", 4, 4, 1, { loop: true }),
    ],
    clusters: [[0, 1, 2, 3]],
  };

  it("counts a return that is not a loop as a return, and each loop apart", () => {
    const cluster = getClusterGraph(answer, 5)!.clusters[0];
    expect(cluster.returns).toBe(1);
    expect(cluster.loops).toBe(2);
    expect(cluster.label).toBe(
      "Explore, steps 1–4, 4 steps, 1 return, 2 loops",
    );
  });
});

describe("getClusterGraph concerns", () => {
  // Phases 1 and 3 have a concern; phase 2 has none. They share one cluster.
  const answer = {
    phases: [
      phase("explore", 1, 1, null, { concern: "Reads the wrong file" }),
      phase("change", 2, 2),
      phase("verify", 3, 3, null, { concern: "Tests were skipped" }),
    ],
    clusters: [[0, 1, 2]],
  };

  it("keeps the box as needing checking when any of its phases has a concern", () => {
    const cluster = getClusterGraph(answer, 4)!.clusters[0];
    expect(cluster.label).toBe("Explore, steps 1–3, 3 steps, AI concern");
  });

  it("lists each phase's concern, prefixed with its phase number when there is more than one", () => {
    const cluster = getClusterGraph(answer, 4)!.clusters[0];
    expect(cluster.concerns).toEqual([
      "Phase 1: Reads the wrong file",
      "Phase 3: Tests were skipped",
    ]);
  });

  it("gives the numbers of the phases with a concern, counted from 1", () => {
    const cluster = getClusterGraph(answer, 4)!.clusters[0];
    expect(cluster.concernPhases).toEqual([1, 3]);
  });

  it("gives a cluster with no concerns an empty list and no 'AI concern'", () => {
    const clean = getClusterGraph(
      {
        phases: [phase("explore", 1, 1), phase("change", 2, 2)],
        clusters: [[0, 1]],
      },
      3,
    )!.clusters[0];
    expect(clean.concerns).toEqual([]);
    expect(clean.concernPhases).toEqual([]);
    expect(clean.label).toBe("Explore, steps 1–2, 2 steps");
  });

  it("ignores a phase whose concern is only whitespace", () => {
    const blank = getClusterGraph(
      {
        phases: [phase("explore", 1, 1, null, { concern: "  " })],
        clusters: [[0]],
      },
      2,
    )!.clusters[0];
    expect(blank.concerns).toEqual([]);
  });
});

describe("describeConcernPhases", () => {
  it("names one phase to check", () => {
    expect(describeConcernPhases([2])).toBe("Check phase 2");
  });

  it("joins two phases with 'and'", () => {
    expect(describeConcernPhases([1, 3])).toBe("Check phases 1 and 3");
  });

  it("lists more phases with commas and 'and' before the last", () => {
    expect(describeConcernPhases([1, 3, 4])).toBe("Check phases 1, 3 and 4");
  });
});

describe("describeStepList", () => {
  it("names one step and lists several with 'and' before the last", () => {
    expect(describeStepList([13])).toBe("step 13");
    expect(describeStepList([14, 22, 30])).toBe("steps 14, 22 and 30");
  });

  it("lists single steps, not ranges, in the order given", () => {
    expect(describeStepList([4, 5, 6])).toBe("steps 4, 5 and 6");
  });

  it("lists every step when there are five or fewer", () => {
    expect(describeStepList([1, 2, 3, 4, 5], { max: 5 })).toBe(
      "steps 1, 2, 3, 4 and 5",
    );
  });

  it("cuts a longer list to the first max - 1 and says how many are left", () => {
    expect(describeStepList([1, 2, 3, 4, 5, 6], { max: 5 })).toBe(
      "steps 1, 2, 3, 4, … and 2 more",
    );
  });

  it("lists every step when no max is given", () => {
    expect(describeStepList([1, 2, 3, 4, 5, 6, 7])).toBe(
      "steps 1, 2, 3, 4, 5, 6 and 7",
    );
  });

  it("says no steps for an empty list", () => {
    expect(describeStepList([])).toBe("no steps");
  });
});
