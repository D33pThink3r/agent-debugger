import { useState, type ReactNode } from "react";
import { Button, Drawer, Group, Stack, Text } from "@mantine/core";
import {
  IconCircleDashed,
  IconFilter,
  type TablerIcon,
} from "@tabler/icons-react";
import type { StepKind, StepResult } from "./api";
import { usePopupSettings } from "./hooks";
import {
  isHighlightOn,
  KIND_CHIPS,
  NO_HIGHLIGHT,
  type AvailableChips,
  type Highlight,
} from "./graphHighlight";
import type { RunStats } from "./runStats";
import { StatusLine } from "./StatusLine";
import { KINDS } from "./stepKinds";
import { getResultInk, RESULT_STYLES, RESULTS } from "./stepResults";
import {
  GRAPH,
  ICON,
  MUTED_COLOR,
  MUTED_ICON,
  ROW_BUTTON,
  SECONDARY_BUTTON,
  TABULAR,
  TOUCH_BUTTON,
  TOUCH_TARGET_SIZE,
  WEIGHT,
} from "./theme";
import navClasses from "./RunView.module.css";
import classes from "./GraphFilters.module.css";

interface GraphFiltersProps {
  counts: RunStats; // the run's totals, so a chip's number never changes
  // The chips that would match a step with the other group's chips (getAvailableChips).
  available: AvailableChips;
  highlight: Highlight;
  onChange: (highlight: Highlight) => void;
}

// "compact" for a row of chips beside the graph; "touch" for a panel a finger uses, with
// chips at least 44 px tall (§1 targets).
type ChipSize = "compact" | "touch";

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
  size,
  onToggle,
}: {
  icon: TablerIcon;
  iconColor: string;
  label: string;
  count: number;
  available: boolean;
  pressed: boolean;
  size: ChipSize;
  onToggle: () => void;
}) {
  const disabled = !pressed && !available;
  const touch = size === "touch";
  return (
    <Button
      variant={pressed ? "light" : "default"}
      // At least 44 px tall for a finger on the touch panel (§1 targets).
      {...(touch ? TOUCH_BUTTON : { size: "compact-sm" })}
      // The app's disabled look, not Mantine's grey (§2 consistency).
      className={navClasses.navButton}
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
  labelWidth,
  children,
}: {
  label: string;
  // The label's width, a CSS length, when two groups share one, so their chips start on one
  // line.
  labelWidth?: string;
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
      <Text
        span
        size="xs"
        c="dimmed"
        aria-hidden
        mr="xxs"
        w={labelWidth}
        style={labelWidth === undefined ? undefined : { flexShrink: 0 }}
      >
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
  inRow = false,
}: {
  highlight: Highlight;
  matching: number; // the steps that stay bright
  total: number; // the run's steps, without the task
  // The copy in FilterMenu's row (#47). It is not live: the panel's copy announces every
  // change, and that only happens while the panel is open, so one copy is announced at a
  // time. It takes no room while nothing is on, so a phone's row stays on one line, and
  // the room it takes when a chip turns on is after the user's own input, which isn't
  // counted as a layout shift (§4 CLS).
  inRow?: boolean;
}) {
  const on = isHighlightOn(highlight);
  if (inRow) {
    if (!on) return null;
    return (
      <Text c="dimmed" size="xs" style={TABULAR}>
        {getMatchText(matching, total)}
      </Text>
    );
  }
  const text = on ? getMatchText(matching, total) : null;
  return (
    <div
      className={classes.status}
      style={{ minWidth: `${getMatchText(total, total).length}ch` }}
    >
      <StatusLine size="xs">{text}</StatusLine>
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
  size = "compact",
}: GraphFiltersProps & { size?: ChipSize }) {
  function toggleKind(kind: StepKind) {
    onChange({ ...highlight, kinds: toggle(highlight.kinds, kind) });
  }
  function toggleResult(result: StepResult) {
    onChange({ ...highlight, results: toggle(highlight.results, result) });
  }

  // Both groups share the labels' width on the touch panel, so their chips start on one line.
  const labelWidth = size === "touch" ? GRAPH.chipLabelWidth : undefined;

  // No box of its own: the groups flow into the row they're put in, the graph page's
  // toolbar, which also holds the legend and the match count.
  return (
    <div className={classes.filters}>
      <ChipGroup label="Kind" labelWidth={labelWidth}>
        {KIND_CHIPS.map((kind) => (
          <HighlightChip
            key={kind}
            icon={KINDS[kind].icon}
            iconColor={MUTED_COLOR}
            label={KINDS[kind].label}
            count={counts.kinds[kind]}
            available={available.kinds[kind]}
            pressed={highlight.kinds.includes(kind)}
            size={size}
            onToggle={() => toggleKind(kind)}
          />
        ))}
      </ChipGroup>
      <ChipGroup label="Result" labelWidth={labelWidth}>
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
            size={size}
            onToggle={() => toggleResult(result)}
          />
        ))}
      </ChipGroup>
    </div>
  );
}

