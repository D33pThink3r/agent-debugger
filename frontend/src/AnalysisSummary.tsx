import { Anchor, Box, Button, Group, Loader, Stack, Text } from "@mantine/core";
import { IconRefresh, IconRobot } from "@tabler/icons-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { getOffTrack, hasPhases, type AnalysisView } from "./analysisView";
import { ErrorMessage } from "./ErrorMessage";
import { useMotion } from "./hooks";
import { useReturnState } from "./loginReturn";
import { useLoginState } from "./loginStore";
import { ROUTES } from "./routes";
import { ConfirmFirst } from "./Popup";
import { StatusLine } from "./StatusLine";
import { AI_ANALYSIS } from "./text";
import type { AnalysisState } from "./useAnalysis";
import {
  ALIGN_START,
  HEADING_ICON,
  ICON,
  MUTED_ICON,
  READING_WIDTH,
  SECONDARY_BUTTON,
  WEIGHT,
  WRAP,
} from "./theme";
import classes from "./AnalysisSummary.module.css";

// Whether the analysis is being found, so the Flags panel can say it is busy.
export function isAnalysisBusy(view: AnalysisView): boolean {
  return (
    view.kind === "loading" ||
    view.kind === "running" ||
    (view.kind === "done" && view.running)
  );
}

// "Analyse again", in the Flags panel's heading row, for a logged-in visitor once an analysis
// is stored: a new analysis is a write. Disabled while one runs, so a second cannot start over
// the first (§2 error prevention).
export function AnalyseAgainButton({ state }: { state: AnalysisState }) {
  const login = useLoginState();
  const { view } = state;
  if (login !== "logged-in" || view.kind !== "done") return null;
  return (
    <ConfirmAnalyse
      again
      onConfirm={state.analyse}
      phases={state.phases}
      trigger={(ask) => (
        <Button
          {...SECONDARY_BUTTON}
          leftSection={<IconRefresh {...MUTED_ICON} aria-hidden />}
          disabled={view.running}
          onClick={ask}
        >
          {ANALYSE_AGAIN}
        </Button>
      )}
    />
  );
}

const ANALYSE_RUN = "Analyse run";
const ANALYSE_AGAIN = "Analyse again";

// Asks before an analysis starts (Demir, #62): it sends the run to the AI model, takes a
// while, and a new one replaces the stored analysis, which can't be brought back.
// A run known to have no phases gets them first (the chained search in useAnalysis.analyse), and
// the question says so (#64), so the longer wait isn't a surprise.
function ConfirmAnalyse({
  onConfirm,
  phases,
  trigger,
  again = false,
}: {
  onConfirm: () => void;
  phases: AnalysisState["phases"]; // the run's phases as last seen, null while not known
  trigger: (ask: () => void) => ReactNode;
  again?: boolean;
}) {
  const label = again ? ANALYSE_AGAIN : ANALYSE_RUN;
  const findsPhasesFirst = phases !== null && !hasPhases(phases);
  return (
    <ConfirmFirst
      trigger={trigger}
      onConfirm={onConfirm}
      title={`${label}?`}
      confirmLabel={label}
    >
      The AI model reads the run's steps, its phases and the reference fix,
      which takes a minute or more.
      {findsPhasesFirst &&
        " The run has no phases yet, so they are found first."}
      {again &&
        " The new analysis replaces the current one, which can't be brought back."}
    </ConfirmFirst>
  );
}

interface AnalysisSummaryProps {
  state: AnalysisState;
  onOffTrack: (step: number) => void; // the off-track link: moves to the first step of the phase
}

