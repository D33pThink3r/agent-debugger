// The Flags panel's merged flags (#62): the backend's flags (the rules' and the AI concerns,
// #60) and the AI analysis's claims, joined when they are about the same steps, each with a
// severity: how many sources found it. Pure functions, so the rules can be tested without a
// browser. The rules are "Merged flag decisions (#62)" in docs/design-principles.md.
//
// The AI goes first: an AI concern stands for one phase (GLOSSARY.md: Phase), so the AI's
// phases divide the run, and a rule's flag, which knows no phases and may cross their borders,
// joins the AI concern whose phase it falls in.

import { stepNumber } from "./aens";
import type { Analysis, AnalysisClaim, Flag, Phase } from "./api";
import { AI_ANALYSIS_MARKER, flagEntryId, isAiFlag } from "./flags";

// Two findings are about almost the same steps when they share at least this share of all the
// steps either of them names (shared / all), so 16–35 and 21–36 (15 of 21, 71%) are.
export const SAME_STEPS_SHARE = 0.65;

// 1, 2 or 3: how many sources found a merged flag, at most 3.
export type Severity = 1 | 2 | 3;

export interface Finding {
  // A stable key: "flag-<id>" from the first backend flag, or "claim-<n>" for a claim alone.
  key: string;
  // The backend flags: the AI concern first when there is one, then the rules by first step.
  flags: Flag[];
  claims: AnalysisClaim[]; // the analysis's claims about these steps
  offTrack: boolean; // the analysis says the run went off track in this flag's phase
  steps: number[]; // the evidence, as step numbers (the task is 0), in order
  severity: Severity;
  // Every backend flag in it was rejected by a person. A claim alone is never rejected: it
  // takes no verdict.
  rejected: boolean;
}

interface Group {
  key?: string; // a claim alone's: its place among the claims, so it holds as flags reload
  flags: Flag[];
  claims: AnalysisClaim[];
  offTrack: boolean;
  steps: Set<number>;
  // The steps a new flag is compared with: its first flag's, so a group doesn't grow by
  // chaining (A joins B, then C joins for steps of B's that A never named). Demir, #62.
  anchor: Set<number>;
  ai: boolean; // anchored on an AI concern, whose steps are its phase's
}

// A new group: empty but for what it starts with.
function newGroup(
  steps: Set<number>,
  ai: boolean,
  start: Partial<Pick<Group, "flags" | "claims" | "key">>,
): Group {
  return {
    flags: [],
    claims: [],
    offTrack: false,
    steps,
    anchor: new Set(steps),
    ai,
    ...start,
  };
}

function flagSteps(flag: Flag): Set<number> {
  return new Set(flag.step_positions.map(stepNumber));
}

function sharedCount(a: Set<number>, b: Set<number>): number {
  let shared = 0;
  for (const step of a) if (b.has(step)) shared++;
  return shared;
}

// Whether one of the two holds every step of the other.
function covers(a: Set<number>, b: Set<number>): boolean {
  const shared = sharedCount(a, b);
  return shared === a.size || shared === b.size;
}

// Whether the two are about the same steps: one covers the other, or they share at least
// SAME_STEPS_SHARE of all their steps.
export function aboutSameSteps(a: Set<number>, b: Set<number>): boolean {
  if (a.size === 0 || b.size === 0) return false;
  if (covers(a, b)) return true;
  const shared = sharedCount(a, b);
  return shared / (a.size + b.size - shared) >= SAME_STEPS_SHARE;
}

// The group the steps join: of those whose anchor is about the same steps, the one sharing
// the most with it.
function bestMatch(groups: Group[], steps: Set<number>): Group | undefined {
  let best: Group | undefined;
  let bestShared = 0;
  for (const group of groups) {
    if (!aboutSameSteps(group.anchor, steps)) continue;
    const shared = sharedCount(group.anchor, steps);
    if (shared > bestShared) {
      best = group;
      bestShared = shared;
    }
  }
  return best;
}

// The phase that holds most of a claim's steps; on a tie, one with a concern, then the
// earliest. -1 when no phase holds any.
function majorityPhase(steps: number[], phases: Phase[]): number {
  let best = -1;
  let bestCount = 0;
  phases.forEach((phase, index) => {
    const count = steps.filter(
      (step) => step >= phase.first_step && step <= phase.last_step,
    ).length;
    const better =
      count > bestCount ||
      (count === bestCount &&
        count > 0 &&
        !phases[best]?.concern?.trim() &&
        !!phase.concern?.trim());
    if (better) {
      best = index;
      bestCount = count;
    }
  });
  return best;
}

// The AI group that stands for this phase: its AI concern's steps are the phase's steps.
function groupOfPhase(groups: Group[], phase: Phase): Group | undefined {
  return groups.find((group) => {
    if (!group.ai) return false;
    const steps = [...group.steps];
    return (
      steps.length === phase.last_step - phase.first_step + 1 &&
      steps.every((step) => step >= phase.first_step && step <= phase.last_step)
    );
  });
}

// How many sources found the group, at most 3: each rule detector, the AI concern and the
// analysis count once. A flag a person rejected doesn't count.
function severityOf(group: Group): Severity {
  const sources = new Set<string>();
  for (const flag of group.flags) {
    if (flag.verdict !== "rejected") sources.add(flag.detector);
  }
  if (group.claims.length > 0 || group.offTrack) sources.add("analysis");
  return Math.max(1, Math.min(3, sources.size)) as Severity;
}

