import { useEffect, useId, useState } from "react";
import {
  Anchor,
  Button,
  Stack,
  Text,
  Title,
  UnstyledButton,
  VisuallyHidden,
} from "@mantine/core";
import { IconColumns3 } from "@tabler/icons-react";
import { Link, useNavigate } from "react-router";
import { AnalysisSummary } from "./AnalysisSummary";
import {
  comparePhases,
  errorDetail,
  type Comparison,
  type Phase,
  type PhaseComparison,
  type PhasePair,
  type Run,
} from "./api";
import { PHASE_KIND_LABELS } from "./clusters";
import {
  describeMissingStep,
  describePair,
  describePhaseSteps,
  findStepRow,
  getPairPosition,
  getPhaseTitle,
  getRunName,
  isDifference,
  type ChooseStep,
  type RunSide,
} from "./comparison";
import {
  Columns,
  DivergeHere,
  DivergenceLabel,
  EmptySlot,
  Mark,
  MissingItem,
  TaskHeading,
} from "./ComparisonParts";
import { ErrorMessage } from "./ErrorMessage";
import { useReturnState } from "./loginReturn";
import { PHASE_ICONS } from "./phaseKinds";
import PhasesPanel from "./PhasesPanel";
import { ConfirmPopup } from "./Popup";
import { compareStepPath, compareViewPath, ROUTES } from "./routes";
import { StatusLine } from "./StatusLine";
import { FIND_PHASES_COST, FIND_PHASES_QUESTION } from "./text";
import { useAnalysis, type AnalysisState } from "./useAnalysis";
import { usePhases, type PhasesState } from "./usePhases";
import { ICON, TABULAR, WEIGHT, WRAP } from "./theme";
import viewClasses from "./ComparisonView.module.css";
import classes from "./PhaseComparison.module.css";

// The reason shown when the phase comparison failed and the backend sent no detail.
const COMPARE_FAILED =
  "The phases could not be compared. Check the connection and try again";

// The reason shown when the backend found a run without phases although the page had them.
const PHASES_CHANGED = "The phases changed while they were compared. Try again";

// The phase comparison as loaded for one pair of phase searches (its key), so an answer for
// earlier phases is never shown with later ones.
type Loaded =
  { key: string; comparison: PhaseComparison } | { key: string; error: string };

// What the phase comparison needs to ask for: a key that changes only when either run's
// phases do, or null while either run has no phases. Made from the phases themselves, so a
// search that starts or fails without new phases keeps the rows, and the focus on them.
function getComparisonKey(states: PhasesState[]): string | null {
  if (states.some((state) => state.answer?.phases == null)) return null;
  return JSON.stringify(states.map((state) => state.answer?.phases));
}

// One run's phase in a row: a button with its kind (icon and word, §2 icons), its steps and
// its summary. Choosing it moves the step rows to the phase's first step in that run (#63).
// Across from a phase only the other run has, the dashed empty slot.
function PhaseCell({
  phase,
  index,
  side,
  onChoose,
}: {
  phase: Phase | null;
  index: number | null;
  side: RunSide;
  onChoose: ChooseStep;
}) {
  if (phase === null || index === null) {
    return (
      <EmptySlot>
        <MissingItem side={side} item="phase" />
      </EmptySlot>
    );
  }
  const KindIcon = PHASE_ICONS[phase.kind];
  // Only spans inside the button, which may hold no blocks (§1 semantics). The run's name
  // comes first for screen readers, since the column that says it isn't heard.
  return (
    <UnstyledButton
      className={classes.phase}
      onClick={() => onChoose(side, phase.first_step)}
    >
      <span className={classes.phaseBody}>
        <span className={classes.phaseTitle}>
          <KindIcon {...ICON} aria-hidden />
          <Text component="span" fw={WEIGHT.strong}>
            <VisuallyHidden component="span">
              {getRunName(side)},{" "}
            </VisuallyHidden>
            {getPhaseTitle(index)} · {PHASE_KIND_LABELS[phase.kind]}
          </Text>
        </span>
        <Text
          component="span"
          size="sm"
          c="dimmed"
          ff="monospace"
          display="block"
          style={TABULAR}
        >
          {describePhaseSteps(phase)}
        </Text>
        <Text component="span" size="sm" display="block" style={WRAP}>
          {phase.summary}
        </Text>
        {/* What the button does, in words, so the card says it can be chosen (§2 icons), with
            the Steps button's icon, since it opens that view (§2 consistency). In the muted
            ink, so the coral stays the divergence's (comparison decision 7). */}
        <span className={`${classes.phaseTitle} ${classes.go}`}>
          <IconColumns3 {...ICON} aria-hidden />
          <Text component="span" size="sm" fw={WEIGHT.medium}>
            Go to step {phase.first_step}
          </Text>
        </span>
      </span>
    </UnstyledButton>
  );
}

