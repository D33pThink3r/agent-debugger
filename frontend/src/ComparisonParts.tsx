// What the comparison's lists, of steps (#20) and of phases (#63), and its full content popup
// share.
import type { ReactNode } from "react";
import { Group, Stack, Text, VisuallyHidden } from "@mantine/core";
import {
  IconArrowLeft,
  IconArrowRight,
  IconArrowsSplit2,
  IconEqual,
  IconEqualNot,
  type TablerIcon,
} from "@tabler/icons-react";
import { getTaskSummary } from "./aens";
import type { PairMatch, Run } from "./api";
import {
  describeMissing,
  describeOnlyIn,
  type ComparedItem,
  type RunSide,
} from "./comparison";
import { DIVERGE_HERE } from "./text";
import { DIVERGENCE_INK, ICON, NAV_ICON, WEIGHT, WRAP } from "./theme";
import classes from "./ComparisonView.module.css";

// The words that mark where the runs diverge, in the coral accent with their icon: the
// first divergence in the summary, over its row in the list, and in the popup on a row that
// differs.
export function DivergenceLabel({ children }: { children: string }) {
  return (
    <Group gap="xs" wrap="nowrap" c={DIVERGENCE_INK}>
      <IconArrowsSplit2 {...ICON} aria-hidden />
      <Text inherit fw={WEIGHT.strong}>
        {children}
      </Text>
    </Group>
  );
}

// "The runs diverge here", in the small size: over the first divergence's row, and under
// the popup's title on a row that differs.
export function DivergeHere({ className }: { className?: string }) {
  return (
    <Text component="div" size="sm" className={className}>
      <DivergenceLabel>{DIVERGE_HERE}</DivergenceLabel>
    </Text>
  );
}

// "No matching step in Run A", across from a step only the other run has; "No matching phase
// in Run A" with item "phase".
export function MissingItem({
  side,
  item = "step",
}: {
  side: RunSide;
  item?: ComparedItem;
}) {
  return (
    <Text size="sm" c="dimmed">
      {describeMissing(side, item)}
    </Text>
  );
}

// Each pair's mark in the middle column: an icon and a word, so the difference never
// depends on colour alone (§1). Pairs that differ are in the text colour, pairs that are
// the same in the muted ink, so the differences stand out (§2 visual hierarchy).
const MARKS: Record<PairMatch, { label: string; icon: TablerIcon }> = {
  same: { label: "Same", icon: IconEqual },
  different: { label: "Differs", icon: IconEqualNot },
  only_a: { label: describeOnlyIn(0), icon: IconArrowLeft },
  only_b: { label: describeOnlyIn(1), icon: IconArrowRight },
};

// The dashed outline of a card with nothing in it: across from a step or phase only the other
// run has, and where the steps will be before the runs are chosen.
export function EmptySlot({ children }: { children?: ReactNode }) {
  return <div className={classes.emptySlot}>{children}</div>;
}

// On a phone the middle column only has room for the icon: the word stays for screen readers.
export function Mark({ match }: { match: PairMatch }) {
  const { label, icon: Icon } = MARKS[match];
  return (
    <Text
      component="div"
      size="sm"
      fw={WEIGHT.medium}
      c={match === "same" ? "dimmed" : undefined}
      className={classes.mark}
    >
      <Icon {...NAV_ICON} aria-hidden />
      <Text inherit visibleFrom="sm" aria-hidden>
        {label}
      </Text>
      <VisuallyHidden>{label}</VisuallyHidden>
    </Text>
  );
}

// The comparison's three columns: Run A's, the middle one with each row's mark (empty over
// the column headers), and Run B's. The column headers and every row share them, so the
// columns line up all the way down. `header`: the column headers' row, with its line below.
export function Columns({
  a,
  mark,
  b,
  header = false,
  minHeight,
}: {
  a: ReactNode;
  mark?: ReactNode;
  b: ReactNode;
  header?: boolean;
  minHeight?: number;
}) {
  return (
    <div
      className={
        header ? `${classes.columns} ${classes.headerColumns}` : classes.columns
      }
      style={minHeight === undefined ? undefined : { minHeight }}
    >
      {a}
      {mark ?? <span />}
      {b}
    </div>
  );
}

// Both runs are of one task: its name and title once, over both columns, under the page's
// title and dropdowns (ComparePage), on both of the comparison's views.
export function TaskHeading({ run }: { run: Run }) {
  return (
    <Stack gap="xxs">
      <Text ff="monospace" style={WRAP}>
        {run.instance_id}
      </Text>
      <Text size="sm" c="dimmed">
        {getTaskSummary(run.task)}
      </Text>
    </Stack>
  );
}
