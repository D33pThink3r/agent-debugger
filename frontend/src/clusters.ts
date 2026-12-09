import type { Phase, PhaseKind, RunPhases } from "./api";
import { AI_CONCERN, joinList, plural } from "./text";

// The name people read for each phase kind.
export const PHASE_KIND_LABELS: Record<PhaseKind, string> = {
  explore: "Explore",
  reproduce: "Reproduce",
  change: "Change",
  verify: "Verify",
  wrap_up: "Wrap up",
  other: "Other",
  unclear: "Unclear",
};

// "1" or "1–3" for a run of consecutive step numbers.
function formatRun(first: number, last: number): string {
  return first === last ? `${first}` : `${first}–${last}`;
}

// Joins names for people: "14", "14, 22 and 30". Past `max` names, it lists the first max - 1
// and "… and N more", so a long sentence stays short.
function joinCapped(names: string[], max: number): string {
  if (names.length <= max) return joinList(names);
  const shown = names.slice(0, max - 1);
  return `${shown.join(", ")}, … and ${names.length - shown.length} more`;
}

// Names step numbers for people: "step 13", "steps 4–6", "steps 1–12 and 15–16".
export function describeSteps(steps: number[]): string {
  if (steps.length === 0) return "no steps";
  const sorted = [...steps].sort((a, b) => a - b);
  const runs: [number, number][] = [];
  for (const step of sorted) {
    const last = runs[runs.length - 1];
    if (last && step === last[1] + 1) {
      last[1] = step;
    } else {
      runs.push([step, step]);
    }
  }
  const names = runs.map(([first, last]) => formatRun(first, last));
  if (names.length === 1 && runs[0][0] === runs[0][1]) {
    return `step ${names[0]}`;
  }
  return `steps ${joinList(names)}`;
}

// Lists single steps, one by one, in the order given (no ranges): "step 14", "steps 14, 22 and
// 30". With `max`, more steps than that are cut to the first max - 1 and "… and N more", so a
// long list stays short (the arrow tooltips use max 5).
export function describeStepList(
  steps: number[],
  { max = Infinity }: { max?: number } = {},
): string {
  if (steps.length === 0) return "no steps";
  const word = steps.length === 1 ? "step" : "steps";
  return `${word} ${joinCapped(steps.map(String), max)}`;
}

// Names the phases to check, by number, for the hint on a box: "Check phase 2", "Check phases
// 1 and 3", "Check phases 1, 3 and 4". Only a box with a concern shows it, so there is at least
// one number.
export function describeConcernPhases(numbers: number[]): string {
  if (numbers.length === 1) return `Check phase ${numbers[0]}`;
  return `Check phases ${joinList(numbers.map(String))}`;
}

// The text, or null when it is missing or only whitespace.
function textOrNull(text: string | null): string | null {
  return text !== null && text.trim() !== "" ? text : null;
}

// One phase as the graph and its labels show it. Numbers are for people, so they start from 1.
export interface PhaseInfo {
  index: number; // from 0
  number: number; // index + 1, as people read it
  kind: PhaseKind;
  kindLabel: string;
  steps: number[]; // first_step..last_step
  summary: string;
  concern: string | null; // null if the phase has none, or only whitespace
  returnsTo: number | null; // phase index from 0
  loop: boolean;
  loopReason: string | null;
  cluster: number; // index into clusters
  heading: string; // "Phase 4 · Verify · steps 15–16"
  returnLabel: string | null; // "Loop", "returns to Phase 1", or null
  label: string; // accessible name for the phase
}

// A cluster: phases that return to one another, shown as one box in the graph.
export interface ClusterInfo {
  id: number; // index in clusters
  phases: number[]; // phase indexes
  kind: PhaseKind; // the first phase's kind
  kindLabel: string;
  summary: string; // the first phase's summary
  files: string[]; // every phase's files, unique, in first-seen order
  steps: number[]; // all its steps, sorted
  // Every loop is also a return (GLOSSARY), but the two are counted apart here.
  returns: number; // its phases that return and are not loops
  loops: number; // its phases that are loops
  // Each phase's concern, in phase order. "Phase N: " is added when there is more than one.
  concerns: string[];
  concernPhases: number[]; // the numbers (from 1) of its phases with a concern, in order
  label: string;
}

