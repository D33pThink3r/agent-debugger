import { describe, expect, it } from "vitest";
import {
  comparePath,
  getChosenRuns,
  getPageRuns,
  matchRunRoute,
  readStep,
  runRoutePath,
  withStep,
  writeStep,
} from "../src/routes";

describe("comparePath", () => {
  it("holds both run ids, in order", () => {
    expect(comparePath(3, 17)).toBe("/compare/3/17");
  });

  it("holds the runs chosen so far", () => {
    expect(comparePath(3)).toBe("/compare/3");
    expect(comparePath()).toBe("/compare");
  });
});

describe("getChosenRuns", () => {
  it("is the runs a comparison's address holds, in order", () => {
    expect(getChosenRuns({})).toEqual([]);
    expect(getChosenRuns({ runA: "3" })).toEqual([3]);
    expect(getChosenRuns({ runA: "17", runB: "3" })).toEqual([17, 3]);
  });

  it("is null for a broken id", () => {
    expect(getChosenRuns({ runA: "3", runB: "x" })).toBeNull();
  });
});

describe("getPageRuns", () => {
  it("is the run of a run page and of its graph page", () => {
    expect(getPageRuns("/runs/5")).toEqual({ runs: [5], comparison: false });
    expect(getPageRuns(runRoutePath("graph", 5))).toEqual({
      runs: [5],
      comparison: false,
    });
  });

  it("is a comparison's runs chosen so far, in the address's order", () => {
    expect(getPageRuns(comparePath(17, 3))).toEqual({
      runs: [17, 3],
      comparison: true,
    });
    expect(getPageRuns(comparePath(17))).toEqual({
      runs: [17],
      comparison: true,
    });
    expect(getPageRuns(comparePath())).toEqual({ runs: [], comparison: true });
  });

  it("is null for a page that shows no run, or an address with a broken id", () => {
    expect(getPageRuns("/runs")).toBeNull();
    expect(getPageRuns("/runs/05")).toBeNull();
    expect(getPageRuns("/compare/3/x")).toBeNull();
    expect(getPageRuns("/runs/05/graph")).toBeNull();
  });
});

describe("runRoutePath and matchRunRoute", () => {
  it("builds the address of each of a run's pages", () => {
    expect(runRoutePath("run", 5)).toBe("/runs/5");
    expect(runRoutePath("graph", 5)).toBe("/runs/5/graph");
  });

  it("reads which of a run's pages an address shows", () => {
    expect(matchRunRoute("/runs/5")).toBe("run");
    expect(matchRunRoute("/runs/5/graph")).toBe("graph");
  });

  it("reads neither page for other addresses or a bad run id", () => {
    expect(matchRunRoute("/runs")).toBeNull();
    expect(matchRunRoute("/")).toBeNull();
    expect(matchRunRoute("/runs/0x10")).toBeNull();
    expect(matchRunRoute("/runs/abc/graph")).toBeNull();
  });
});

describe("readStep", () => {
  // A run with the task and 4 steps: AENs 0 to 4.
  const total = 5;

  it("reads the AEN's index", () => {
    expect(readStep("0", total)).toBe(0);
    expect(readStep("3", total)).toBe(3);
    expect(readStep("4", total)).toBe(4);
  });

  it("opens on the task when the step is missing", () => {
    expect(readStep(null, total)).toBe(0);
    expect(readStep("", total)).toBe(0);
  });

  it("opens on the task when the step is out of range", () => {
    expect(readStep("5", total)).toBe(0);
    expect(readStep("999", total)).toBe(0);
    expect(readStep("-1", total)).toBe(0);
  });

  it("opens on the task when the step is not a number", () => {
    for (const value of ["abc", "2.5", "1e1", "0x2", " 2", "02", "+2"]) {
      expect(readStep(value, total)).toBe(0);
    }
  });
});

describe("writeStep", () => {
  it("sets the step and keeps the other parameters", () => {
    const params = writeStep(new URLSearchParams("a=1&step=2"), 7);
    expect(params.get("step")).toBe("7");
    expect(params.get("a")).toBe("1");
  });

  it("writes the task as 0", () => {
    expect(writeStep(new URLSearchParams(), 0).toString()).toBe("step=0");
  });

  it("reads back what it wrote", () => {
    const params = writeStep(new URLSearchParams(), 3);
    expect(readStep(params.get("step"), 5)).toBe(3);
  });
});

describe("withStep", () => {
  it("links both pages to the same centre AEN", () => {
    expect(withStep(runRoutePath("run", 5), 3)).toBe("/runs/5?step=3");
    expect(withStep(runRoutePath("graph", 5), 3)).toBe("/runs/5/graph?step=3");
    expect(withStep(runRoutePath("graph", 5), 0)).toBe("/runs/5/graph?step=0");
  });
});
