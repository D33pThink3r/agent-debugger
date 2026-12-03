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
  label: string; // the card's kind label
  contentLabel: string; // the popup's main section; a message has no command, so it shows its text
  outputLabel?: string; // the popup's output section, when it isn't "Output"
  emptyOutput?: string; // what that section says when it's empty, when it isn't "No output"
  icon: TablerIcon;
}

// Each AEN kind's names and icon in one place, shared by the list, the cards, the popup
// and the run overview.
export const KINDS: Record<AenKind, KindInfo> = {
  edit: { label: "Edit", contentLabel: "Change", icon: IconPencil },
  function_call: {
    label: "Function call",
    contentLabel: "Tool and arguments",
    // What a tool gives back is a value, not a program's output (#10).
    outputLabel: "Returned value",
    emptyOutput: "Nothing returned",
    icon: IconMathFunction,
  },
  command: { label: "Command", contentLabel: "Command", icon: IconTerminal2 },
  message: { label: "Message", contentLabel: "Message", icon: IconMessage },
  user_input: {
    label: "User input",
    contentLabel: "User input",
    icon: IconUser,
  },
};

// Every kind, in the order the run overview lists them: the steps' kinds first, then the
// task's user input.
export const KIND_ORDER: AenKind[] = [
  "edit",
  "command",
  "function_call",
  "message",
  "user_input",
];
