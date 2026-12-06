// What the places that list runs share: the run library's table, the import popup (its
// dataset table and its uploaded files), the run sidebar and the comparison (#20). A run's
// result, its links to its run page, and the table parts.
import type { ReactNode, Ref } from "react";
import {
  Anchor,
  type AnchorProps,
  Badge,
  Button,
  type ButtonProps,
  Group,
  Paper,
  Table,
  Text,
  useMantineTheme,
  VisuallyHidden,
} from "@mantine/core";
import {
  IconCircleX,
  IconColumns2,
  type TablerIcon,
} from "@tabler/icons-react";
import { Link } from "react-router";
import type { RunSummary } from "./api";
import { getRunName, type RunSide } from "./comparison";
import { ResultLabel } from "./ResultLabel";
import { runPath } from "./routes";
import { RESULT_STYLES, type ResultLabelStyle } from "./stepResults";
import { COMPARE_RUNS, DETAIL_SEPARATOR, plural } from "./text";
import { ICON, outOfReach, TARGET_SIZE, WEIGHT } from "./theme";
import classes from "./RunTableParts.module.css";

// The API says solved: true or false; filters and Result columns use these words.
export type RunResult = "solved" | "failed";

export function getRunResult(solved: boolean): RunResult {
  return solved ? "solved" : "failed";
}

// A step result's shape, but a run's result always has an icon and a colour.
type RunResultStyle = ResultLabelStyle & { icon: TablerIcon; color: string };

// Icon and word, so the result never depends on colour alone (§1). The colours and the
// check come from the step results; a failed run gets its own icon.
export const RUN_RESULT_STYLES: Record<RunResult, RunResultStyle> = {
  solved: {
    label: "Solved",
    icon: RESULT_STYLES.success.icon,
    color: RESULT_STYLES.success.color,
  },
  failed: {
    label: "Failed",
    icon: IconCircleX,
    color: RESULT_STYLES.error.color,
  },
};

// A run's result. In a table its word is in the result's colour. `quiet` is for a dense list
// (the run sidebar): a smaller word in the muted ink, with the colour left to the icon, and
// `children` after it, such as the step count.
export function RunResultLabel({
  solved,
  quiet = false,
  children,
}: {
  solved: boolean;
  quiet?: boolean;
  children?: ReactNode;
}) {
  const result = RUN_RESULT_STYLES[getRunResult(solved)];
  return quiet ? (
    <ResultLabel result={result} size="xs" c="dimmed">
      {children}
    </ResultLabel>
  ) : (
    <ResultLabel result={result} c={result.color} fw={WEIGHT.medium}>
      {children}
    </ResultLabel>
  );
}

// A run in words, its task, result and step count, which tell runs of one task apart: the
// run library's checkbox and the comparison's dropdowns name a run this way (#20).
export function describeRun(run: RunSummary): string {
  const result = RUN_RESULT_STYLES[getRunResult(run.solved)].label;
  return `${run.instance_id}${DETAIL_SEPARATOR}${result}${describeStepCount(run.step_count)}`;
}

// " · 14 steps": the step count after a run's result, in words and in RunResultLine.
function describeStepCount(stepCount: number): string {
  return `${DETAIL_SEPARATOR}${plural(stepCount, "step")}`;
}

// A run's result and step count in a dense line (RunResultLabel's quiet form): under a run's
// name in the lists to choose from, and over a comparison's column (#20).
export function RunResultLine({
  solved,
  stepCount,
}: {
  solved: boolean;
  stepCount: number;
}) {
  return (
    <RunResultLabel solved={solved} quiet>
      {describeStepCount(stepCount)}
    </RunResultLabel>
  );
}

// "Compare runs", which starts choosing runs to compare (#20), in the run library and the run
// sidebar: a toggle (aria-pressed). Pressed, it takes the coral tint, and a hint next to it
// says what to do, so the state doesn't rely on the tint alone (§1). Pressed again, it stops
// choosing (§2 user control).
export function CompareRunsButton({
  pressed,
  onToggle,
  ...props
}: {
  pressed: boolean;
  onToggle: () => void;
} & Pick<ButtonProps, "fullWidth" | "justify" | "disabled"> & {
    "aria-describedby"?: string;
    ref?: Ref<HTMLButtonElement>;
  }) {
  return (
    <Button
      variant={pressed ? "light" : "default"}
      leftSection={<IconColumns2 {...ICON} aria-hidden />}
      aria-pressed={pressed}
      onClick={onToggle}
      {...props}
    >
      {COMPARE_RUNS}
    </Button>
  );
}