// A run whose phases aren't there yet, over its own column: "Find phases for Run A first",
// with a button that asks first, as every phase search does since #64 (cluster graph decision
// 6), or a login link when logged out; else the state of its search (PhasesPanel: a wait with
// Cancel, a failure with Try again). The comparison never starts a search by itself. The
// question's safe choice is "Show steps", as on the graph page, which opens the steps view;
// they work without the AI. Esc, the × or a click outside only close it: the visitor opened it
// here with a button, so closing it leaves them where they were.
function MissingPhases({
  side,
  state,
  onShowSteps,
}: {
  side: RunSide;
  state: PhasesState;
  onShowSteps: () => void;
}) {
  const returnState = useReturnState();
  const [asking, setAsking] = useState(false);
  const { view } = state;
  const name = getRunName(side);
  if (view.kind === "unstarted" || view.kind === "logged-out") {
    return (
      <Stack gap="xs" align="flex-start" className={classes.missing}>
        <Text>Find phases for {name} first</Text>
        {view.kind === "unstarted" ? (
          <>
            <Button variant="default" onClick={() => setAsking(true)}>
              Find phases for {name}
            </Button>
            <ConfirmPopup
              {...FIND_PHASES_QUESTION}
              opened={asking}
              onClose={() => setAsking(false)}
              onCancel={onShowSteps}
              onConfirm={() => {
                setAsking(false);
                state.start();
              }}
            >
              {`${name} has no phases yet. ${FIND_PHASES_COST}`}
            </ConfirmPopup>
          </>
        ) : (
          <Anchor component={Link} to={ROUTES.login} state={returnState}>
            {view.text}
          </Anchor>
        )}
      </Stack>
    );
  }
  if (view.kind === "done") return <span />;
  return (
    <PhasesPanel
      view={view}
      minHeight={0}
      onCancel={state.cancel}
      onShowProgress={state.showProgress}
      onRetry={state.retry}
      onStart={state.start}
    />
  );
}

// A run's AI analysis (#61), in its column, when it has one. Its off-track link opens the steps
// view at the phase's first step, as choosing the phase does.
function ColumnAnalysis({
  side,
  state,
  onChoose,
}: {
  side: RunSide;
  state: AnalysisState;
  onChoose: ChooseStep;
}) {
  if (state.view.kind !== "done") return <span />;
  return (
    <AnalysisSummary
      state={state}
      onOffTrack={(step) => onChoose(side, step)}
    />
  );
}

