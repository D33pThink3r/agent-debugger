import {
  IconAlertTriangle,
  IconCircleCheck,
  type TablerIcon,
} from "@tabler/icons-react";
import { isTask, type Aen } from "./aens";
import type { Step, StepResult } from "./api";
import { RESULT_COLOR, RESULT_TINT, UNKNOWN_INK, UNKNOWN_TINT } from "./theme";

export interface ResultStyle {
  label: string;
  icon: TablerIcon | null;
  // RESULT_COLOR, for borders and icons; null keeps unknown neutral.
  color: string | null;
  // The light background of a result badge.
  tint: string;
}

// What ResultLabel shows: a result's word, icon and colour. A run's result in the tables
// of runs (RunTableParts) has the same shape.
export type ResultLabelStyle = Pick<ResultStyle, "label" | "icon" | "color">;

// Each step result's word, icon and colour in one place, shared by the AEN cards, the
// timeline, the run overview and the run library. Only success and error get a colour
// and an icon. satisfies keeps success's and error's colours strings, so others can
// reuse them without a check.
export const RESULT_STYLES = {
  success: {
    label: "Success",
    icon: IconCircleCheck,
    color: RESULT_COLOR.success,
    tint: RESULT_TINT.success,
  },
  error: {
    label: "Error",
    icon: IconAlertTriangle,
    color: RESULT_COLOR.error,
    tint: RESULT_TINT.error,
  },
  unknown: {
    label: "Unknown",
    icon: null,
    color: null,
    tint: UNKNOWN_TINT,
  },
} satisfies Record<StepResult, ResultStyle>;

// The order results are listed in.
export const RESULTS: StepResult[] = ["success", "error", "unknown"];

// The colour a chart draws a result in: unknown in a quiet neutral that still meets 3:1.
export function getResultInk(result: StepResult): string {
  return RESULT_STYLES[result].color ?? UNKNOWN_INK;
}

// A step's result, where a missing one reads as unknown (#35). The task has none.
export function getResult(aen: Step): StepResult;
export function getResult(aen: Aen): StepResult | null;
export function getResult(aen: Aen): StepResult | null {
  return isTask(aen) ? null : (aen.result ?? "unknown");
}
