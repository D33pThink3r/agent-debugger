import {
  Anchor,
  Box,
  Button,
  Group,
  Stack,
  Text,
  useMantineTheme,
  VisuallyHidden,
} from "@mantine/core";
import { IconFocus2 } from "@tabler/icons-react";
import { useEffect, useRef } from "react";
import { Link } from "react-router";
import { ErrorMessage } from "./ErrorMessage";
import { useMotion } from "./hooks";
import { useReturnState } from "./loginReturn";
import { ROUTES } from "./routes";
import { StatusLine } from "./StatusLine";
import { WHERE_TO_LOOK } from "./text";
import {
  CARD_ACTIONS_ROOM,
  HAIRLINE,
  HINT_MIN_HEIGHT,
  ICON,
  MUTED_ICON,
  SECONDARY_BUTTON,
  TARGET_SIZE,
  WEIGHT,
  WRAP,
} from "./theme";
import type { HintState } from "./useHint";

// The target icon of the hint and of its line, not the robot, which marks only the AI
// analysis (Flag decision 9; Where to look decision 8).
export const LookIcon = IconFocus2;

interface WhereToLookButtonProps {
  hint: HintState;
}

// The card's action for a step whose output is long: the button when nothing is stored yet,
// the login link when logged out (§5 only changes need a login), nothing once asked: the box
// above the actions holds the answer then.
export function WhereToLookButton({ hint }: WhereToLookButtonProps) {
  const returnState = useReturnState();
  const { view } = hint;
  if (view.kind === "logged-out") {
    return (
      // At least 24 px tall, as a target on its own needs, and centred on the buttons beside it
      // in the card's actions row (§1 targets).
      <Anchor
        component={Link}
        to={ROUTES.login}
        state={returnState}
        size="sm"
        mih={TARGET_SIZE}
        style={{ display: "inline-flex", alignItems: "center" }}
      >
        {WHERE_TO_LOOK.logIn}
      </Anchor>
    );
  }
  if (view.kind !== "ask" && view.kind !== "loading") return null;
  // Disabled while the stored answer is read, so a click never asks again for an answer
  // that is already there (§2 error prevention).
  return (
    <Button
      {...SECONDARY_BUTTON}
      leftSection={<LookIcon {...MUTED_ICON} aria-hidden />}
      disabled={view.kind === "loading"}
      onClick={hint.ask}
    >
      {WHERE_TO_LOOK.button}
    </Button>
  );
}

interface WhereToLookBoxProps {
  hint: HintState;
  onGoToLine: (line: number) => void; // opens or scrolls Full content to the line
  // The centre card's box, not Full content's copy. Only the card's announces "Asking …",
  // so a screen reader hears it once with the popup open. After the button is pressed, the
  // card's box takes the focus the button had (§1 keyboard) and scrolls into view, as the
  // card may scroll inside its slot (#62) and the answer mustn't stay under the actions.
  onCard?: boolean;
}

// The AI's answer, or its state, in a hairline region labelled "AI", so it is never taken for
// recorded data (§3 honesty; §2 Gestalt: a region groups it). Shared by the card and Full
// content (§2 consistency). Nothing shows before the step is asked about.
export function WhereToLookBox({
  hint,
  onGoToLine,
  onCard = false,
}: WhereToLookBoxProps) {
  const theme = useMantineTheme();
  const motion = useMotion();
  const { view } = hint;
  const ref = useRef<HTMLElement>(null);
  // The presses seen before, so only a press of the button moves the focus and scrolls: a
  // step opened with its answer stored, or with its ask already running, keeps the card at
  // its top and the focus where it was.
  const { presses } = hint;
  const seenPresses = useRef(presses);
  useEffect(() => {
    const pressed = presses !== seenPresses.current;
    seenPresses.current = presses;
    if (!onCard || !pressed) return;
    ref.current?.focus({ preventScroll: true });
    // jsdom has no scrollIntoView.
    ref.current?.scrollIntoView?.({
      block: "nearest",
      behavior: motion.duration === 0 ? "auto" : "smooth",
    });
  }, [presses, onCard, motion.duration]);

  if (view.kind === "none") return null;
  // On the page for every step that can be asked about, before the box appears, so screen
  // readers announce "Asking …" when the button is pressed (§1 live updates; StatusLine).
  const status = onCard && (
    <VisuallyHidden>
      <StatusLine>
        {view.kind === "running" ? WHERE_TO_LOOK.running : null}
      </StatusLine>
    </VisuallyHidden>
  );
  if (
    view.kind === "loading" ||
    view.kind === "ask" ||
    view.kind === "logged-out"
  )
    return status;

  return (
    <>
      {status}
      <Box
        ref={ref}
        component="section"
        tabIndex={-1}
        aria-label={WHERE_TO_LOOK.label}
        aria-busy={view.kind === "running"}
        p="sm"
        bg={theme.other.surface}
        className="mantine-focus-auto"
        style={{
          border: HAIRLINE,
          borderRadius: "var(--mantine-radius-md)",
          scrollMarginBottom: CARD_ACTIONS_ROOM,
        }}
      >
        <Stack gap="xs">
          {/* The box's title: a heading in text ink at weight 600, so it reads as the title
              of what follows (§2 visual hierarchy). On the card, 16 px under the card's own
              18 px title, and an h2 under the page's h1. In Full content, 14 px and an h3,
              so it stays under its section's heading, an h3 at 14 px (§1 headings in order). */}
          <Group gap="xs" wrap="nowrap">
            <LookIcon {...ICON} aria-hidden />
            <Text
              component={onCard ? "h2" : "h3"}
              size={onCard ? "md" : "sm"}
              fw={WEIGHT.strong}
              m={0}
            >
              {WHERE_TO_LOOK.label}
            </Text>
          </Group>
          {/* While asking or failed, as tall as a usual answer, so the answer moves the
              content little (§4 CLS; Where to look decision 11). The answer sets its own
              height, so a short one leaves no empty band under it. */}
          <Stack
            gap="xs"
            fz="sm"
            mih={view.kind === "done" ? undefined : HINT_MIN_HEIGHT}
          >
            {view.kind === "running" && (
              <Text size="sm" c="dimmed">
                {WHERE_TO_LOOK.running}
              </Text>
            )}
            {view.kind === "done" && (
              <>
                <Text size="sm" style={WRAP}>
                  {view.hint.why} {view.hint.look}
                </Text>
                <Group>
                  <Button
                    {...SECONDARY_BUTTON}
                    leftSection={<LookIcon {...MUTED_ICON} aria-hidden />}
                    onClick={() => onGoToLine(view.hint.line)}
                  >
                    {WHERE_TO_LOOK.goToLine(view.hint.line)}
                  </Button>
                </Group>
              </>
            )}
            {view.kind === "failed" && (
              <ErrorMessage
                size="sm"
                onRetry={view.retry ? hint.retry : undefined}
              >
                {view.message}
              </ErrorMessage>
            )}
          </Stack>
        </Stack>
      </Box>
    </>
  );
}
