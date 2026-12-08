import { expect, it } from "vitest";
import {
  aboutLines,
  attemptRanges,
  describePlacement,
  rangeLabel,
  stepRanges,
} from "../src/outcomeText";

it("collapses consecutive positions into ranges, as the UI numbers steps", () => {
  expect(stepRanges([20, 15, 16, 17, 12, 17]).map(rangeLabel)).toEqual([
    "Step 13",
    "Steps 16–18",
    "Step 21",
  ]);
  expect(stepRanges([])).toEqual([]);
});

it("keeps rejected edits and edits with no output recorded in ranges of their own", () => {
  const attempts = [
    ...Array.from({ length: 20 }, (_, i) => ({
      position: 15 + i,
      result: "rejected" as const,
    })),
    { position: 35, result: "outcome_unknown" as const },
  ];
  expect(attemptRanges(attempts, "rejected").map(rangeLabel)).toEqual([
    "Steps 16–35",
  ]);
  expect(attemptRanges(attempts, "outcome_unknown").map(rangeLabel)).toEqual([
    "Step 36",
  ]);
  expect(attemptRanges([], "rejected")).toEqual([]);
});

// The same words as backend/summary.py's about(), so the tab and the headline agree.
it.each([
  [803, "About 800 lines apart"],
  [7, "About 7 lines apart"],
  [1, "About 1 line apart"],
  [125, "About 120 lines apart"],
  [135, "About 140 lines apart"],
  [1234, "About 1200 lines apart"],
])("rounds a distance of %i lines", (lines, words) => {
  expect(aboutLines(lines)).toBe(words);
});

it.each([
  [{ in_final_patch: true, in_reference: false }, "Only in the final patch"],
  [{ in_final_patch: false, in_reference: true }, "Only in the reference fix"],
  [{ overlaps: true, distance_lines: 0 }, "Same region"],
  [{ distance_lines: 803 }, "About 800 lines apart"],
  [{ distance_lines: null }, "Distance not recorded"],
])("describes a file's place against the reference fix (%#)", (file, words) => {
  expect(
    describePlacement({
      path: "a.py",
      in_final_patch: true,
      in_reference: true,
      overlaps: false,
      distance_lines: null,
      ...file,
    }),
  ).toBe(words);
});