function byFirstStep(a: Flag, b: Flag): number {
  return a.step_positions[0] - b.step_positions[0] || a.id - b.id;
}

// The run's merged flags, the most-found first, then by their first step. flags are the
// backend's; analysis and phases are null when there are none (yet).
export function mergeFindings(
  flags: Flag[],
  analysis: Analysis | null,
  phases: Phase[] | null,
): Finding[] {
  const shown = flags.filter((flag) => flag.step_positions.length > 0);

  // 1. Each AI concern is a group of its own: the AI's phases divide the run.
  const aiGroups = shown
    .filter(isAiFlag)
    .map((flag) => newGroup(flagSteps(flag), true, { flags: [flag] }));

  // 2. Each rule flag joins the AI concern about the same steps, else a rule group whose first
  //    flag is about the same steps (its evidence grows to hold it), else starts a group.
  const ruleGroups: Group[] = [];
  for (const flag of shown
    .filter((flag) => !isAiFlag(flag))
    .sort(byFirstStep)) {
    const steps = flagSteps(flag);
    const ai = bestMatch(aiGroups, steps);
    if (ai) {
      ai.flags.push(flag);
      continue;
    }
    const rule = bestMatch(ruleGroups, steps);
    if (rule) {
      rule.flags.push(flag);
      for (const step of steps) rule.steps.add(step);
      continue;
    }
    ruleGroups.push(newGroup(steps, false, { flags: [flag] }));
  }

  // 3. Each claim joins the AI concern of the phase that holds most of its steps, else stands
  //    alone: only the AI's phases place a claim, so a rule's flag never takes one (Demir, #62).
  const claimGroups: Group[] = [];
  // A claim without steps has nothing to point at, so it isn't a flag.
  const claims = (analysis?.claims ?? []).filter(
    (claim) => claim.steps.length > 0,
  );
  for (const [claimIndex, claim] of claims.entries()) {
    const steps = new Set(claim.steps);
    const phase = phases ? majorityPhase(claim.steps, phases) : -1;
    const ai =
      phase >= 0 && phases ? groupOfPhase(aiGroups, phases[phase]) : undefined;
    if (ai) {
      ai.claims.push(claim);
      continue;
    }
    claimGroups.push(
      newGroup(steps, false, { claims: [claim], key: `claim-${claimIndex}` }),
    );
  }

  // 4. The analysis's off-track phase counts as the analysis agreeing with its AI concern.
  const offTrack = analysis?.off_track_steps;
  if (offTrack && phases) {
    const phase = phases.find(
      (candidate) =>
        candidate.first_step === offTrack[0] &&
        candidate.last_step === offTrack[1],
    );
    const group = phase && groupOfPhase(aiGroups, phase);
    if (group) group.offTrack = true;
  }

  const findings = [...aiGroups, ...ruleGroups, ...claimGroups].map(
    (group): Finding => {
      const lead = group.flags[0];
      return {
        key: lead ? flagEntryId(lead.id) : group.key!,
        flags: group.flags,
        claims: group.claims,
        offTrack: group.offTrack,
        steps: [...group.steps].sort((a, b) => a - b),
        severity: severityOf(group),
        rejected:
          group.flags.length > 0 &&
          group.flags.every((flag) => flag.verdict === "rejected"),
      };
    },
  );
  return findings.sort(
    (a, b) => b.severity - a.severity || a.steps[0] - b.steps[0],
  );
}

// The first step of a merged flag's evidence: where Previous and Next flag take the reader.
export function firstFindingStep(finding: Finding): number {
  return finding.steps[0];
}

// The merged flags in run order, for Previous and Next flag: by first step, the most-found
// first at a shared start.
export function inRunOrder(findings: Finding[]): Finding[] {
  return [...findings].sort(
    (a, b) => a.steps[0] - b.steps[0] || b.severity - a.severity,
  );
}

// The merged flag holding a backend flag, for the card's "View … in Flags" links.
export function findingOfFlag(
  findings: Finding[],
  id: number,
): Finding | undefined {
  return findings.find((finding) =>
    finding.flags.some((flag) => flag.id === id),
  );
}

// The words for a severity, beside its marks: what the level means (§1: not by the marks
// alone).
export function severityWords(severity: Severity): string {
  return `Found by ${severity} ${severity === 1 ? "source" : "sources"}`;
}

// The timeline marker of a merged flag (#62), as the flag the timeline draws: one marker per
// merged flag, at its first evidence step, so a flag found by several sources is one marker,
// as it is one entry in the panel. Its lead's detector names it, or "AI analysis" for a claim
// alone (whose id, -1, -2 …, is never a backend flag's); rejected only when all of it is.
export function findingMarker(finding: Finding, index: number): Flag {
  const lead = finding.flags[0];
  return {
    id: lead?.id ?? -(index + 1),
    detector: lead?.detector ?? AI_ANALYSIS_MARKER,
    step_positions: finding.steps.map((step) => step - 1),
    summary: lead?.summary ?? finding.claims[0].text,
    verdict: finding.rejected ? "rejected" : null,
  };
}