// How an arrow between clusters is drawn: a normal move, a return, or a loop.
export type ArrowStyle = "normal" | "return" | "loop";

// A line between two clusters, or from the task to the first phase's cluster.
export interface ClusterArrow {
  id: string; // `${from}-${to}-${style}`, e.g. "task-0-normal"
  from: number | "task";
  to: number;
  style: ArrowStyle;
  count: number; // how many times the run passes along it
  at: number[]; // per pass, in run order: the first step of the phase the move goes into
  twoWay: boolean; // some arrow runs the other way, to → from
}

// The phases, clusters and arrows of one run, for the cluster graph.
export interface ClusterGraph {
  phases: PhaseInfo[];
  clusters: ClusterInfo[];
  phaseOf: number[]; // per AEN index: its phase index, -1 for the task
  clusterOf: number[]; // per AEN index: its cluster id, -1 for the task
  arrows: ClusterArrow[];
}

// Builds the cluster graph from a run's phases and clusters, or null when the run has no
// phases yet. A last step past the run's end is cut to the last AEN.
export function getClusterGraph(
  answer: Pick<RunPhases, "phases" | "clusters">,
  aenCount: number,
): ClusterGraph | null {
  const { phases, clusters } = answer;
  if (phases === null || clusters === null) return null;

  const lastAen = aenCount - 1;
  const clusterOfPhase = phases.map(() => -1);
  clusters.forEach((members, clusterId) => {
    for (const member of members) {
      if (member >= 0 && member < phases.length) {
        clusterOfPhase[member] = clusterId;
      }
    }
  });

  const phaseInfos: PhaseInfo[] = phases.map((p: Phase, index) => {
    const steps: number[] = [];
    const last = Math.min(p.last_step, lastAen);
    for (let step = Math.max(p.first_step, 1); step <= last; step++) {
      steps.push(step);
    }
    const number = index + 1;
    const kindLabel = PHASE_KIND_LABELS[p.kind];
    const returnsTo = p.returns_to;
    const loopReason = textOrNull(p.loop_reason);
    const back = returnsTo === null ? null : `Phase ${returnsTo + 1}`;
    const base = `Phase ${number}, ${kindLabel}, ${describeSteps(steps)}`;

    let returnLabel: string | null = null;
    let label = base;
    if (p.loop) {
      returnLabel = "Loop";
      if (back !== null) {
        label = `${base}, loops back to ${back}${loopReason !== null ? `: ${loopReason}` : ""}`;
      }
    } else if (back !== null) {
      returnLabel = `returns to ${back}`;
      label = `${base}, ${returnLabel}`;
    }

    return {
      index,
      number,
      kind: p.kind,
      kindLabel,
      steps,
      summary: p.summary,
      concern: textOrNull(p.concern),
      returnsTo,
      loop: p.loop,
      loopReason,
      cluster: clusterOfPhase[index],
      heading: `Phase ${number} · ${kindLabel} · ${describeSteps(steps)}`,
      returnLabel,
      label,
    };
  });

  const clusterInfos: ClusterInfo[] = clusters.map((members, id) => {
    const infos = members
      .filter((member) => member >= 0 && member < phases.length)
      .map((member) => phaseInfos[member]);
    const allSteps = infos.flatMap((info) => info.steps).sort((a, b) => a - b);
    // Every loop is a return too (GLOSSARY), so a return is a phase that returns but isn't a loop.
    const returns = infos.filter(
      (info) => info.returnsTo !== null && !info.loop,
    ).length;
    const loops = infos.filter((info) => info.loop).length;
    const given = infos.flatMap((info) =>
      info.concern === null
        ? []
        : [{ number: info.number, text: info.concern }],
    );
    const concerns = given.map(({ number, text }) =>
      given.length > 1 ? `Phase ${number}: ${text}` : text,
    );
    const first = infos[0];

    const files = [
      ...new Set(members.flatMap((member) => phases[member]?.files ?? [])),
    ];

    const parts = [
      first.kindLabel,
      describeSteps(allSteps),
      plural(allSteps.length, "step"),
    ];
    if (returns > 0) parts.push(plural(returns, "return"));
    if (loops > 0) parts.push(plural(loops, "loop"));
    if (concerns.length > 0) parts.push(AI_CONCERN);

    return {
      id,
      phases: members,
      kind: first.kind,
      kindLabel: first.kindLabel,
      summary: first.summary,
      files,
      steps: allSteps,
      returns,
      loops,
      concerns,
      concernPhases: given.map(({ number }) => number),
      label: parts.join(", "),
    };
  });

  const phaseOf = new Array<number>(aenCount).fill(-1);
  const clusterOf = new Array<number>(aenCount).fill(-1);
  for (const info of phaseInfos) {
    for (const step of info.steps) {
      phaseOf[step] = info.index;
      clusterOf[step] = info.cluster;
    }
  }

  // Each arrow is added once per pass; the same from, to and style share one arrow, which
  // keeps the step of each pass in `at`.
  const counted = new Map<string, ClusterArrow>();
  const addArrow = (
    from: number | "task",
    to: number,
    style: ArrowStyle,
    at: number,
  ): void => {
    const id = `${from}-${to}-${style}`;
    const existing = counted.get(id);
    if (existing) {
      existing.count += 1;
      existing.at.push(at);
    } else {
      counted.set(id, {
        id,
        from,
        to,
        style,
        count: 1,
        at: [at],
        twoWay: false,
      });
    }
  };
  // The first step of a phase, where a pass into it is counted. A phase cut away past the run's
  // end has no steps, so its first step is clamped to the last AEN.
  const firstStepOf = (index: number): number =>
    phaseInfos[index].steps[0] ?? Math.min(phases[index].first_step, lastAen);

  if (phaseInfos.length > 0) {
    addArrow("task", phaseInfos[0].cluster, "normal", firstStepOf(0));
  }
  for (let p = 1; p < phaseInfos.length; p++) {
    const from = phaseInfos[p - 1].cluster;
    const to = phaseInfos[p].cluster;
    if (from === to) continue;
    const earlierInTarget = phaseInfos
      .slice(0, p)
      .some((info) => info.cluster === to);
    const style: ArrowStyle = phaseInfos[p].loop
      ? "loop"
      : earlierInTarget
        ? "return"
        : "normal";
    addArrow(from, to, style, firstStepOf(p));
  }

  const all = [...counted.values()];
  const styleRank: Record<ArrowStyle, number> = {
    normal: 0,
    return: 1,
    loop: 2,
  };
  const fromKey = (from: number | "task") => (from === "task" ? -1 : from);
  const arrows = all
    .map((arrow) => ({
      ...arrow,
      twoWay: all.some(
        (other) => other.from === arrow.to && other.to === arrow.from,
      ),
    }))
    .sort(
      (a, b) =>
        fromKey(a.from) - fromKey(b.from) ||
        a.to - b.to ||
        styleRank[a.style] - styleRank[b.style],
    );

  return {
    phases: phaseInfos,
    clusters: clusterInfos,
    phaseOf,
    clusterOf,
    arrows,
  };
}

