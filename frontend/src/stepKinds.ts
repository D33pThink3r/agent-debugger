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
  icon: TablerIcon;
}

// Each AEN kind's names and icon in one place, shared by the list, the cards and the popup.
export const KINDS: Record<AenKind, KindInfo> = {
  edit: { label: "Edit", contentLabel: "Change", icon: IconPencil },
  function_call: {
    label: "Function call",
    contentLabel: "Arguments",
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
