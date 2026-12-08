import {
  Component,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Box,
  Button,
  Center,
  Group,
  Stack,
  Text,
  Title,
  UnstyledButton,
  useMantineTheme,
} from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { IconHierarchy2, IconColumns3 } from "@tabler/icons-react";
import { Link, useSearchParams } from "react-router";
import { getAens, getAenTitle, isTask, type Aen } from "./aens";
import { getRunOutcome, type Flag, type Run } from "./api";
import { getEditDiff } from "./editDiff";
import { AenCard } from "./AenCard";
import { ErrorMessage } from "./ErrorMessage";
import { FullContent } from "./FullContent";
import {
  FlagNavigation,
  StartHere,
  StepFlags,
  type FlagNavigationState,
} from "./FlagNavigation";
import { compareFlagStarts, firstFlagStep, useRunFlags } from "./flags";
import { useLoad, useRememberedOpen, useStepParam } from "./hooks";
import { createHoverStore } from "./hoverStore";
import { PANEL_ICONS, PanelToggle } from "./PanelToggle";
import { runRoutePath, withStep, type RunRoute } from "./routes";
import { RunFlags, type FlagPanelHandle } from "./RunFlags";
import { RunOverview } from "./RunOverview";
import { StatusLine } from "./StatusLine";
import { PreviousNextButtons, StepArrow } from "./StepNav";
import { Timeline } from "./Timeline";
import {
  BAND_HEIGHT,
  GRAPH,
  MUTED_ICON,
  SECONDARY_BUTTON,
  WRAP,
} from "./theme";
import classes from "./RunView.module.css";

// React Flow loads only on the graph page, so the run screen doesn't wait for it (§4 code
// splitting).
const RunGraph = lazy(() => import("./RunGraph"));
// PROTOTYPE (spike, never merge): ?variant=A|B|C on the graph page shows cluster layouts.
const ClusterGraphPrototype = lazy(() => import("./ClusterGraphPrototype"));

// The button by the heading leads to the other page, in the same spot on both.
const OTHER_PAGE = {
  run: { route: "graph", label: "Graph", icon: IconHierarchy2 },
  graph: { route: "run", label: "Steps", icon: IconColumns3 },
} as const satisfies Record<
  RunRoute,
  { route: RunRoute; label: string; icon: unknown }
>;

// The graph's own error state (§2 states): its code arrives only when the graph page opens,
// and that download can fail, such as after a redeploy replaced the file. Without this the
// whole page would go blank. Reloading fetches the current files.
class GraphErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <ErrorMessage onRetry={() => window.location.reload()}>
        The graph could not be loaded. Try again to reload the page.
      </ErrorMessage>
    );
  }
}

// Rendered as a Suspense fallback: tells its parent while the graph is loading, so the
// parent's status line, already on the page, can say so.
function LoadingSignal({ onChange }: { onChange: (loading: boolean) => void }) {
  useEffect(() => {
    onChange(true);
    return () => onChange(false);
  }, [onChange]);
  return null;
}

interface RunViewProps {
  run: Run;
  route: RunRoute;
}

