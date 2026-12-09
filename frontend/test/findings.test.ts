import { expect, it } from "vitest";
import type { Analysis, Flag, Phase } from "../src/api";
import {
  aboutSameSteps,
  findingMarker,
  findingOfFlag,
  inRunOrder,
  mergeFindings,
} from "../src/findings";

// Step numbers first..last as 0-based positions, as a flag stores them.
function positions(first: number, last: number): number[] {
  return Array.from({ length: last - first + 1 }, (_, i) => first - 1 + i);
}

function flag(id: number, detector: string, first: number, last: number): Flag {
  return {
    id,
    detector,
    step_positions: positions(first, last),
    summary: `${detector} ${first}-${last}`,
    verdict: null,
  };
}

function phase(
  first_step: number,
  last_step: number,
  concern: string | null,
): Phase {
  return {
    kind: "explore",
    first_step,
    last_step,
    summary: "",
    files: [],
    concern,
    returns_to: null,
    loop: false,
    loop_reason: null,
  };
}

function range(first: number, last: number): number[] {
  return positions(first, last).map((position) => position + 1);
}

// Run 1 as the app shows it: seven phases, three with a concern, one rule flag, three claims.
const PHASES = [
  phase(1, 10, "Step 10 does not reproduce the assertion."),
  phase(11, 12, null),
  phase(13, 14, "Step 13 corrupts rangeslider.py."),
  phase(15, 15, null),
  phase(16, 19, null),
  phase(20, 20, null),
  phase(21, 36, "Steps 21-36 repeat an invalid edit."),
];
const FLAGS = [
  flag(1, "ai_phases", 1, 10),
  flag(2, "ai_phases", 13, 14),
  flag(3, "rejected_edits", 16, 35),
  flag(4, "ai_phases", 21, 36),
];
const ANALYSIS: Analysis = {
  off_track_phase: 2,
  off_track_steps: [13, 14],
  conclusion: "",
  claims: [
    { text: "Did not reproduce.", steps: [10] },
    { text: "Edited the wrong file.", steps: [13, 15] },
    { text: "Kept retrying rejected edits.", steps: range(16, 35) },
  ],
  differently: "",
  dropped_claims: 0,
};

it("merges run 1 into its three AI concerns, the most-found first", () => {
  const findings = mergeFindings(FLAGS, ANALYSIS, PHASES);

  expect(
    findings.map((finding) => [
      finding.flags.map((f) => f.id),
      finding.claims.map((c) => c.text),
      finding.offTrack,
      finding.severity,
    ]),
  ).toEqual([
    // 16–35 and 21–36 share 15 of 21 steps (71%); the claim is mostly in phase 7.
    [[4, 3], ["Kept retrying rejected edits."], false, 3],
    [[1], ["Did not reproduce."], false, 2],
    // Steps 13 and 15: a tie between phases 3 and 4, and phase 3 has the concern.
    [[2], ["Edited the wrong file."], true, 2],
  ]);
  // The evidence is the AI concern's phase, not the rule's steps outside it.
  expect(findings[0].steps).toEqual(range(21, 36));
  expect(findingOfFlag(findings, 3)).toBe(findings[0]);
});

it("walks the merged flags along the run for Previous and Next", () => {
  const ordered = inRunOrder(mergeFindings(FLAGS, ANALYSIS, PHASES));

  expect(ordered.map((finding) => finding.steps[0])).toEqual([1, 13, 21]);
});

it("counts steps as the same when one covers the other or they share 65%", () => {
  expect(aboutSameSteps(new Set([3, 4]), new Set([1, 2, 3, 4, 5]))).toBe(true);
  // 3 of 5 shared: 60%.
  expect(aboutSameSteps(new Set([1, 2, 3, 4]), new Set([2, 3, 4, 5]))).toBe(
    false,
  );
  // 4 of 6 shared: 67%.
  expect(
    aboutSameSteps(new Set([1, 2, 3, 4, 5]), new Set([2, 3, 4, 5, 6])),
  ).toBe(true);
});

it("merges rules with each other, grows their steps, and leaves others apart", () => {
  const findings = mergeFindings(
    [
      flag(1, "error_cascade", 1, 4),
      flag(2, "rejected_edits", 2, 4),
      flag(3, "path_not_found", 9, 9),
    ],
    null,
    null,
  );

  expect(findings.map((finding) => finding.flags.map((f) => f.id))).toEqual([
    [1, 2],
    [3],
  ]);
  expect(findings[0].severity).toBe(2);
  expect(findings[1].severity).toBe(1);
});

it("doesn't count a rejected flag, and a group all rejected is rejected", () => {
  const rejected = {
    ...flag(3, "rejected_edits", 21, 36),
    verdict: "rejected" as const,
  };
  const [both] = mergeFindings(
    [flag(4, "ai_phases", 21, 36), rejected],
    null,
    null,
  );
  expect(both.severity).toBe(1);
  expect(both.rejected).toBe(false);

  const [alone] = mergeFindings([rejected], null, null);
  expect(alone.rejected).toBe(true);
});

it("makes a claim in a phase without a concern a flag of its own", () => {
  const analysis = {
    ...ANALYSIS,
    off_track_steps: null,
    claims: [{ text: "Only tested one path.", steps: [16, 17] }],
  };
  const findings = mergeFindings([], analysis, PHASES);

  expect(findings).toEqual([
    {
      key: "claim-0",
      flags: [],
      claims: analysis.claims,
      offTrack: false,
      steps: [16, 17],
      severity: 1,
      rejected: false,
    },
  ]);
});

it("compares a rule with a group's first flag, so merging doesn't chain", () => {
  // B (1–6) covers A (1–4) and joins it; C (5–6) shares nothing with A, so it stays apart.
  const findings = mergeFindings(
    [
      flag(1, "error_cascade", 1, 4),
      flag(2, "rejected_edits", 1, 6),
      flag(3, "reverted_edit", 5, 6),
    ],
    null,
    null,
  );

  expect(findings.map((finding) => finding.flags.map((f) => f.id))).toEqual([
    [1, 2],
    [3],
  ]);
});

it("never puts a claim in a rule's flag: only an AI concern's phase takes one", () => {
  const analysis = {
    ...ANALYSIS,
    off_track_steps: null,
    claims: [{ text: "Only tested one path.", steps: [16, 17] }],
  };
  const findings = mergeFindings(
    [flag(3, "rejected_edits", 16, 17)],
    analysis,
    PHASES,
  );

  expect(
    findings.map((finding) => [finding.flags.length, finding.claims.length]),
  ).toEqual([
    [1, 0],
    [0, 1],
  ]);
});

it("gives each merged flag one timeline marker at its evidence", () => {
  const [merged] = mergeFindings(FLAGS, ANALYSIS, PHASES);
  expect(findingMarker(merged, 0)).toMatchObject({
    id: 4,
    detector: "ai_phases",
    step_positions: positions(21, 36),
    verdict: null,
  });

  const [claim] = mergeFindings(
    [],
    {
      ...ANALYSIS,
      off_track_steps: null,
      claims: [{ text: "A claim.", steps: [16] }],
    },
    PHASES,
  );
  expect(findingMarker(claim, 2)).toMatchObject({
    id: -3,
    detector: "ai_analysis",
    step_positions: [15],
  });
});
