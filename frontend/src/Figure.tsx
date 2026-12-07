import type { ReactNode } from "react";
import { Text } from "@mantine/core";
import { TABULAR } from "./theme";

interface FigureProps {
  children: ReactNode;
  dimmed?: boolean; // for context, such as a share or a total
  ml?: "auto";
}

// A number in mono with digits of equal width, so figures line up: the run overview's
// counts, a step card's "of 155" and the Flags panel's count. Dimmed, it is context that
// stays quieter than what it counts (§2 visual hierarchy).
export function Figure({ children, dimmed = false, ml }: FigureProps) {
  return (
    <Text
      size="sm"
      c={dimmed ? "dimmed" : undefined}
      ff="monospace"
      ml={ml}
      style={TABULAR}
    >
      {children}
    </Text>
  );
}
