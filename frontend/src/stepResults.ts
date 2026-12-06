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
  color: string | null; // null keeps unknown neutral
  tint: string; // a result badge's background
}

export type ResultLabelStyle = Pick<ResultStyle, "label" | "icon" | "color">;

// satisfies keeps success's and error's colours typed as strings.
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

export const RESULTS: StepResult[] = ["success", "error", "unknown"];

export function getResultInk(result: StepResult): string {
  return RESULT_STYLES[result].color ?? UNKNOWN_INK;
}

// A missing result reads as unknown. The task has none.
export function getResult(aen: Step): StepResult;
export function getResult(aen: Aen): StepResult | null;
export function getResult(aen: Aen): StepResult | null {
  return isTask(aen) ? null : (aen.result ?? "unknown");
}
