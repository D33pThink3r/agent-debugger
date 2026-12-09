import { useEffect, useState } from "react";
import {
  Anchor,
  Button,
  Group,
  Stack,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { IconArrowDown } from "@tabler/icons-react";
import { Link } from "react-router";
import { AnalysisSummary } from "./AnalysisSummary";
import {
  comparePhases,
  errorDetail,
  type Phase,
  type PhaseComparison,
  type PhasePair,
  type Run,
} from "./api";
import { PHASE_KIND_LABELS } from "./clusters";
import {
  describePair,
  describePhaseSteps,
  getPairPosition,
  getPhaseTitle,
  getRunName,
  isDifference,
  RUN_SIDES,
  type RunSide,
} from "./comparison";
import {
  Columns,
  DivergeHere,
  DivergenceLabel,
  EmptySlot,
  Mark,
  MissingStep,
} from "./ComparisonParts";
import { ErrorMessage } from "./ErrorMessage";
import { useReturnState } from "./loginReturn";
import { useLoginState } from "./loginStore";
import { PHASE_ICONS } from "./phaseKinds";
import PhasesPanel from "./PhasesPanel";
import { ROUTES } from "./routes";
import { StatusLine } from "./StatusLine";
import { plural } from "./text";
import { useAnalysis, type AnalysisState } from "./useAnalysis";
import { usePhases, type PhasesState } from "./usePhases";
import { ICON, NAV_ICON, WEIGHT, WRAP } from "./theme";
import viewClasses from "./ComparisonView.module.css";
import classes from "./PhaseComparison.module.css";

// The reason shown when the phase comparison failed and the backend sent no detail.
const COMPARE_FAILED =
  "The phases could not be compared. Check the connection and try again";

// The phase comparison as loaded for one pair of phase searches (its key), so an answer for
// earlier phases is never shown with later ones.
type Loaded =
  { key: string; comparison: PhaseComparison } | { key: string; error: string };

// What the phase comparison needs to ask for: a key that changes whenever either run's phases
// do (a search finishes), or null while either run has no phases.
function getComparisonKey(states: PhasesState[]): string | null {
  if (states.some((state) => state.answer?.phases == null)) return null;
  return states.map((state) => state.answer?.finished_at ?? "").join("|");
}

// One run's phase in a row: a button with its kind (icon and word, §2 icons), its steps and
// its summary. Choosing it moves that run's side of the step rows to the phase's first step
// (#63). Across from a phase only the other run has, the dashed empty slot.
function PhaseCell({
  phase,
  index,
  side,
  onChoose,
}: {
  phase: Phase | null;
  index: number | null;
  side: RunSide;
  onChoose: (side: RunSide, firstStep: number) => void;
}) {
  if (phase === null || index === null) {
    return (
      <EmptySlot>
        <MissingStep side={side} item="phase" />
      </EmptySlot>
    );
  }
  const KindIcon = PHASE_ICONS[phase.kind];
  return (
    <UnstyledButton
      className={classes.phase}
      onClick={() => onChoose(side, phase.first_step)}
    >
      <Stack gap="xxs">
        <Group gap="xs" wrap="nowrap">
          <KindIcon {...ICON} aria-hidden />
          <Text fw={WEIGHT.strong}>
            {getPhaseTitle(index)} · {PHASE_KIND_LABELS[phase.kind]}
          </Text>
        </Group>
        <Text size="sm" c="dimmed">
          {describePhaseSteps(phase)}
        </Text>
        <Text size="sm" style={WRAP}>
          {phase.summary}
        </Text>
        {/* What the button does, in words, so the card says it can be chosen (§2 icons). */}
        <Group gap="xxs" className={classes.go}>
          <IconArrowDown {...NAV_ICON} aria-hidden />
          <Text size="sm" fw={WEIGHT.medium}>
            Go to step {phase.first_step}
          </Text>
        </Group>
      </Stack>
    </UnstyledButton>
  );
}

// A run whose phases aren't there yet: "Find phases for Run A first", with a button when
// logged in (#63) and a login link when not, or the state of its search (PhasesPanel: a wait
// with Cancel, a failure with Try again). The comparison never starts a search by itself, so
// opening two runs doesn't use up the AI's rate limit (usePhases' autoStart).
function MissingPhases({ side, state }: { side: RunSide; state: PhasesState }) {
  const login = useLoginState();
  const returnState = useReturnState();
  // Pressed, until the search's first answer arrives: "Finding phases …" in its place, so it
  // can't be pressed twice (§2 error prevention).
  const [asked, setAsked] = useState(false);
  const { view } = state;
  if (view.kind === "done") return null;

  const notStarted = view.kind === "starting" || view.kind === "logged-out";
  if (notStarted && !(asked && login === "logged-in")) {
    return (
      <Stack gap="xs" align="flex-start" className={classes.missing}>
        <Text>Find phases for {getRunName(side)} first</Text>
        {login === "logged-in" ? (
          <Button
            variant="default"
            onClick={() => {
              setAsked(true);
              state.findAgain();
            }}
          >
            Find phases for {getRunName(side)}
          </Button>
        ) : (
          <Anchor component={Link} to={ROUTES.login} state={returnState}>
            Log in to find phases
          </Anchor>
        )}
      </Stack>
    );
  }
  return (
    <PhasesPanel
      view={notStarted ? { kind: "starting", text: "Finding phases …" } : view}
      minHeight={0}
      onCancel={state.cancel}
      onShowProgress={state.showProgress}
      onRetry={state.retry}
    />
  );
}

// A run's AI analysis (#61), in its column over its phases, when it has one. Its off-track link
// moves that run's side to the phase's first step, as choosing the phase does.
function ColumnAnalysis({
  side,
  state,
  onChoose,
}: {
  side: RunSide;
  state: AnalysisState;
  onChoose: (side: RunSide, firstStep: number) => void;
}) {
  if (state.view.kind !== "done") return <span />;
  return (
    <AnalysisSummary
      state={state}
      onOffTrack={(step) => onChoose(side, step)}
    />
  );
}

// The two runs lined up by their phases (#63), above their steps: overview first, the steps
// below (§2 dashboards). The backend pairs the phases (GET /api/runs/compare/phases); the
// first row whose phases don't match is the phase-level first divergence, marked as the
// step-level one is. Each run's analysis sits in its column. While either run has no phases,
// it says so, and the step comparison below works as before.
export function PhaseComparisonSection({
  runs,
  onChoose,
}: {
  runs: Run[];
  onChoose: (side: RunSide, firstStep: number) => void;
}) {
  const phasesA = usePhases(runs[0].id, { autoStart: false });
  const phasesB = usePhases(runs[1].id, { autoStart: false });
  const phases = [phasesA, phasesB];
  const analysisA = useAnalysis(runs[0].id);
  const analysisB = useAnalysis(runs[1].id);
  const analyses = [analysisA, analysisB];

  // The analyses name phases in their off-track link: they get the phases loaded here, as the
  // graph page passes its own (RunView).
  const { syncPhases: syncA } = analysisA;
  const { syncPhases: syncB } = analysisB;
  useEffect(() => syncA(phasesA.answer), [syncA, phasesA.answer]);
  useEffect(() => syncB(phasesB.answer), [syncB, phasesB.answer]);

  const key = getComparisonKey(phases);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [a, b] = runs.map((run) => run.id);
  useEffect(() => {
    if (key === null) return;
    let current = true;
    comparePhases(a, b).then(
      (comparison) => current && setLoaded({ key, comparison }),
      (error: unknown) =>
        current &&
        setLoaded({ key, error: errorDetail(error) || COMPARE_FAILED }),
    );
    return () => {
      current = false;
    };
  }, [a, b, key, attempt]);
  const shown = loaded !== null && loaded.key === key ? loaded : null;

  return (
    <section aria-labelledby="phases-heading" className={classes.section}>
      <Title id="phases-heading" order={2} fz="h3">
        Phases
      </Title>
      <Text size="sm" c="dimmed" maw="40rem">
        An AI model split each run into phases. Phases of the same kind that
        work on the same files share a row.
      </Text>

      {key === null ? (
        <Stack gap="sm">
          {RUN_SIDES.filter((side) => phases[side].answer?.phases == null).map(
            (side) => (
              <MissingPhases key={side} side={side} state={phases[side]} />
            ),
          )}
        </Stack>
      ) : shown === null ? (
        <StatusLine>Comparing phases …</StatusLine>
      ) : "error" in shown ? (
        <ErrorMessage onRetry={() => setAttempt((n) => n + 1)}>
          {shown.error}
        </ErrorMessage>
      ) : (
        <PhaseRows
          comparison={shown.comparison}
          analyses={analyses}
          onChoose={onChoose}
        />
      )}
    </section>
  );
}

// The phase-level first divergence, each run's analysis, then one row per pair of phases.
function PhaseRows({
  comparison,
  analyses,
  onChoose,
}: {
  comparison: PhaseComparison;
  analyses: AnalysisState[];
  onChoose: (side: RunSide, firstStep: number) => void;
}) {
  const { pairs, first_divergence } = comparison;
  const runPhases = [comparison.phases_a ?? [], comparison.phases_b ?? []];
  if (pairs === null) return null;
  const divergence = first_divergence === null ? null : pairs[first_divergence];
  const differing = pairs.filter(isDifference).length;
  const hasAnalysis = analyses.some((state) => state.view.kind === "done");

  function getPhase(pair: PhasePair, side: RunSide): Phase | null {
    const index = getPairPosition(pair, side);
    return index === null ? null : (runPhases[side][index] ?? null);
  }

  return (
    <Stack gap="sm">
      <Text component="div" size="lg">
        {divergence === null ? (
          <Text inherit fw={WEIGHT.strong}>
            No phase divergence: the runs' phases match
          </Text>
        ) : (
          <DivergenceLabel>
            {`First phase divergence: ${describePair(divergence, getPhaseTitle)}`}
          </DivergenceLabel>
        )}
      </Text>
      <StatusLine size="sm">
        {differing} of {plural(pairs.length, "phase row")} differ
      </StatusLine>

      {hasAnalysis && (
        <Columns
          a={
            <ColumnAnalysis side={0} state={analyses[0]} onChoose={onChoose} />
          }
          b={
            <ColumnAnalysis side={1} state={analyses[1]} onChoose={onChoose} />
          }
        />
      )}

      {/* Few rows (a phase spans several steps), so all of them are rendered. */}
      <ol
        aria-label="Phases of both runs, side by side"
        className={classes.list}
      >
        {pairs.map((pair, index) => {
          const isDivergence = index === first_divergence;
          return (
            <li key={index}>
              <div
                className={isDivergence ? viewClasses.divergence : undefined}
              >
                {isDivergence && (
                  <DivergeHere className={viewClasses.divergenceLabel} />
                )}
                <Columns
                  a={
                    <PhaseCell
                      phase={getPhase(pair, 0)}
                      index={pair.a}
                      side={0}
                      onChoose={onChoose}
                    />
                  }
                  mark={<Mark match={pair.match} />}
                  b={
                    <PhaseCell
                      phase={getPhase(pair, 1)}
                      index={pair.b}
                      side={1}
                      onChoose={onChoose}
                    />
                  }
                />
              </div>
            </li>
          );
        })}
      </ol>
    </Stack>
  );
}
