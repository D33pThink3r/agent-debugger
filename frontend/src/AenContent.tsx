import { useId, useState, type Ref } from "react";
import {
  Button,
  Code,
  Group,
  Stack,
  Text,
  useMantineTheme,
} from "@mantine/core";
import {
  IconArrowsMaximize,
  IconChevronDown,
  IconChevronUp,
} from "@tabler/icons-react";
import type { Step } from "./api";
import {
  getOutputKeyLines,
  getReason,
  KEY_LINE_KINDS,
  type KeyLineKind,
} from "./aenDetails";
import { HAIRLINE, ICON, WRAP } from "./theme";

// Secondary buttons: a raised surface with a hairline reads as clickable (§2 Nielsen: consistency with standards),
// while the red badges stay the loudest thing on the card. Icons take the muted role.
const SECONDARY_BUTTON = {
  variant: "default",
  size: "compact-sm",
  fw: 500,
} as const;
const MUTED_ICON = { ...ICON, color: "var(--mantine-color-dimmed)" } as const;

interface FullContentButtonProps {
  onOpenFull: () => void;
  fullContentRef?: Ref<HTMLButtonElement>;
}

// Shared by the step cards and the task card, so both look and behave the same
// (§2 Nielsen: consistency with standards).
export function FullContentButton({
  onOpenFull,
  fullContentRef,
}: FullContentButtonProps) {
  return (
    <Button
      {...SECONDARY_BUTTON}
      leftSection={<IconArrowsMaximize {...MUTED_ICON} aria-hidden />}
      ref={fullContentRef}
      onClick={onOpenFull}
    >
      Full content
    </Button>
  );
}

interface AenContentProps {
  step: Step;
  onOpenFull: () => void; // the popup lives in RunView, so it can move between steps
  fullContentRef?: Ref<HTMLButtonElement>; // where focus returns when the popup closes
}

export function AenContent({
  step,
  onOpenFull,
  fullContentRef,
}: AenContentProps) {
  // One line to recognise the step at a glance; the rest waits behind "Full content".
  const summary = (step.command ?? step.text).trim().split("\n")[0];
  const [openKind, setOpenKind] = useState<KeyLineKind | null>(null);
  const panelId = useId();
  const reason = getReason(step);
  const [reasonOpen, setReasonOpen] = useState(false);
  const reasonId = useId();
  // The same chevrons as the badges: one disclosure convention on the card.
  const ReasonChevron = reasonOpen ? IconChevronUp : IconChevronDown;
  const theme = useMantineTheme();

  const { lines, byLine, counts } = getOutputKeyLines(step);

  return (
    <Stack gap="sm">
      <Text ff="monospace" size="sm" truncate="end">
        {summary}
      </Text>
      {/* Badges and their lines are one group: xs (8) inside it, sm (12) to the next group. */}
      {counts.size > 0 && (
        <Stack gap="xs">
          <Group gap="xs">
            {KEY_LINE_KINDS.filter((k) => counts.has(k.kind)).map((badge) => {
              const open = openKind === badge.kind;
              const Chevron = open ? IconChevronUp : IconChevronDown;
              return (
                // A disclosure button: aria-expanded tells screen readers whether the lines show.
                <Button
                  key={badge.kind}
                  color="negative"
                  variant={open ? "filled" : "light"}
                  size="compact-sm"
                  radius="sm"
                  aria-expanded={open}
                  aria-controls={open ? panelId : undefined}
                  leftSection={<badge.icon {...ICON} aria-hidden />}
                  rightSection={<Chevron {...ICON} aria-hidden />}
                  onClick={() => setOpenKind(open ? null : badge.kind)}
                >
                  {badge.badge(counts.get(badge.kind) ?? 0)}
                </Button>
              );
            })}
          </Group>
          {openKind && (
            // Warm canvas and a hairline, not Mantine's cool grey, to match the theme.
            <Code
              block
              id={panelId}
              bg={theme.other.canvas}
              style={{ ...WRAP, border: HAIRLINE }}
            >
              {[...byLine]
                .filter(([, kind]) => kind === openKind)
                .map(([i]) => (
                  <span key={i} style={{ display: "block" }}>
                    {lines[i]}
                  </span>
                ))}
              {/* The exit badge can come from the recorded exit code alone, with no line to show. */}
              {openKind === "exit_code" &&
                ![...byLine.values()].includes("exit_code") &&
                `Exit code ${step.exit_code}`}
            </Code>
          )}
        </Stack>
      )}
      {/* The card's actions in one row; the reason opens below the row, not between them. */}
      <Stack gap="xs">
        <Group gap="xs">
          {reason && (
            <Button
              {...SECONDARY_BUTTON}
              aria-expanded={reasonOpen}
              aria-controls={reasonOpen ? reasonId : undefined}
              leftSection={<ReasonChevron {...MUTED_ICON} aria-hidden />}
              onClick={() => setReasonOpen(!reasonOpen)}
            >
              Reason
            </Button>
          )}
          <FullContentButton
            onOpenFull={onOpenFull}
            fullContentRef={fullContentRef}
          />
        </Group>
        {reason && reasonOpen && (
          <Text id={reasonId} size="sm" style={WRAP}>
            {reason}
          </Text>
        )}
      </Stack>
    </Stack>
  );
}