// The run screen (the AENs in a band) and the graph page share this view: one centre AEN,
// kept in the address, the timeline and Full content. Moving between the pages keeps it
// mounted, so the run isn't worked out again.
export function RunView({ run, route }: RunViewProps) {
  const theme = useMantineTheme();
  // Read on the first render, so a phone doesn't mount the timeline and then drop it
  // (§4 CLS).
  const isPhone = useMediaQuery(
    `(max-width: ${theme.breakpoints.sm})`,
    undefined,
    { getInitialValueInEffect: false },
  );
  // Memoised, so the graph's provenance, which parses every step's output, is worked out
  // once per run and not on every move of the centre (§4 INP).
  const aens = useMemo(() => getAens(run), [run]);
  const [searchParams] = useSearchParams(); // PROTOTYPE
  const prototypeVariant = searchParams.get("variant"); // PROTOTYPE
  const [centre, setCentre, jumpToStep] = useStepParam(aens.length);
  const runFlags = useRunFlags(run.id);
  const orderedFlags = useMemo(
    () =>
      runFlags.flags
        .filter((flag) => flag.step_positions.length > 0)
        .sort(compareFlagStarts),
    [runFlags.flags],
  );
  const { state: outcome } = useLoad(() => getRunOutcome(run.id), [run.id]);
  const flagPanel = useRef<FlagPanelHandle>(null);
  const [selectedFlagId, setSelectedFlagId] = useState<number | null>(null);
  const navigableFlags = useMemo(
    () =>
      orderedFlags.flatMap((flag, rank) =>
        flag.verdict === "rejected" ? [] : [{ flag, rank }],
      ),
    [orderedFlags],
  );
  const flagState: FlagNavigationState =
    runFlags.status === "loading"
      ? "loading"
      : runFlags.status !== "ready"
        ? "failed"
        : navigableFlags.length > 0
          ? "navigable"
          : runFlags.flags.length === 0
            ? "no-flags"
            : runFlags.flags.every((flag) => flag.verdict === "rejected")
              ? "all-rejected"
              : "none-navigable";
  const current = aens[centre];
  const stepFlags = isTask(current)
    ? []
    : orderedFlags.filter((flag) =>
        flag.step_positions.includes(current.position),
      );
  // On a shared first step, Previous and Next can visit each finding in order. An address
  // opened directly at that step starts at the first navigable finding there.
  const selectedFlag =
    stepFlags.find(
      (flag) => flag.id === selectedFlagId && firstFlagStep(flag) === centre,
    ) ??
    navigableFlags.find(({ flag }) => firstFlagStep(flag) === centre)?.flag;
  const selectedIndex = selectedFlag ? orderedFlags.indexOf(selectedFlag) : -1;
  const previousFlag = navigableFlags.findLast(
    ({ flag, rank }) => firstFlagStep(flag) < centre || rank < selectedIndex,
  )?.flag;
  const nextFlag = navigableFlags.find(
    ({ flag, rank }) =>
      firstFlagStep(flag) > centre ||
      (selectedIndex >= 0 && rank > selectedIndex),
  )?.flag;
  const [fullOpen, setFullOpen] = useState(false);
  // Whether the graph page is waiting for React Flow to load.
  const [graphLoading, setGraphLoading] = useState(false);
  // The AEN under the pointer on the timeline or the graph, in a store of its own, so a
  // move of the pointer doesn't re-render this page (hoverStore.ts).
  const [hover] = useState(createHoverStore);
  // The centre card's "Full content" button. After Previous or Next in the popup, the
  // button that opened it is gone, so focus returns to the current one instead.
  const fullContentRef = useRef<HTMLButtonElement>(null);
  // The graph's centre node, set by the graph while it is shown.
  const centreNodeRef = useRef<HTMLButtonElement>(null);
  const [fullFromGraph, setFullFromGraph] = useState(false);
  const card = useRememberedOpen("graphCard");
  // The Flags panel's content, shown or hidden on both of a run's pages, and kept between
  // visits, as the card beside the graph is.
  const flagsPanel = useRememberedOpen("flags");
  const cardId = useId();

  const previous: Aen | undefined = aens[centre - 1];
  const next: Aen | undefined = aens[centre + 1];
  // The task is first in the list, so a step's place in run.steps is one lower.
  // Memoised, because it parses the outputs of every earlier step.
  const diff = useMemo(
    () => (isTask(current) ? null : getEditDiff(run.steps, centre - 1)),
    [current, run.steps, centre],
  );

  const selectStep = useCallback(
    (index: number) => {
      setSelectedFlagId(null);
      setCentre(index);
    },
    [setCentre],
  );

  function startAtStep(index: number) {
    setSelectedFlagId(null);
    jumpToStep(index);
  }

  function selectFlag(flag: Flag) {
    setSelectedFlagId(flag.id);
    jumpToStep(firstFlagStep(flag));
  }

  function goToPrevious() {
    selectStep(centre - 1);
  }

  function goToNext() {
    selectStep(centre + 1);
  }

  // Full content returns the focus to what opened it: the card's button, or the centre
  // node of the graph.
  function openFull(fromGraph: boolean) {
    setFullFromGraph(fromGraph);
    setFullOpen(true);
  }

  // The centre AEN's card: in the middle of the band on the run screen, beside the graph on
  // the graph page. Only one page is rendered at a time, so one ref serves both.
  const centreCard = (
    <AenCard
      aen={current}
      faded={false}
      total={run.steps.length}
      diff={diff}
      onOpenFull={() => openFull(false)}
      fullContentRef={fullContentRef}
      evidence={
        <StepFlags
          flags={stepFlags}
          selected={selectedFlag}
          onReveal={(id) => flagPanel.current?.reveal(id)}
        />
      }
    />
  );
  // Beside the graph, so selecting a node shows its AEN without leaving the graph; under
  // it on a phone. Closed, it stays mounted, so a reason opened on it stays open.
  const graphAside = (
    <Box
      id={cardId}
      className={classes.band}
      mod="fill"
      w={{ sm: GRAPH.cardWidth }}
      style={{ flexShrink: 0, display: card.open ? undefined : "none" }}
    >
      {centreCard}
    </Box>
  );

  const otherPage = OTHER_PAGE[route];
  const OtherPageIcon = otherPage.icon;

  return (
    <Stack gap="sm" w="100%" flex={1}>
      {/* The run's screen: its title down to the timeline. On the graph page it is at least
          as tall as the screen from sm, so the graph gets all the room the screen has and
          the flags sit below it, a scroll away. */}
      <Stack
        gap="sm"
        flex={1}
        className={route === "graph" ? classes.graphScreen : undefined}
      >
        {/* The link to the other page sits at the right end on both pages, so it stays in
          one place, and carries the centre AEN. */}
        <Group wrap="nowrap" align="center" justify="space-between" gap="md">
          {/* h2 size, so a long id fits a phone's width. */}
          <Title order={1} fz="h2" ff="monospace" style={WRAP}>
            {run.instance_id}
          </Title>
          <Button
            component={Link}
            to={withStep(runRoutePath(otherPage.route, run.id), centre)}
            {...SECONDARY_BUTTON}
            leftSection={<OtherPageIcon {...MUTED_ICON} aria-hidden />}
            style={{ flexShrink: 0 }}
          >
            {otherPage.label}
          </Button>
        </Group>

        <FlagNavigation
          previous={previousFlag}
          next={nextFlag}
          state={flagState}
          onSelect={selectFlag}
        >
          <StartHere
            summary={outcome.data?.summary}
            stepCount={run.steps.length}
            onSelectStep={startAtStep}
          />
        </FlagNavigation>

        {route === "run" && (
          <>
            {/* Cards and arrows sit in a band whose height depends only on the screen, so the
              arrows stay put while stepping through (§2 Nielsen: consistency with
              standards; controls don't move). The band fills the room the screen has, and
              the centre card fills the band. A centre card taller than that (an open badge
              or reason) grows downward. */}
            <Group
              wrap="nowrap"
              align="stretch"
              gap="xs"
              w="100%"
              className={classes.row}
              style={{ "--band-height": `${BAND_HEIGHT}px` }}
            >
              <Box
                visibleFrom="sm"
                className={classes.band}
                style={{ flex: 2 }}
              >
                {previous && (
                  <UnstyledButton
                    className={classes.outerStep}
                    onClick={goToPrevious}
                    aria-label={`Go to ${getAenTitle(previous)}`}
                  >
                    <AenCard aen={previous} faded />
                  </UnstyledButton>
                )}
              </Box>

              <Center visibleFrom="sm">
                <StepArrow
                  direction="previous"
                  onClick={previous ? goToPrevious : null}
                />
              </Center>

              <Box className={classes.band} mod="fill" style={{ flex: 3 }}>
                {centreCard}
              </Box>

              <Center visibleFrom="sm">
                <StepArrow direction="next" onClick={next ? goToNext : null} />
              </Center>

              <Box
                visibleFrom="sm"
                className={classes.band}
                style={{ flex: 2 }}
              >
                {next && (
                  <UnstyledButton
                    className={classes.outerStep}
                    onClick={goToNext}
                    aria-label={`Go to ${getAenTitle(next)}`}
                  >
                    <AenCard aen={next} faded />
                  </UnstyledButton>
                )}
              </Box>
            </Group>

            {/* On a phone the buttons sit right under the card's fixed-height slot: near the
              content and in the same place on every step. */}
            <Box hiddenFrom="sm">
              <PreviousNextButtons
                onPrevious={previous ? goToPrevious : null}
                onNext={next ? goToNext : null}
              />
            </Box>
          </>
        )}

        {route === "graph" && (
          // The status line is on the page before its message, so screen readers announce
          // "Loading graph …" (§1 live updates).
          <Box className={classes.graphPanel} aria-busy={graphLoading}>
            <StatusLine>{graphLoading ? "Loading graph …" : null}</StatusLine>
            <GraphErrorBoundary>
              <Suspense
                fallback={
                  <>
                    <LoadingSignal onChange={setGraphLoading} />
                    {graphAside}
                  </>
                }
              >
                {prototypeVariant ? (
                  <ClusterGraphPrototype
                    aens={aens}
                    centre={centre}
                    onSelect={selectStep}
                  />
                ) : (
                <RunGraph
                  aens={aens}
                  centre={centre}
                  hover={hover}
                  onSelect={selectStep}
                  onOpenFull={() => openFull(true)}
                  centreNodeRef={centreNodeRef}
                  minHeight={isPhone ? GRAPH.phoneHeight : BAND_HEIGHT}
                  aside={graphAside}
                  asideToggle={
                    <PanelToggle
                      open={card.open}
                      onToggle={card.toggle}
                      controls={cardId}
                      label={{ hide: "Hide step", show: "Show step" }}
                      icon={PANEL_ICONS.right}
                      withLabel
                    />
                  }
                />
                )}
              </Suspense>
            </GraphErrorBoundary>
          </Box>
        )}

        {/* On a phone the graph page gives the timeline's room to the graph (#47) and
            keeps the flag buttons; the run screen keeps its timeline. */}
        {!(isPhone && route === "graph") && aens.length > 1 && (
          <Timeline
            aens={aens}
            centre={centre}
            hover={hover}
            onChange={selectStep}
            flags={orderedFlags}
            onSelectFlag={selectFlag}
          />
        )}
      </Stack>
      {route === "run" && aens.length > 1 && (
        <Box mt="sm">
          <RunOverview aens={aens} />
        </Box>
      )}
      <Box mt="sm">
        <RunFlags
          ref={flagPanel}
          {...runFlags}
          centre={centre}
          onSelectStep={selectStep}
          open={flagsPanel.open}
          onToggle={flagsPanel.toggle}
        />
      </Box>

      {run.steps.length === 0 && <Text>This run has no steps</Text>}

      {/* Previous and Next move the centre, so closing lands on the step being read. */}
      <FullContent
        aen={current}
        diff={diff}
        total={run.steps.length}
        opened={fullOpen}
        onClose={() => setFullOpen(false)}
        returnFocusRef={fullFromGraph ? centreNodeRef : fullContentRef}
        onPrevious={previous ? goToPrevious : null}
        onNext={next ? goToNext : null}
      />
    </Stack>
  );
}
