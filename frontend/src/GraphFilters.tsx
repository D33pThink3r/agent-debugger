import type { ReactNode } from "react";
import { Button, Group, Text } from "@mantine/core";
import { IconCircleDashed, type TablerIcon } from "@tabler/icons-react";
import type { StepKind, StepResult } from "./api";
import {
  isHighlightOn,
  KIND_CHIPS,
  type AvailableChips,
  type Highlight,
} from "./graphHighlight";
import type { RunStats } from "./runStats";
import { StatusLine } from "./StatusLine";
import { KINDS } from "./stepKinds";
import { getResultInk, RESULT_STYLES, RESULTS } from "./stepResults";
import { ICON, MUTED_COLOR, TABULAR, WEIGHT } from "./theme";
import classes from "./GraphFilters.module.css";

interface GraphFiltersProps {
  counts: RunStats; // the run's totals, so a chip's number never changes
  // The chips that would match a step with the other group's chips (getAvailableChips).
  available: AvailableChips;
  highlight: Highlight;
  onChange: (highlight: Highlight) => void;
}

function toggle<T>(list: T[], item: T): T[] {
  return list.includes(item)
    ? list.filter((other) => other !== item)
    : [...list, item];
}

// One chip: a toggle button (aria-pressed) with its icon, its word and the run's total. On,
// it takes the coral tint, as "Compare runs" does (§2 Nielsen: consistency), and the line
// after the chips says how many steps match, so the state isn't the tint alone (§1). A chip
// that would match no step, in the run or with the other group's chips, can't be turned on,
// so no click leads to an empty graph (§2 Nielsen: error prevention). A chip that is on
// can always be turned off.
function HighlightChip({
  icon: Icon,
  iconColor,
  label,
  count,
  available,
  pressed,
  onToggle,
}: {
  icon: TablerIcon;
  iconColor: string;
  label: string;
  count: number;
  available: boolean;
  pressed: boolean;
  onToggle: () => void;
}) {
  const disabled = !pressed && !available;
  return (
    <Button
      variant={pressed ? "light" : "default"}
      size="compact-sm"
      // The control radius of the page's other buttons (§2 consistency), not a pill.
      radius="md"
      fw={WEIGHT.medium}
      leftSection={
        <Icon {...ICON} color={disabled ? undefined : iconColor} aria-hidden />
      }
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onToggle}
    >
      {label}{" "}
      <Text
        span
        inherit
        c={pressed ? undefined : "dimmed"}
        ml="xxs"
        style={TABULAR}
      >
        {count}
      </Text>
    </Button>
  );
}

function ChipGroup({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <Group
      gap="xxs"
      wrap="wrap"
      role="group"
      aria-label={label}
      className={classes.group}
    >
      <Text span size="xs" c="dimmed" aria-hidden mr="xxs">
        {label}
      </Text>
      {children}
    </Group>
  );
}

function getMatchText(matching: number, total: number): string {
  return `${matching} of ${total} steps match`;
}

// "31 of 155 steps match", while a chip is on, so the highlight isn't the tint alone (§1).
// Apart from the chips, so it stays in view when a phone moves them behind a "Filter"
// button (#47). Its room is kept while it's empty, as wide as its longest text, so nothing
// moves when a chip turns on (§4 CLS).
export function MatchCount({
  highlight,
  matching,
  total,
}: {
  highlight: Highlight;
  matching: number; // the steps that stay bright
  total: number; // the run's steps, without the task
}) {
  return (
    <div
      className={classes.status}
      style={{ minWidth: `${getMatchText(total, total).length}ch` }}
    >
      <StatusLine size="xs">
        {isHighlightOn(highlight) ? getMatchText(matching, total) : null}
      </StatusLine>
    </div>
  );
}

// The graph page's Kind and Result chips (#51). Turning one on dims the steps that don't
// match, never hides them. A component of its own, so a phone can move it behind a
// "Filter" button (#47).
export default function GraphFilters({
  counts,
  available,
  highlight,
  onChange,
}: GraphFiltersProps) {
  function toggleKind(kind: StepKind) {
    onChange({ ...highlight, kinds: toggle(highlight.kinds, kind) });
  }
  function toggleResult(result: StepResult) {
    onChange({ ...highlight, results: toggle(highlight.results, result) });
  }

  // No box of its own: the groups flow into the row they're put in, the graph page's
  // toolbar, which also holds the legend and the match count.
  return (
    <div className={classes.filters}>
      <ChipGroup label="Kind">
        {KIND_CHIPS.map((kind) => (
          <HighlightChip
            key={kind}
            icon={KINDS[kind].icon}
            iconColor={MUTED_COLOR}
            label={KINDS[kind].label}
            count={counts.kinds[kind]}
            available={available.kinds[kind]}
            pressed={highlight.kinds.includes(kind)}
            onToggle={() => toggleKind(kind)}
          />
        ))}
      </ChipGroup>
      <ChipGroup label="Result">
        {RESULTS.map((result) => (
          <HighlightChip
            key={result}
            // Unknown has no icon on the cards; a dashed circle stands in for it here, so
            // every chip has one.
            icon={RESULT_STYLES[result].icon ?? IconCircleDashed}
            iconColor={getResultInk(result)}
            label={RESULT_STYLES[result].label}
            count={counts.results[result]}
            available={available.results[result]}
            pressed={highlight.results.includes(result)}
            onToggle={() => toggleResult(result)}
          />
        ))}
      </ChipGroup>
    </div>
  );
}
