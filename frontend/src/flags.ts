import { useEffect, useMemo, useRef, useState } from "react";
import { stepNumber } from "./aens";
import { listFlags, type Flag } from "./api";
import { useLoad } from "./hooks";
import { lowerFirst } from "./text";

// The detector of the flags the AI finds from a run's phases (#60). Its flags are judgements
// of an AI model, not rules, so they are told apart from the rules' flags.
export const AI_PHASES_DETECTOR = "ai_phases";

const DETECTOR_LABELS: Record<string, string> = {
  error_streak: "Error streak",
  rejected_edits: "Rejected edits",
  error_cascade: "Error cascade",
  path_not_found: "Path not found",
  reverted_edit: "Reverted edit",
  [AI_PHASES_DETECTOR]: "AI concern",
};

export function isAiFlag(flag: Flag) {
  return flag.detector === AI_PHASES_DETECTOR;
}

export function flagLabel(flag: Flag) {
  return DETECTOR_LABELS[flag.detector] ?? flag.detector;
}

// The label inside a sentence: its first letter lower-cased, unless it starts with "AI", so
// "error streak" and "AI concern".
export function flagLabelInText(flag: Flag) {
  const label = flagLabel(flag);
  return label.startsWith("AI") ? label : lowerFirst(label);
}

export function flagEntryId(id: number) {
  return `flag-${id}`;
}

// The most steps a flag's label names one by one before "and N more", like the summaries.
const STEPS_LISTED = 5;

// "Steps 32 to 39" when three or more steps are consecutive, else each step: "Steps 1, 29
// and 41", or past STEPS_LISTED steps "Steps 1, 29, 32, 41, 50 and 3 more".
export function describeFlagSteps(flag: Flag) {
  const steps = flag.step_positions.map(stepNumber);
  if (steps.length === 1) return `Step ${steps[0]}`;
  const last = steps[steps.length - 1];
  const consecutive = steps.every(
    (step, i) => i === 0 || step === steps[i - 1] + 1,
  );
  if (consecutive && steps.length > 2) return `Steps ${steps[0]} to ${last}`;
  const words = steps.slice(0, STEPS_LISTED).map(String);
  if (steps.length > STEPS_LISTED)
    words.push(`${steps.length - STEPS_LISTED} more`);
  return `Steps ${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

// Detectors whose findings can hold an error streak, in the order they lead at a shared
// start. A streak moves under one only when that finding accounts for every step in it.
export const STREAK_PARENTS = ["rejected_edits", "error_cascade"];

// A streak's parent comes before the streak at the same start, as the panel nests them.
function streakParentRank(flag: Flag) {
  const index = STREAK_PARENTS.indexOf(flag.detector);
  return index === -1 ? STREAK_PARENTS.length : index;
}

// The API sends each flag's evidence in position order.
export function firstFlagStep(flag: Flag) {
  return stepNumber(flag.step_positions[0]);
}

export function compareFlagStarts(a: Flag, b: Flag) {
  return (
    firstFlagStep(a) - firstFlagStep(b) ||
    streakParentRank(a) - streakParentRank(b)
  );
}

// The page owns one request and applies each saved verdict to all of its views.
export function useRunFlags(runId: number) {
  const request = useRef<{ runId: number; result: Promise<Flag[]> } | null>(
    null,
  );
  const { state, reload } = useLoad(() => {
    // Reuse the request when Strict Mode runs the effect twice on mount.
    if (request.current?.runId !== runId) {
      request.current = { runId, result: listFlags(runId) };
    }
    return request.current.result;
  }, [runId]);
  const [saved, setSaved] = useState<Record<number, Flag>>({});
  useEffect(() => setSaved({}), [state.data]);
  const flags = useMemo(
    () => (state.data ?? []).map((flag) => saved[flag.id] ?? flag),
    [state.data, saved],
  );

  return {
    flags,
    status: state.status,
    onRetry: () => {
      request.current = null;
      reload();
    },
    onSaved: (flag: Flag) => setSaved((all) => ({ ...all, [flag.id]: flag })),
  };
}
