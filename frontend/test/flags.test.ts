import { expect, it } from "vitest";
import type { Flag } from "../src/api";
import {
  compareFlagStarts,
  describeFlagSteps,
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

it("puts a streak's parent before the streak at the same start", () => {
  const streak = { ...flag([0, 1, 2]), detector: "error_streak" };
  const cascade = { ...flag([0, 1, 2, 9]), id: 2 };
  const rejected = { ...flag([0, 1, 2]), id: 3, detector: "rejected_edits" };

  expect([streak, cascade, rejected].sort(compareFlagStarts)).toEqual([
    rejected,
    cascade,
    streak,
  ]);
});

it("names an AI concern as its own detector, and only that one", () => {
  const concern = { ...flag([3]), detector: "ai_phases" };
  const streak = { ...flag([3]), detector: "error_streak" };
  expect(isAiFlag(concern)).toBe(true);
  expect(isAiFlag(streak)).toBe(false);
  expect(flagLabel(concern)).toBe("AI concern");
  expect(flagLabel(streak)).toBe("Error streak");
});

it("lower-cases a rule's label inside a sentence, but keeps AI", () => {
  const concern = { ...flag([3]), detector: "ai_phases" };
  const streak = { ...flag([3]), detector: "error_streak" };
  expect(flagLabelInText(streak)).toBe("error streak");
  expect(flagLabelInText(concern)).toBe("AI concern");
});

it("names the reverted edit flag in words (#25)", () => {
  expect(flagLabel({ ...flag([1, 2]), detector: "reverted_edit" })).toBe(
    "Reverted edit",
  );
});
