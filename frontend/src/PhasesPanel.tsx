import type { CSSProperties } from "react";
import { Anchor, Box, Button, Group, Loader, Stack, Text } from "@mantine/core";
import { Link } from "react-router";
import { ErrorMessage } from "./ErrorMessage";
import { useMotion } from "./hooks";
import { useReturnState } from "./loginReturn";
import type { PhasesView } from "./phasesView";
import { ROUTES } from "./routes";
import { SECONDARY_BUTTON } from "./theme";
import classes from "./PhasesPanel.module.css";

// What the graph's place shows while the phases are not there yet: the search, a wait, a stop,
// a log in, or an error. Every state has its own text (§2 states).
export default function PhasesPanel({
  view,
  minHeight,
  onCancel,
  onShowProgress,
  onRetry,
}: {
  view: Exclude<PhasesView, { kind: "done" }>;
  minHeight: number; // the graph's least height, in px, so the page keeps its shape
  onCancel: () => void;
  onShowProgress: () => void;
  onRetry: () => void;
}) {
  const returnState = useReturnState();
  // Under reduced motion useMotion's duration is 0: the spinner stops, and a still dot stands
  // in for it (§1 motion).
  const still = useMotion().duration === 0;

  const busy =
    view.kind === "loading" ||
    view.kind === "starting" ||
    view.kind === "waiting";
  // The status region is always in the page, so a screen reader announces each change (§1 live
  // updates). Logged-out and failed show their own text, outside it.
  const statusText =
    view.kind === "logged-out" || view.kind === "failed" ? "" : view.text;

  return (
    <div
      className={classes.frame}
      aria-busy={busy}
      style={{ "--phases-min-height": `${minHeight}px` } as CSSProperties}
    >
      <Stack gap="sm" align="center">
        <Group gap="xs" justify="center" wrap="nowrap">
          {busy &&
            (still ? (
              <Box aria-hidden className={classes.dot} />
            ) : (
              <Box aria-hidden>
                <Loader size="sm" />
              </Box>
            ))}
          <Text role="status" ta="center">
            {statusText}
          </Text>
        </Group>

        {view.kind === "waiting" && (
          <Text size="sm" c="dimmed" ta="center">
            An AI model splits the run into phases. This takes up to a few
            minutes.
          </Text>
        )}

        {(view.kind === "starting" || view.kind === "waiting") && (
          <Button {...SECONDARY_BUTTON} onClick={onCancel}>
            Cancel
          </Button>
        )}

        {view.kind === "stopped" && (
          <Button {...SECONDARY_BUTTON} onClick={onShowProgress}>
            Show progress
          </Button>
        )}

        {view.kind === "logged-out" && (
          <Anchor component={Link} to={ROUTES.login} state={returnState}>
            {view.text}
          </Anchor>
        )}

        {view.kind === "failed" && (
          <ErrorMessage onRetry={onRetry}>{view.text}</ErrorMessage>
        )}
      </Stack>
    </div>
  );
}