// The phases view's content (#63): the two runs lined up by their phases, the overview of
// their steps, which are in the other view. The backend pairs the phases (GET
// /api/runs/compare/phases); the first row whose phases don't match is the phase-level first
// divergence, marked as the step-level one is. Each run's analysis sits in its column whenever
// it has one, also while the phases are missing or loading. While either run has no phases, it
// says so over its column; the steps view works without them.
export function PhaseComparisonSection({
  runs,
  onChoose,
  onShowSteps,
}: {
  runs: Run[];
  onChoose: ChooseStep;
  onShowSteps: () => void; // the "Find phases?" question's safe choice: the steps view
}) {
  const headingId = useId();
  // A run compared with itself has one state for both sides, so a search found for Run A is
  // Run B's too, and its button can't start a second, paid search for the same phases.
  const sameRun = runs[0].id === runs[1].id;
  const phasesA = usePhases(runs[0].id);
  const ownPhasesB = usePhases(runs[1].id);
  const phasesB = sameRun ? phasesA : ownPhasesB;
  const phases = [phasesA, phasesB];
  const analysisA = useAnalysis(runs[0].id);
  const ownAnalysisB = useAnalysis(runs[1].id);
  const analysisB = sameRun ? analysisA : ownAnalysisB;
  const analyses = [analysisA, analysisB];
  const hasAnalysis = analyses.some((state) => state.view.kind === "done");

  // The analyses name phases in their off-track link: they get the phases loaded here, as the
  // graph page passes its own (RunView).
  const { syncPhases: syncA } = analysisA;
  const { syncPhases: syncB } = ownAnalysisB;
  useEffect(() => syncA(phasesA.answer), [syncA, phasesA.answer]);
  useEffect(() => syncB(phasesB.answer), [syncB, phasesB.answer]);

  // A choice whose step the run doesn't have (phases older than the steps): said in words,
  // so the click is never silent (§2 visibility of system status).
  const [missed, setMissed] = useState<string | null>(null);
  const choose: ChooseStep = (side, step) => {
    const found = onChoose(side, step);
    setMissed(found ? null : describeMissingStep(side, step));
    return found;
  };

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
    <section aria-labelledby={headingId} className={classes.section}>
      <Stack gap="xxs">
        <Title id={headingId} order={2} fz="h3">
          Phases
        </Title>
        <Text size="sm" c="dimmed" maw="40rem">
          An AI model split each run into phases. Phases of the same kind that
          work on the same files share a row.
        </Text>
      </Stack>

      {hasAnalysis && (
        <Columns
          a={<ColumnAnalysis side={0} state={analysisA} onChoose={choose} />}
          b={<ColumnAnalysis side={1} state={analysisB} onChoose={choose} />}
        />
      )}

      {key === null ? (
        <Columns
          a={
            <MissingPhases side={0} state={phasesA} onShowSteps={onShowSteps} />
          }
          b={
            sameRun ? (
              <span />
            ) : (
              <MissingPhases
                side={1}
                state={phasesB}
                onShowSteps={onShowSteps}
              />
            )
          }
        />
      ) : shown === null ? (
        <StatusLine>Comparing phases …</StatusLine>
      ) : "error" in shown || shown.comparison.pairs === null ? (
        // Try again goes back to "Comparing phases …", so a retry that fails the same way
        // still shows it was tried (§2 feedback). No pairs means the backend found a run
        // without phases although this page had them: they changed in between.
        <ErrorMessage
          onRetry={() => {
            setLoaded(null);
            setAttempt((n) => n + 1);
          }}
        >
          {"error" in shown ? shown.error : PHASES_CHANGED}
        </ErrorMessage>
      ) : (
        <PhaseRows comparison={shown.comparison} onChoose={choose} />
      )}

      {/* Always in the page, so its words are announced when they come (§1 live updates). */}
      <StatusLine size="sm">{missed ?? ""}</StatusLine>
    </section>
  );
}

// The phase-level first divergence, then one row per pair of phases.
function PhaseRows({
  comparison,
  onChoose,
}: {
  comparison: PhaseComparison;
  onChoose: ChooseStep;
}) {
  const { pairs, first_divergence } = comparison;
  const runPhases = [comparison.phases_a ?? [], comparison.phases_b ?? []];
  if (pairs === null) return null;
  const divergence = first_divergence === null ? null : pairs[first_divergence];
  const differing = pairs.filter(isDifference).length;

  function getPhase(pair: PhasePair, side: RunSide): Phase | null {
    const index = getPairPosition(pair, side);
    return index === null ? null : (runPhases[side][index] ?? null);
  }

  return (
    <Stack gap="sm">
      <Stack gap="xxs">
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
        {/* The step panel's words ("Rows that differ"), so the two counts read alike. */}
        <Text size="sm" c="dimmed" style={TABULAR}>
          Phase rows that differ: {differing} of {pairs.length}
        </Text>
      </Stack>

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

// The comparison's phases view (/compare/A/B/phases): the task, then the two runs lined up by
// their phases. Choosing a phase, or an analysis's off-track link, opens the steps view at that
// run's step (?run=B&step=12), with the focus on its row, as the graph page opens the run
// screen at its step. A step without a row in the steps view stays here and says so.
export function PhasesView({
  runs,
  comparison,
}: {
  runs: Run[];
  comparison: Comparison; // the steps view's rows, to check a step has one before opening it
}) {
  const navigate = useNavigate();
  // The steps view's own check (findStepRow), so a step this view opens is always one that
  // view finds.
  const choose: ChooseStep = (side, step) => {
    const hasStep = findStepRow(comparison.pairs, side, step - 1) !== -1;
    if (hasStep) {
      void navigate(compareStepPath(runs[0].id, runs[1].id, side, step));
    }
    return hasStep;
  };
  return (
    <Stack gap="lg">
      <TaskHeading run={runs[0]} />
      <PhaseComparisonSection
        runs={runs}
        onChoose={choose}
        onShowSteps={() =>
          void navigate(compareViewPath("steps", runs[0].id, runs[1].id))
        }
      />
    </Stack>
  );
}
