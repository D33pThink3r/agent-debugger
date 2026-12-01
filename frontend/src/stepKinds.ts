import {
  IconMathFunction,
  IconMessage,
  IconPencil,
  IconTerminal2,
  type TablerIcon,
} from "@tabler/icons-react";
import type { StepKind } from "./api";

// Each step kind's name and icon, shared by the list, the cards and the popup.
export const KIND_LABELS: Record<StepKind, string> = {
  edit: "Edit",
  function_call: "Function call",
  command: "Command",
  message: "Message",
};

export const KIND_ICONS: Record<StepKind, TablerIcon> = {
  edit: IconPencil,
  function_call: IconMathFunction,
  command: IconTerminal2,
  message: IconMessage,
};
