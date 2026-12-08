// The outcome summary's and the reference fix's words (C3): step ranges and the distance
// between the final patch and the reference fix. Pure, so the tests check them directly.
import { stepNumber } from "./aens";
import type { ReferenceComparison, RejectedAttempt } from "./api";

// Consecutive positions, as one run of steps: positions 15 to 34 are Steps 16–35.
export interface StepRange {
  first: number; // position, from 0
  last: number;
}

// Positions in order, each run of consecutive ones collapsed into one range.
export function stepRanges(positions: number[]): StepRange[] {
  const sorted = [...new Set(positions)].sort((a, b) => a - b);
  const ranges: StepRange[] = [];
  for (const position of sorted) {
    const last = ranges.at(-1);
    if (last && position === last.last + 1) last.last = position;
    else ranges.push({ first: position, last: position });
  }
  return ranges;
}

// "Step 13", or "Steps 16–35" with an en dash, as the UI numbers steps.
export function rangeLabel({ first, last }: StepRange): string {
  return first === last
    ? `Step ${stepNumber(first)}`
    : `Steps ${stepNumber(first)}–${stepNumber(last)}`;
}

// The ranges of a hunk's edits with one result: the edits the editor refused ("rejected"),
// or those with no output recorded ("outcome_unknown"), which are two different things
// and so are never mixed in one range.
export function attemptRanges(
  attempts: RejectedAttempt[],
  result: RejectedAttempt["result"],
): StepRange[] {
  return stepRanges(
    attempts
      .filter((attempt) => attempt.result === result)
      .map((attempt) => attempt.position),
  );
}

// Python's round(): halves go to the even neighbour, as backend/summary.py rounds the
// headline's distance, so the tab and the headline say the same number.
function roundHalfEven(value: number, step: number): number {
  const scaled = value / step;
  const floor = Math.floor(scaled);
  const rounded =
    scaled - floor === 0.5
      ? floor % 2 === 0
        ? floor
        : floor + 1
      : Math.round(scaled);
  return rounded * step;
}

// A distance in lines, rounded and written as summary.about writes it in the headline: to
// two significant digits from 100 on, since the hunks' context lines make the exact number
// meaningless, and without a thousands separator. 803 → 800.
export function aboutLines(lines: number): string {
  const shown =
    lines >= 100
      ? roundHalfEven(lines, 10 ** (String(lines).length - 2))
      : lines;
  return `About ${shown} ${shown === 1 ? "line" : "lines"} apart`;
}

// Where a file of the final patch is against the reference fix, in words.
export function describePlacement(
  file: ReferenceComparison["files"][number],
): string {
  if (!file.in_reference) return "Only in the final patch";
  if (!file.in_final_patch) return "Only in the reference fix";
  if (file.overlaps) return "Same region";
  // Missing data is named, never guessed (plan §1).
  return file.distance_lines === null
    ? "Distance not recorded"
    : aboutLines(file.distance_lines);
}
