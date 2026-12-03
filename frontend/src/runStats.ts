import { isTask, type Aen, type AenKind } from "./aens";
import type { StepResult } from "./api";
import { KIND_ORDER } from "./stepKinds";
import { getResult, RESULTS } from "./stepResults";

export interface RunStats {
  steps: number; // the task is not a step
  results: Record<StepResult, number>; // steps only: the task has no result
  kinds: Record<AenKind, number>; // every AEN, so the task counts as user input
}

// A count of 0 for each key, so a kind or result the run doesn't have still shows.
function zeros<Key extends string>(keys: Key[]): Record<Key, number> {
  return Object.fromEntries(keys.map((key) => [key, 0])) as Record<Key, number>;
}

// How many AENs a run has by kind, and how many steps by result, for the run overview.
export function getRunStats(aens: Aen[]): RunStats {
  const stats: RunStats = {
    steps: 0,
    results: zeros(RESULTS),
    kinds: zeros(KIND_ORDER),
  };
  for (const aen of aens) {
    stats.kinds[aen.kind] += 1;
    if (isTask(aen)) continue;
    stats.steps += 1;
    stats.results[getResult(aen)] += 1;
  }
  return stats;
}
