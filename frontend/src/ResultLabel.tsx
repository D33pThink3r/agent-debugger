import type { ReactNode } from "react";
import { Group, Text, type MantineSize } from "@mantine/core";
import type { ResultLabelStyle } from "./stepResults";
import { ICON } from "./theme";

interface ResultLabelProps {
  result: ResultLabelStyle;
  icon?: { size: number; stroke: number };
  c?: string;
  fw?: number;
  size?: MantineSize;
  children?: ReactNode; // more words after the result's, such as " · 9 steps"
}

// An icon next to the word, so a result never depends on colour alone.
export function ResultLabel({
  result,
  icon = ICON,
  c,
  fw,
  size = "sm",
  children,
}: ResultLabelProps) {
  const { label, icon: Icon, color } = result;
  return (
    <Group component="span" gap="xs" wrap="nowrap">
      {Icon && <Icon {...icon} color={color ?? undefined} aria-hidden />}
      <Text span size={size} c={c} fw={fw}>
        {label}
        {children}
      </Text>
    </Group>
  );
}
