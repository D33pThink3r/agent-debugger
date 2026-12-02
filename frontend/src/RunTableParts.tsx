// What the tables of runs share: the run library and the import popup's dataset runs.
import type { ReactNode } from "react";
import { Group, Paper, Table, Text, useMantineTheme } from "@mantine/core";
import {
  IconCircleCheck,
  IconCircleX,
  type TablerIcon,
} from "@tabler/icons-react";
import { ICON, WEIGHT, WRAP } from "./theme";

// The API says solved: true or false; filters and Result columns use these words.
export type RunResult = "solved" | "failed";

export function getRunResult(solved: boolean): RunResult {
  return solved ? "solved" : "failed";
}

interface RunResultStyle {
  label: string;
  icon: TablerIcon;
  color: string;
}

// Icon and word, so the result never depends on colour alone (§1).
export const RUN_RESULT_STYLES: Record<RunResult, RunResultStyle> = {
  solved: {
    label: "Solved",
    icon: IconCircleCheck,
    color: "var(--mantine-color-positive-7)",
  },
  failed: {
    label: "Failed",
    icon: IconCircleX,
    color: "var(--mantine-color-negative-7)",
  },
};

export function RunResultLabel({ solved }: { solved: boolean }) {
  const { label, icon: Icon, color } = RUN_RESULT_STYLES[getRunResult(solved)];
  return (
    <Group gap="xs" wrap="nowrap" c={color}>
      <Icon {...ICON} aria-hidden />
      <Text span inherit fw={WEIGHT.medium}>
        {label}
      </Text>
    </Group>
  );
}

// The bordered region where the runs appear. The table and the empty states share it,
// so the page keeps its shape when a filter matches nothing (§2 Gestalt grouping).
export function RunRegion({
  padded,
  children,
}: {
  padded?: boolean;
  children: ReactNode;
}) {
  const theme = useMantineTheme();
  return (
    <Paper
      withBorder
      radius="lg"
      p={padded ? "xl" : 0}
      bg={theme.other.surface}
      style={{ borderColor: theme.other.hairline, overflow: "hidden" }}
    >
      {children}
    </Paper>
  );
}

// The Task column never gets narrower than this, so a run's ID stays readable on a phone.
const TASK_MIN_WIDTH = "16ch";

// The Task column: the task's name, its title below, then anything a table adds.
export function TaskCell({
  instanceId,
  title,
  children,
}: {
  instanceId: string;
  title: string | null;
  children?: ReactNode;
}) {
  return (
    // The Task column takes the space the others leave (width 100%), and maxWidth 0 stops
    // a long title from widening it, so the title is cut instead.
    <Table.Td style={{ width: "100%", maxWidth: 0, minWidth: TASK_MIN_WIDTH }}>
      <Text inherit ff="monospace" style={WRAP}>
        {instanceId}
      </Text>
      {/* Dimmed (theme.other.muted) on white is about 6.6:1 (§1 contrast). The title attribute
          shows the whole title on hover; screen readers read it in full anyway.
          "No title" keeps every row the same height. */}
      {title ? (
        <Text size="sm" c="dimmed" truncate="end" title={title}>
          {title}
        </Text>
      ) : (
        <Text size="sm" c="dimmed">
          No title
        </Text>
      )}
      {children}
    </Table.Td>
  );
}
