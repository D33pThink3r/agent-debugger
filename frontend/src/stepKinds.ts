import {
  IconMathFunction,
  IconMessage,
  IconPencil,
  IconTerminal2,
  IconUser,
  type TablerIcon,
} from "@tabler/icons-react";
import type { AenKind } from "./aens";

// Each AEN kind's name and icon, shared by the list, the cards and the popup.
export const KIND_LABELS: Record<AenKind, string> = {
  edit: "Edit",
  function_call: "Function call",
  command: "Command",
  message: "Message",
  user_input: "User input",
};

export const KIND_ICONS: Record<AenKind, TablerIcon> = {
  edit: IconPencil,
  function_call: IconMathFunction,
  command: IconTerminal2,
  message: IconMessage,
  user_input: IconUser,
};
