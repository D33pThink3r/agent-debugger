import { useId, type ReactNode } from "react";
import { Anchor, Button, Group, Stack, Text } from "@mantine/core";
import {
  IconArrowLeft,
  IconArrowRight,
  IconFlagFilled,
} from "@tabler/icons-react";
import { getStepTitle, stepNumber } from "./aens";
import type { Flag, OutcomeSummary } from "./api";
import type { Finding } from "./findings";
import { flagEntryId, flagLabelInText } from "./flags";
import { StatusLine } from "./StatusLine";
import {
  HAIRLINE,
  ICON_AT_FIRST_LINE,
  MUTED_ICON,
  SECONDARY_BUTTON,
  TARGET_SIZE,
  WEIGHT,
  WRAP,
} from "./theme";
import classes from "./RunView.module.css";

// What the row can do: wait for the flags, step through them, or say why it can't.
// "failed" says nothing here: the Flags panel below shows the error and Try again.
export type FlagNavigationState =
  | "loading"
  | "failed"
  | "navigable"
  | "no-flags"
  | "all-rejected"
  | "none-navigable";

const STATE_MESSAGES: Partial<Record<FlagNavigationState, string>> = {
  loading: "Loading flags …",
  "no-flags": "No failure flags for this run",
  "all-rejected": "All failure flags were rejected",
};

interface FlagNavigationProps {
  // The merged flags before and after the centre (findings.ts, #62).
  previous: Finding | undefined;
  next: Finding | undefined;
  state: FlagNavigationState;
  onSelect: (finding: Finding) => void;
  // The run's starting point (StartHere), in the same row, so it adds no row of its own
  // when the outcome arrives after the run (§4 CLS).
  children?: ReactNode;
}

// The secondary look of every button beside a run's heading (SECONDARY_BUTTON), so the
// flag row doesn't outweigh the run's title. md between the pairs, xs within each.
export function FlagNavigation({
  previous,
  next,
  state,
  onSelect,
  children,
}: FlagNavigationProps) {
  // With flags to visit, a button with nowhere to go stays focusable (aria-disabled), so
  // a keyboard user's focus stays on Next flag after jumping to the last finding instead of
  // dropping to the page (§1 focus). Without any, both are plainly disabled.
  const navigable = state === "navigable";
  function disabledProps(target: Finding | undefined) {
    if (target) return {};
    return navigable
      ? { "data-disabled": true, "aria-disabled": true }
      : { disabled: true };
  }

  return (
    <Group
      component="nav"
      aria-label="Failure flags"
      gap="md"
      className={classes.flagNavigation}
    >
      <Group gap="xs">
        <Button
          {...SECONDARY_BUTTON}
          leftSection={<IconArrowLeft {...MUTED_ICON} aria-hidden />}
          {...disabledProps(previous)}
          onClick={() => previous && onSelect(previous)}
        >
          Previous flag
        </Button>
        <Button
          {...SECONDARY_BUTTON}
          rightSection={<IconArrowRight {...MUTED_ICON} aria-hidden />}
          {...disabledProps(next)}
          onClick={() => next && onSelect(next)}
        >
          Next flag
        </Button>
        <StatusLine size="sm">{STATE_MESSAGES[state] ?? null}</StatusLine>
      </Group>
      {children}
    </Group>
  );
}

export function StartHere({
  summary,
  stepCount,
  onSelectStep,
}: {
  summary?: OutcomeSummary | null;
  stepCount: number;
  onSelectStep: (index: number) => void;
}) {
  const reasonId = useId();
  const position = summary?.start_step;
  if (
    position == null ||
    !Number.isInteger(position) ||
    position < 0 ||
    position >= stepCount
  )
    return null;
  const reason = summary?.start_reason;
  return (
    <Group gap="xs">
      <Button
        {...SECONDARY_BUTTON}
        aria-describedby={reason ? reasonId : undefined}
        onClick={() => onSelectStep(stepNumber(position))}
      >
        Start here: {getStepTitle(position)}
      </Button>
      {reason && (
        <Text id={reasonId} size="sm" c="dimmed" style={WRAP}>
          {reason}
        </Text>
      )}
    </Group>
  );
}

export function StepFlags({
  flags,
  selected,
  onReveal,
}: {
  flags: Flag[];
  selected?: Flag;
  onReveal: (id: number) => void;
}) {
  if (flags.length === 0) return null;
  // A hairline sets the flags apart from the step's own details (§2 Gestalt: a line, not
  // spacing alone), and each starts with the timeline marker's flag, so both read as the
  // same finding.
  return (
    <Stack
      component="ul"
      aria-label="Failure flags for this step"
      role="list"
      gap="xs"
      m={0}
      px={0}
      pb={0}
      pt="xs"
      style={{ listStyle: "none", borderTop: HAIRLINE }}
    >
      {flags.map((flag) => (
        <li key={flag.id}>
          {/* sm, so the icon's 1lh is the summary's line and it centres on it. */}
          <Group gap="xs" wrap="nowrap" align="flex-start" fz="sm">
            <IconFlagFilled
              {...MUTED_ICON}
              style={ICON_AT_FIRST_LINE}
              aria-hidden
            />
            <div>
              <Text size="sm" style={WRAP}>
                {flag.summary}
              </Text>
              <Anchor
                href={`#${flagEntryId(flag.id)}`}
                size="sm"
                // Always underlined, so a link never reads as one of the coloured severity
                // marks near it (unslop, #62).
                underline="always"
                mih={TARGET_SIZE}
                style={{ display: "inline-flex", alignItems: "center" }}
                fw={selected?.id === flag.id ? WEIGHT.strong : undefined}
                aria-current={selected?.id === flag.id ? "true" : undefined}
                onClick={(event) => {
                  event.preventDefault();
                  onReveal(flag.id);
                }}
              >
                View {flagLabelInText(flag)} in Flags
              </Anchor>
            </div>
          </Group>
        </li>
      ))}
    </Stack>
  );
}