// The AI analysis of the run (#62, GLOSSARY: Analysis), at the top of the Flags panel: the AI's
// reading of the whole run, not a fact. The robot and the words "AI analysis" say so, and every
// state has its own text (§2 states). Its claims are not here: each joins the flag about the
// same steps, or is a flag of its own (findings.ts), so a finding shows once.
export function AnalysisSummary({ state, onOffTrack }: AnalysisSummaryProps) {
  const returnState = useReturnState();
  const login = useLoginState();
  // Under reduced motion useMotion's duration is 0: the spinner stops, and a still dot stands
  // in for it (§1 motion).
  const still = useMotion().duration === 0;
  const { view } = state;
  const busy = isAnalysisBusy(view);
  // The status line is always in the page, so a screen reader announces each change (§1 live
  // updates). A failure shows its own text, next to the retry button, outside it.
  const statusText = statusLineText(view);
  const offTrack =
    view.kind === "done"
      ? getOffTrack(view.analysis, state.phases?.phases ?? null)
      : null;

  return (
    <Stack gap="sm" className={classes.summary}>
      {/* The mark of the analysis: the robot and its name, as a sub-heading of the panel
          (§1 semantics: Flags h2, the analysis h3, each flag h3). */}
      <Group gap="xxs" wrap="nowrap">
        <IconRobot {...HEADING_ICON} aria-hidden style={{ flexShrink: 0 }} />
        {/* 18 px, weight 600, as each flag's heading: both are h3 under Flags (Demir, #62). */}
        <Text component="h3" fz="lg" fw={WEIGHT.strong} m={0}>
          {AI_ANALYSIS}
        </Text>
      </Group>

      <Group gap="xs" wrap="nowrap" className={classes.status}>
        {busy &&
          (still ? (
            <Box aria-hidden className={classes.dot} />
          ) : (
            <Box aria-hidden>
              <Loader size="xs" />
            </Box>
          ))}
        <StatusLine>{statusText}</StatusLine>
      </Group>

      {view.kind === "no-reference" && <Text c="dimmed">{view.text}</Text>}

      {view.kind === "logged-out" && (
        <Anchor component={Link} to={ROUTES.login} state={returnState}>
          {view.text}
        </Anchor>
      )}

      {view.kind === "ready" && (
        <>
          {view.text !== null && (
            <Text size="sm" c="dimmed">
              {view.text}
            </Text>
          )}
          <ConfirmAnalyse
            onConfirm={state.analyse}
            phases={state.phases}
            trigger={(ask) => (
              <Button
                variant="filled"
                size="compact-sm"
                fw={WEIGHT.medium}
                leftSection={<IconRobot {...ICON} aria-hidden />}
                style={ALIGN_START}
                onClick={ask}
              >
                {ANALYSE_RUN}
              </Button>
            )}
          />
        </>
      )}

      {view.kind === "failed" && (
        <ErrorMessage onRetry={state.retry} size="sm">
          {view.text}
        </ErrorMessage>
      )}

      {view.kind === "done" && (
        <>
          {/* A logged-in retry here replaces the stored analysis, so it asks first like
              "Analyse again" (§2 error prevention); logged out, it only reads. */}
          {view.failed &&
            view.status &&
            (login === "logged-in" ? (
              <ConfirmAnalyse
                again
                onConfirm={state.retry}
                phases={state.phases}
                trigger={(ask) => (
                  <ErrorMessage onRetry={ask} size="sm">
                    {view.status}
                  </ErrorMessage>
                )}
              />
            ) : (
              <ErrorMessage onRetry={state.retry} size="sm">
                {view.status}
              </ErrorMessage>
            ))}

          <Text maw={READING_WIDTH} style={WRAP}>
            {view.analysis.conclusion}
          </Text>

          {offTrack && (
            <Text size="sm">
              Went off track in{" "}
              <Anchor
                component="button"
                type="button"
                fz="sm"
                underline="always"
                onClick={() => onOffTrack(offTrack.firstStep)}
              >
                {offTrack.label}
              </Anchor>
            </Text>
          )}

          <Text component="h4" size="sm" c="dimmed" fw={WEIGHT.regular} m={0}>
            What the reference fix did differently
          </Text>
          <Text maw={READING_WIDTH} style={WRAP}>
            {view.analysis.differently}
          </Text>
        </>
      )}
    </Stack>
  );
}

// The words of the status line: the live progress while something runs, and a finished
// analysis's last status, unless that is a failure, which has its own message.
function statusLineText(view: AnalysisView): string | null {
  if (view.kind === "loading" || view.kind === "running") return view.text;
  if (view.kind === "done" && !view.failed) return view.status;
  return null;
}
