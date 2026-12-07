import { isTask, type Aen } from "./aens";
import type { StepKind, StepResult } from "./api";
import { KIND_ORDER } from "./stepKinds";
import { getResult, RESULTS } from "./stepResults";

// The graph page's Kind chips, in the run overview's order without the task's kind.
export const KIND_CHIPS = KIND_ORDER.filter(
  (kind): kind is StepKind => kind !== "user_input",
);

// The chips that are on. An empty group doesn't narrow anything down.
export interface Highlight {
  kinds: StepKind[];
  results: StepResult[];
}

export const NO_HIGHLIGHT: Highlight = { kinds: [], results: [] };

export function isHighlightOn(highlight: Highlight): boolean {
  return highlight.kinds.length > 0 || highlight.results.length > 0;
}

// Within a group the chips combine with OR, and the two groups with AND. While any chip is
// on, the task matches none.
function matches(aen: Aen, highlight: Highlight): boolean {
  if (!isHighlightOn(highlight)) return true;
  if (isTask(aen)) return false;
  const { kinds, results } = highlight;
  const kindMatches = kinds.length === 0 || kinds.includes(aen.kind);
  const resultMatches =
    results.length === 0 || results.includes(getResult(aen));
  return kindMatches && resultMatches;
}

export interface AvailableChips {
  kinds: Record<StepKind, boolean>;
  results: Record<StepResult, boolean>;
}

// Which chips can be turned on: those that would match at least one step together with
// the chips on in the other group. A group's own chips don't count, since they combine
// with OR, so another chip there only adds steps. With Error on in a run with no failed
// function call, Function call can't be turned on (#51).
export function getAvailableChips(
  aens: Aen[],
  { kinds, results }: Highlight,
): AvailableChips {
  const steps = aens.filter((aen) => !isTask(aen));
  return {
    kinds: Object.fromEntries(
      KIND_CHIPS.map((kind) => [
        kind,
        steps.some(
          (step) =>
            step.kind === kind &&
            (results.length === 0 || results.includes(getResult(step))),
        ),
      ]),
    ) as Record<StepKind, boolean>,
    results: Object.fromEntries(
      RESULTS.map((result) => [
        result,
        steps.some(
          (step) =>
            getResult(step) === result &&
            (kinds.length === 0 || kinds.includes(step.kind)),
        ),
      ]),
    ) as Record<StepResult, boolean>,
  };
}

// Whether an AEN in `lane` is left out while `highlighted` is the lane whose name is under
// the pointer or focused (null: none is).
export function isOutsideLane(
  highlighted: number | null,
  lane: number,
): boolean {
  return highlighted !== null && lane !== highlighted;
}

// Whether a line is left out while `highlighted` is the highlighted lane: it stays bright
// only while both of its ends, in `lanes`, are in that lane.
export function isEdgeOutsideLane(
  highlighted: number | null,
  lanes: [number, number],
): boolean {
  return lanes.some((lane) => isOutsideLane(highlighted, lane));
}

// Which AENs the graph dims: those the chips don't match, and while a lane is highlighted,
// those in the other lanes. Dimmed, never hidden, so the columns still show time and the
// file links stay whole.
export function getDimmed(
  aens: Aen[],
  laneOf: number[],
  highlight: Highlight,
  lane: number | null,
): boolean[] {
  return aens.map(
    (aen, index) =>
      !matches(aen, highlight) || isOutsideLane(lane, laneOf[index]),
  );
}

// A line, a file link or "comes next", stays bright only when both of its ends do.
export function isEdgeDimmed(
  dimmed: boolean[],
  from: number,
  to: number,
): boolean {
  return dimmed[from] || dimmed[to];
}

// How many steps each lane holds, for its name's accessible name ("memset.py, 4 steps").
export function getLaneStepCounts(
  aens: Aen[],
  laneOf: number[],
  laneCount: number,
): number[] {
  const counts = new Array<number>(laneCount).fill(0);
  aens.forEach((aen, index) => {
    if (!isTask(aen)) counts[laneOf[index]] += 1;
  });
  return counts;
}