// A run in a list to choose from, the run sidebar's and the comparison's dropdowns (#20): its
// name, then its result (icon and word, §1) and step count. Runs of the same task share a
// name, so the second line tells them apart. `children` sit after the name, such as its
// "Run A" mark.
export function RunLines({
  run,
  children,
}: {
  run: RunSummary;
  children?: ReactNode;
}) {
  return (
    <>
      <Group gap="xs" wrap="nowrap" justify="space-between">
        <Text ff="monospace" size="sm" truncate="end">
          {run.instance_id}
        </Text>
        {children}
      </Group>
      <RunResultLine solved={run.solved} stepCount={run.step_count} />
    </>
  );
}

// "Run A" or "Run B", the name of a compared run (#20), over its column in the comparison and
// beside it in the run sidebar. In words, so the two compared runs are told apart and never
// by colour alone (§1). Neutral, so the coral is left to the first divergence and the open
// page (§2 visual hierarchy).
export function RunMark({ side }: { side: RunSide }) {
  return (
    <Badge
      variant="default"
      c="dimmed"
      radius="xl"
      tt="none"
      style={{ flexShrink: 0 }}
    >
      {getRunName(side)}
    </Badge>
  );
}

// The bordered region where the runs appear. The table and the empty states share it,
// so the page keeps its shape when a filter matches nothing (§2 Gestalt grouping).
// className: for the page's layout, such as the dataset runs filling a phone's screen.
export function RunRegion({
  padded,
  className,
  children,
}: {
  padded?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const theme = useMantineTheme();
  return (
    <Paper
      className={className}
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

type RunLinkProps = {
  runId: number;
  children: ReactNode;
  ref?: Ref<HTMLAnchorElement>;
} & Pick<AnchorProps, "c" | "underline" | "className" | "style">;

// Every link to a run's run page, in the text size around it.
function RunLink({ runId, ...props }: RunLinkProps) {
  return <Anchor component={Link} to={runPath(runId)} inherit {...props} />;
}

// A link to an imported run's run page, after its import in the popup. A line as tall as
// the smallest target (§1 targets). `hiddenLabel` tells the links apart for screen readers.
export function OpenRunLink({
  runId,
  hiddenLabel,
  ref,
}: {
  runId: number;
  hiddenLabel: string;
  ref?: Ref<HTMLAnchorElement>;
}) {
  return (
    <RunLink
      ref={ref}
      runId={runId}
      underline="always"
      style={{ display: "inline-block", lineHeight: `${TARGET_SIZE}px` }}
    >
      Open
      <VisuallyHidden component="span">{` ${hiddenLabel}`}</VisuallyHidden>
    </RunLink>
  );
}

// A table row that opens a run: a click anywhere in it follows the run name's link
// (TaskCell with a runId). `selected`: the run is selected for a comparison (#20).
// `unpickable`: a run that can't be picked now, such as a run of another task, out of reach
// as in the run sidebar.
export function RunRow({
  selected = false,
  unpickable = false,
  children,
}: {
  selected?: boolean;
  unpickable?: boolean;
  children: ReactNode;
}) {
  return (
    <Table.Tr
      className={classes.runRow}
      data-selected={selected || undefined}
      {...outOfReach(unpickable)}
    >
      {children}
    </Table.Tr>
  );
}

// The class for a control in a RunRow, so a click on it doesn't follow the run's link.
export const OVER_ROW_LINK = classes.overRowLink;

// The Task column: the task's name, its title below, then anything a table adds. With a
// runId the name links to the run's run page, and the table puts it in a RunRow.
export function TaskCell({
  instanceId,
  title,
  runId,
  children,
}: {
  instanceId: string;
  title: string | null;
  runId?: number;
  children?: ReactNode;
}) {
  return (
    // The Task column takes the space the others leave (width 100%), and maxWidth 0 stops
    // a long title from widening it, so the title is cut instead.
    <Table.Td style={{ width: "100%", maxWidth: 0, minWidth: TASK_MIN_WIDTH }}>
      <Text
        inherit
        ff="monospace"
        className={classes.taskName}
        title={instanceId}
      >
        {runId === undefined ? (
          instanceId
        ) : (
          <RunLink
            runId={runId}
            c="inherit"
            underline="never"
            className={classes.runName}
          >
            {instanceId}
          </RunLink>
        )}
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
