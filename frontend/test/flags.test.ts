import { expect, it } from "vitest";
import type { Flag } from "../src/api";
import {
  compareFlagStarts,
  describeFlagSteps,
  describeStepNumbers,
  flagLabel,
  flagLabelInText,
  isAiFlag,
} from "../src/flags";

function flag(step_positions: number[]): Flag {
  return {
    id: 1,
    detector: "error_cascade",
    step_positions,
    summary: "",
    verdict: null,
  };
}

it("names a flag's steps as a range only when they are consecutive", () => {
  expect(describeFlagSteps(flag([4]))).toBe("Step 5");
  expect(describeFlagSteps(flag([31, 32, 33]))).toBe("Steps 32 to 34");
  expect(describeFlagSteps(flag([0, 28, 31, 40]))).toBe(
    "Steps 1, 29, 32 and 41",
  );
  expect(describeFlagSteps(flag([0, 1]))).toBe("Steps 1 and 2");
  expect(describeFlagSteps(flag([0, 9, 19, 29, 39]))).toBe(
    "Steps 1, 10, 20, 30 and 40",
  );
  expect(describeFlagSteps(flag([0, 9, 19, 29, 39, 49, 59]))).toBe(
    "Steps 1, 10, 20, 30, 40 and 2 more",
  );
});

it("orders flags by their first step, then by id", () => {
  const cascade = { ...flag([0, 1, 2, 9]), id: 2 };
  const rejected = { ...flag([0, 1, 2]), id: 3, detector: "rejected_edits" };
  const later = { ...flag([4]), id: 1 };

  expect([later, rejected, cascade].sort(compareFlagStarts)).toEqual([
    cascade,
    rejected,
    later,
  ]);
});

it("names a claim's steps as a range when they are consecutive", () => {
  expect(describeStepNumbers([16, 17, 18, 19])).toBe("Steps 16 to 19");
  expect(describeStepNumbers([13, 15])).toBe("Steps 13 and 15");
});

it("names an AI concern as its own detector, and only that one", () => {
  const concern = { ...flag([3]), detector: "ai_phases" };
  const rejected = { ...flag([3]), detector: "rejected_edits" };
  expect(isAiFlag(concern)).toBe(true);
  expect(isAiFlag(rejected)).toBe(false);
  expect(flagLabel(concern)).toBe("AI concern");
  expect(flagLabel(rejected)).toBe("Rejected edits");
});

it("lower-cases a rule's label inside a sentence, but keeps AI", () => {
  const concern = { ...flag([3]), detector: "ai_phases" };
  const rejected = { ...flag([3]), detector: "rejected_edits" };
  expect(flagLabelInText(rejected)).toBe("rejected edits");
  expect(flagLabelInText(concern)).toBe("AI concern");
});

it("names the reverted edit flag in words (#25)", () => {
  expect(flagLabel({ ...flag([1, 2]), detector: "reverted_edit" })).toBe(
    "Reverted edit",
  );
});