interface FilterMenuProps extends GraphFiltersProps {
  matching: number; // the steps that stay bright
  total: number; // the run's steps, without the task
  legend?: ReactNode; // the graph's legend, in the panel (#47)
}

// On the compact graph page (#47) the chips move behind one Filter button that says how many
// are on, and opens them in a panel from the bottom. The match count stays in the row beside
// the button, and the panel holds the same chips, the legend, the count again and Clear, so
// the page's toolbar keeps to one control on a phone.
export function FilterMenu({
  counts,
  available,
  highlight,
  onChange,
  matching,
  total,
  legend,
}: FilterMenuProps) {
  const [opened, setOpened] = useState(false);
  const popup = usePopupSettings();
  const chipsOn = highlight.kinds.length + highlight.results.length;

  return (
    <>
      <Button
        {...SECONDARY_BUTTON}
        {...ROW_BUTTON}
        leftSection={<IconFilter {...MUTED_ICON} aria-hidden />}
        aria-haspopup="dialog"
        aria-expanded={opened}
        onClick={() => setOpened(true)}
      >
        {chipsOn > 0 ? `Filter · ${chipsOn}` : "Filter"}
      </Button>
      {/* Not live, and no room while nothing is on: the panel's count is the live one (see
          MatchCount). */}
      <MatchCount
        highlight={highlight}
        matching={matching}
        total={total}
        inRow
      />
      <Drawer
        opened={opened}
        onClose={() => setOpened(false)}
        position="bottom"
        size="auto"
        title="Highlight steps"
        transitionProps={popup.motion}
        // The drawer only exists on the compact page, so its close button is always a
        // finger's target. usePopupSettings' close button is smaller than that on a phone
        // held sideways, which is wider than sm, so the size is set here (§1 targets).
        closeButtonProps={{
          size: TOUCH_TARGET_SIZE,
          "aria-label": "Close highlight steps",
        }}
      >
        <Stack gap="md">
          <Group gap="md" wrap="wrap">
            <GraphFilters
              counts={counts}
              available={available}
              highlight={highlight}
              onChange={onChange}
              size="touch"
            />
          </Group>
          {legend && (
            // The compact page has no room for the legend in its row, so it sits in the panel
            // (#47).
            <Stack gap="xxs">
              <Text size="xs" c="dimmed">
                Lines
              </Text>
              {legend}
            </Stack>
          )}
          <Group justify="space-between" align="center" gap="md" wrap="wrap">
            <MatchCount
              highlight={highlight}
              matching={matching}
              total={total}
            />
            <Button
              variant="default"
              {...TOUCH_BUTTON}
              className={navClasses.navButton}
              disabled={!isHighlightOn(highlight)}
              onClick={() => onChange(NO_HIGHLIGHT)}
            >
              Clear
            </Button>
          </Group>
        </Stack>
      </Drawer>
    </>
  );
}
