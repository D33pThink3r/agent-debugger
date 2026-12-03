import { ActionIcon, Button, Group, type MantineSize } from "@mantine/core";
import { IconArrowLeft, IconArrowRight } from "@tabler/icons-react";
import classes from "./RunView.module.css";
import { NAV_ICON } from "./theme";

interface PreviousNextButtonsProps {
  onPrevious: (() => void) | null; // null on the first AEN or page
  onNext: (() => void) | null; // null on the last AEN or page
  // Each button takes half the row (the run screen and the popup on a phone). Off, they keep
  // the width of their text, for a row they share with other content.
  grow?: boolean;
  // md on the run screen and in the full content popup; sm in the import popup's pager,
  // next to its smaller row buttons.
  size?: MantineSize;
}

// Previous/Next buttons: on a phone, where there is no room for side arrows, in the run screen
// and the full content popup; and for the import popup's pages of dataset runs. Shared, so
// they all look and behave the same (§2 Nielsen: consistency with standards).
export function PreviousNextButtons({
  onPrevious,
  onNext,
  grow = true,
  size = "md",
}: PreviousNextButtonsProps) {
  return (
    <Group grow={grow} wrap="nowrap">
      <Button
        variant="default"
        size={size}
        className={classes.navButton}
        leftSection={<IconArrowLeft {...NAV_ICON} aria-hidden />}
        disabled={!onPrevious}
        onClick={onPrevious ?? undefined}
      >
        Previous
      </Button>
      <Button
        variant="default"
        size={size}
        className={classes.navButton}
        rightSection={<IconArrowRight {...NAV_ICON} aria-hidden />}
        disabled={!onNext}
        onClick={onNext ?? undefined}
      >
        Next
      </Button>
    </Group>
  );
}

interface StepArrowProps {
  direction: "previous" | "next";
  onClick: (() => void) | null; // null when there is no AEN that way
  // On the popup's dark overlay the arrow needs its own raised, round surface;
  // on the page it stays quiet.
  onOverlay?: boolean;
}

// The arrow beside the AENs (run screen) or beside the popup, from sm up.
export function StepArrow({ direction, onClick, onOverlay }: StepArrowProps) {
  const Icon = direction === "previous" ? IconArrowLeft : IconArrowRight;
  return (
    <ActionIcon
      variant={onOverlay ? "default" : "subtle"}
      color={onOverlay ? undefined : "dark"}
      size={onOverlay ? "xl" : "lg"}
      radius={onOverlay ? "xl" : undefined}
      className={classes.arrow}
      aria-label={direction === "previous" ? "Previous" : "Next"}
      disabled={!onClick}
      onClick={onClick ?? undefined}
      style={{ flexShrink: 0 }}
    >
      <Icon {...NAV_ICON} aria-hidden />
    </ActionIcon>
  );
}