// How many of the steps are not dimmed. `dimmed` is per AEN index, as from getDimmed.
export function countMatching(steps: number[], dimmed: boolean[]): number {
  return steps.filter((step) => !dimmed[step]).length;
}

// What the graph draws for one AEN: the task, its step's node when its cluster is open, or
// its cluster's box.
export type GraphTarget =
  | { kind: "task" }
  | { kind: "box"; cluster: number }
  | { kind: "step"; index: number };

// Which node stands for AEN `index`. Open clusters show each step, closed ones a single box.
export function getGraphTarget(
  index: number,
  graph: ClusterGraph,
  open: ReadonlySet<number>,
): GraphTarget {
  const cluster = graph.clusterOf[index] ?? -1;
  if (index === 0 || cluster < 0) return { kind: "task" };
  return open.has(cluster) ? { kind: "step", index } : { kind: "box", cluster };
}

// The open boxes after a jump to AEN `index`, a flag's or the analysis's step: its box opens when it is closed,
// so the step's node is there to pan to. The same set comes back when nothing changes, and
// the task, or a step in no box, opens nothing.
export function openForJump(
  open: Set<number>,
  clusterOf: number[],
  index: number,
): Set<number> {
  const cluster = clusterOf[index] ?? -1;
  if (cluster < 0 || open.has(cluster)) return open;
  return new Set(open).add(cluster);
}
