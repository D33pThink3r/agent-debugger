import { describe, expect, it } from "vitest";
import type { Aen } from "../src/aens";
import type { Step, StepKind, StepResult } from "../src/api";
import {
  getAvailableChips,
  getDimmed,
  NO_HIGHLIGHT,
} from "../src/graphHighlight";
import { getRunStats } from "../src/runStats";

function step(
  position: number,
  kind: StepKind,
  result: StepResult | null,
): Step {
  return { position, kind, text: "", command: null, output: null, result };
}

// Task, Edit ok, Command error, Command unknown (missing result), Edit error.
const RUN: Aen[] = [
  { kind: "user_input", text: "Fix memset" },
  step(0, "edit", "success"),
  step(1, "command", "error"),
  step(2, "command", null),
  step(3, "edit", "error"),
];

// The chips show these totals: each kind's chip its kind's count, each result's chip its
// result's count. The task is no step, so it has no result and only user input counts it.
describe("getRunStats", () => {
  it("counts the run's steps per kind and per result", () => {
    expect(getRunStats(RUN)).toEqual({
      steps: 4,
      kinds: {
        edit: 2,
        command: 2,
        function_call: 0,
        message: 0,
        user_input: 1,
      },
      results: { success: 1, error: 2, unknown: 1 },
    });
  });
});

describe("getDimmed", () => {
  it("dims nothing while no chip is on", () => {
    expect(getDimmed(RUN, NO_HIGHLIGHT)).toEqual([
      false,
      false,
      false,
      false,
      false,
    ]);
  });

  it("dims the task and every step that isn't one of the chosen kinds", () => {
    const highlight = { kinds: ["edit" as const], results: [] };
    expect(getDimmed(RUN, highlight)).toEqual([true, false, true, true, false]);
  });

  it("combines chips in one group with OR", () => {
    const highlight = {
      kinds: [],
      results: ["error" as const, "unknown" as const],
    };
    expect(getDimmed(RUN, highlight)).toEqual([
      true,
      true,
      false,
      false,
      false,
    ]);
  });

  it("combines the two groups with AND", () => {
    // Commands that failed: only step index 2.
    const highlight = {
      kinds: ["command" as const],
      results: ["error" as const],
    };
    expect(getDimmed(RUN, highlight)).toEqual([true, true, false, true, true]);
  });
});

describe("getAvailableChips", () => {
  it("offers every chip that has a step while no chip is on", () => {
    expect(getAvailableChips(RUN, NO_HIGHLIGHT)).toEqual({
      kinds: {
        edit: true,
        command: true,
        function_call: false,
        message: false,
      },
      results: { success: true, error: true, unknown: true },
    });
  });

  it("leaves out a kind that has no step with a chosen result", () => {
    // No command succeeded, so Command would match nothing with Success on.
    const highlight = { kinds: [], results: ["success" as const] };
    expect(getAvailableChips(RUN, highlight).kinds).toEqual({
      edit: true,
      command: false,
      function_call: false,
      message: false,
    });
  });

  it("leaves out a result that no step of a chosen kind has", () => {
    const highlight = { kinds: ["command" as const], results: [] };
    expect(getAvailableChips(RUN, highlight).results).toEqual({
      success: false,
      error: true,
      unknown: true,
    });
  });

  it("doesn't narrow a group by its own chips, which combine with OR", () => {
    // Edit on: Command still adds steps, so it stays available.
    const highlight = { kinds: ["edit" as const], results: [] };
    expect(getAvailableChips(RUN, highlight).kinds.command).toBe(true);
  });
});
