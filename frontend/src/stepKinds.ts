import {
  IconMathFunction,
  IconMessage,
  IconPencil,
  IconTerminal2,
  IconUser,
  type TablerIcon,
} from "@tabler/icons-react";
import type { AenKind } from "./aens";

interface KindInfo {
  label: string;
  contentLabel: string; // the popup's main section
  outputLabel: string; // the popup's output section
  emptyOutput: string;
  icon: TablerIcon;
}

const OUTPUT = { outputLabel: "Output", emptyOutput: "No output" } as const;

export const KINDS: Record<AenKind, KindInfo> = {
  edit: { label: "Edit", contentLabel: "Change", ...OUTPUT, icon: IconPencil },
  function_call: {
    label: "Function call",
    contentLabel: "Tool and arguments",
    outputLabel: "Returned value",
    emptyOutput: "Nothing returned",
    icon: IconMathFunction,
  },
  command: {
    label: "Command",
    contentLabel: "Command",
    ...OUTPUT,
    icon: IconTerminal2,
  },
  message: {
    label: "Message",
    contentLabel: "Message",
    ...OUTPUT,
    icon: IconMessage,
  },
  user_input: {
    label: "User input",
    contentLabel: "User input",
    ...OUTPUT,
    icon: IconUser,
  },
};

// The run overview's order.
export const KIND_ORDER: AenKind[] = [
  "edit",
  "command",
  "function_call",
  "message",
  "user_input",
];
