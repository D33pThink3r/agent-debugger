import { describe, expect, it } from "vitest";
import type { PairMatch, StepPair } from "../src/api";
import {
  arrangeForPicking,
  describePair,
  describeSelection,
  getPickable,
  sameTask,
} from "../src/comparison";

function pair(a: number | null, b: number | null, match: PairMatch): StepPair {
  return { a, b, label_a: null, label_b: null, match };
}

describe("describePair", () => {
  it("names the pair's steps, with each run's number where they differ", () => {
    expect(describePair(pair(6, 6, "different"))).toBe("Step 7 in both runs");
    expect(describePair(pair(6, 8, "different"))).toBe(
      "Step 7 in Run A, step 9 in Run B",
    );
  });

  it("says which run has a step the other doesn't", () => {
    expect(describePair(pair(null, 2, "only_b"))).toBe("Step 3, only in Run B");
    expect(describePair(pair(0, null, "only_a"))).toBe("Step 1, only in Run A");
  });
});

describe("arrangeForPicking", () => {
  const runs = [
    { id: 11, instance_id: "azure" },
    { id: 10, instance_id: "melevir" },
    { id: 9, instance_id: "melevir" },
    { id: 8, instance_id: "azure" },
    { id: 7, instance_id: "lexicon" },
  ];
  const arranged = (picked: number | null) =>
    arrangeForPicking(runs, picked).map(({ run, pickable }) => [
      run.id,
      pickable,
    ]);

  it("keeps every run in order until one is picked, with a task's only run out of reach", () => {
    expect(arranged(null)).toEqual([
      [11, true],
      [10, true],
      [9, true],
      [8, true],
      [7, false],
    ]);
  });

  it("puts the picked run first, then its task's other runs, then the rest out of reach", () => {
    expect(arranged(9)).toEqual([
      [9, true],
      [10, true],
      [11, false],
      [8, false],
      [7, false],
    ]);
  });
});

describe("getPickable", () => {
  const runs = [
    { id: 10, instance_id: "melevir" },
    { id: 9, instance_id: "melevir" },
    { id: 7, instance_id: "lexicon" },
  ];

  it("is the runs that can be picked, without the picked run", () => {
    expect(getPickable(arrangeForPicking(runs, null)).map((r) => r.id)).toEqual(
      [10, 9],
    );
    expect(getPickable(arrangeForPicking(runs, 9), 9).map((r) => r.id)).toEqual(
      [10],
    );
  });
});

describe("describeSelection", () => {
  const runs = [
    { id: 10, instance_id: "melevir" },
    { id: 9, instance_id: "melevir" },
    { id: 7, instance_id: "lexicon" },
  ];
  const describe = (picked: number | null) =>
    describeSelection(arrangeForPicking(runs, picked), picked);

  it("says how many runs are still to choose", () => {
    expect(describe(null)).toBe("Choose 2 runs");
    expect(describe(10)).toBe("Choose 1 more run");
  });

  it("says when the picked run's task has no other run", () => {
    expect(describe(7)).toBe("No other run of this task");
  });
});

describe("sameTask", () => {
  it("is whether two runs are of one task", () => {
    expect(sameTask({ instance_id: "azure" }, { instance_id: "azure" })).toBe(
      true,
    );
    expect(sameTask({ instance_id: "azure" }, { instance_id: "melevir" })).toBe(
      false,
    );
  });
});
