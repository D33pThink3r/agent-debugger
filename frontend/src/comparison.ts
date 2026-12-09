// The comparison of two runs (#20): the backend aligns their steps (GET /api/runs/compare,
// #19); these are the words the comparison and the run library show for it.
import { getStepTitle } from "./aens";
import type { PairMatch, Phase, StepPair } from "./api";
import { describeSteps } from "./clusters";
import { CHOOSE, lowerFirst, NO_OTHER_RUN, plural } from "./text";

// A comparison is of exactly two runs, A and B, in the address's order.
export const COMPARED_COUNT = 2;
// A compared run: its place in the address, A (0) or B (1).
export type RunSide = 0 | 1;
export const RUN_SIDES: RunSide[] = [0, 1];
// Each side's letter: in its name ("Run A") and in a comparison's address (?run=A).
export const RUN_LETTERS: Record<RunSide, string> = { 0: "A", 1: "B" };

// "Run A", "Run B": the compared runs' names in the comparison and the run sidebar.
export function getRunName(side: RunSide): string {
  return `Run ${RUN_LETTERS[side]}`;
}

// A row of a comparison, of steps (StepPair) or of phases (PhasePair, #63): what each run has
// in it, as its index in that run (a step's position, a phase's index), or null.
interface Pair {
  a: number | null;
  b: number | null;
  match: PairMatch;
}

// What a comparison's row holds: steps (#20) or phases (#63).
export type ComparedItem = "step" | "phase";

// Moves a run's side of the step rows to its step (a step number, from 1), as choosing a phase
// or an analysis's off-track link does (#63). False when that run has no such step.
export type ChooseStep = (side: RunSide, step: number) => boolean;

// A pair's step or phase on one side, as its index in that run, or null where that run has
// none.
export function getPairPosition(pair: Pair, side: RunSide): number | null {
  return side === 0 ? pair.a : pair.b;
}

// Whether a pair is one of the differences: anything but the same step label, or matching
// phases, in both runs.
export function isDifference(pair: Pair): boolean {
  return pair.match !== "same";
}

// "Phase 2": a phase's title, from its index (from 0).
export function getPhaseTitle(index: number): string {
  return `Phase ${index + 1}`;
}

// A pair in words: "Step 7 in both runs", "Step 7 in Run A, step 9 in Run B" or "Step 3,
// only in Run B". Each run numbers its own steps, so the numbers can differ. getTitle names a
// row's item from its index: getStepTitle by default, getPhaseTitle for phases ("Phase 2 in
// both runs").
export function describePair(
  pair: Pair,
  getTitle: (index: number) => string = getStepTitle,
): string {
  const [a, b] = RUN_SIDES.map((side) => getPairPosition(pair, side));
  if (a !== null && b !== null) {
    return a === b
      ? `${getTitle(a)} in both runs`
      : `${getTitle(a)} in ${getRunName(0)}, ${lowerFirst(getTitle(b))} in ${getRunName(1)}`;
  }
  const side: RunSide = a === null ? 1 : 0;
  const only = getPairPosition(pair, side);
  if (only === null) throw new Error("A pair has at least one step.");
  return `${getTitle(only)}, ${lowerFirst(describeOnlyIn(side))}`;
}

// "No matching step in Run A": across from a step only the other run has. "No matching phase
// in Run A" with item "phase".
export function describeMissing(
  side: RunSide,
  item: ComparedItem = "step",
): string {
  return `No matching ${item} in ${getRunName(side)}`;
}

// "Steps 5–9" or "Step 5": the steps a phase covers.
export function describePhaseSteps(phase: Phase): string {
  const steps = [];
  for (let step = phase.first_step; step <= phase.last_step; step++) {
    steps.push(step);
  }
  const text = describeSteps(steps);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// "Run B has no step 999": a step a phase or an address asks for that the run doesn't have
// (#63), in words on both of the comparison's views.
export function describeMissingStep(side: RunSide, step: number): string {
  return `${getRunName(side)} has no step ${step}`;
}

// The index of the step row that holds a run's step (its position), so choosing a phase can
// move to its first step (#63); -1 if no row holds it.
export function findStepRow(
  pairs: StepPair[],
  side: RunSide,
  position: number,
): number {
  return pairs.findIndex((pair) => getPairPosition(pair, side) === position);
}

// "Only in Run B": a step only that run has.
export function describeOnlyIn(side: RunSide): string {
  return `Only in ${getRunName(side)}`;
}

// Whether a comparison's address holds both runs, Run A and Run B.
export function isRunPair(ids: number[]): ids is [number, number] {
  return ids.length === COMPARED_COUNT;
}

// Whether two runs are of one task: the backend compares only those (#19).
export function sameTask(
  a: { instance_id: string },
  b: { instance_id: string },
): boolean {
  return a.instance_id === b.instance_id;
}

// A run in a list to pick from, and whether it can be picked now.
export interface PickableRun<T> {
  run: T;
  pickable: boolean;
}

// The runs to pick the second run from, once a first run is picked (the run library, the
// run sidebar and the comparison's dropdowns, #20): the picked run first, then the other
// runs of its task in their order, then the rest, which can't be picked, since the backend
// compares only runs of one task (§2 error prevention). Before a pick, every run in its
// order, but the only run of its task can't be picked: there is nothing to compare it with.
export function arrangeForPicking<
  T extends { id: number; instance_id: string },
>(runs: T[], picked: number | null): PickableRun<T>[] {
  const first = runs.find((run) => run.id === picked);
  if (!first) {
    const counts = new Map<string, number>();
    for (const { instance_id } of runs) {
      counts.set(instance_id, (counts.get(instance_id) ?? 0) + 1);
    }
    return runs.map((run) => ({
      run,
      pickable: (counts.get(run.instance_id) ?? 0) > 1,
    }));
  }
  return [
    { run: first, pickable: true },
    ...runs
      .filter((run) => run !== first && sameTask(run, first))
      .map((run) => ({ run, pickable: true })),
    ...runs
      .filter((run) => !sameTask(run, first))
      .map((run) => ({ run, pickable: false })),
  ];
}

// The runs of an arrangeForPicking list that can be picked, without `picked` itself: the
// first run's choices, or once it is picked, the second run's.
export function getPickable<T extends { id: number }>(
  runs: PickableRun<T>[],
  picked: number | null = null,
): T[] {
  return runs
    .filter(({ run, pickable }) => pickable && run.id !== picked)
    .map(({ run }) => run);
}

// What to do until two runs are picked, in the run library's hint and the run sidebar's
// title: short, so it stays on one line, and announced (§1 live updates). `runs`: the
// arrangeForPicking list for `picked`, the first run picked, if any.
export function describeSelection(
  runs: PickableRun<{ id: number }>[],
  picked: number | null,
): string {
  if (picked === null) return `${CHOOSE} ${plural(COMPARED_COUNT, "run")}`;
  return getPickable(runs, picked).length > 0
    ? `${CHOOSE} ${plural(COMPARED_COUNT - 1, "more run")}`
    : NO_OTHER_RUN;
}
