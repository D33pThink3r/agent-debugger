import { useEffect, useMemo, useRef, useState } from "react";
import { stepNumber } from "./aens";
import { listFlags, type Flag } from "./api";
import { useLoad } from "./hooks";

const DETECTOR_LABELS: Record<string, string> = {
  error_streak: "Error streak",
  rejected_edits: "Rejected edits",
  error_cascade: "Error cascade",
};

export function flagLabel(flag: Flag) {
  return DETECTOR_LABELS[flag.detector] ?? flag.detector;
}

export function flagEntryId(id: number) {
  return `flag-${id}`;
}

// The API sends each flag's evidence in position order.
export function firstFlagStep(flag: Flag) {
  return stepNumber(flag.step_positions[0]);
}

export function compareFlagStarts(a: Flag, b: Flag) {
  return (
    firstFlagStep(a) - firstFlagStep(b) ||
    Number(b.detector === "rejected_edits") -
      Number(a.detector === "rejected_edits")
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
