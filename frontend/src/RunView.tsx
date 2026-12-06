import {
  Component,
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Box,
  Center,
  Group,
  Stack,
  Tabs,
  Text,
  UnstyledButton,
  useMantineTheme,
} from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { getAens, getAenTitle, isTask, type Aen } from "./aens";
import type { Run } from "./api";
import { getEditDiff } from "./editDiff";
import { AenCard } from "./AenCard";
import { ErrorMessage } from "./ErrorMessage";
import { FullContent } from "./FullContent";
import { RunFlags } from "./RunFlags";
import { RunOverview } from "./RunOverview";
import { StatusLine } from "./StatusLine";
import { PreviousNextButtons, StepArrow } from "./StepNav";
import { Timeline } from "./Timeline";
import { BAND_HEIGHT, GRAPH } from "./theme";
import classes from "./RunView.module.css";

// React Flow loads only when the Graph tab opens, so the Steps tab doesn't wait for it
// (§4 code splitting).
const RunGraph = lazy(() => import("./RunGraph"));

type RunTab = "steps" | "graph";

// The graph's own error state (§2 states): its code arrives only when the tab opens, and
// that download can fail, such as after a redeploy replaced the file. Without this the
// whole run screen would go blank. Reloading fetches the current files.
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
}

export function RunView({ run }: RunViewProps) {
  const theme = useMantineTheme();
  const isPhone = useMediaQuery(`(max-width: ${theme.breakpoints.sm})`);
  const [centre, setCentre] = useState(0);
  const [tab, setTab] = useState<RunTab>("steps");
  const [fullOpen, setFullOpen] = useState(false);
  // Whether the Graph tab is waiting for React Flow to load.
  const [graphLoading, setGraphLoading] = useState(false);
  // The AEN under the pointer on the timeline, named in the run overview before a click.
  const [hovered, setHovered] = useState<number | null>(null);
  // The centre card's "Full content" button. After Previous or Next in the popup, the
  // button that opened it is gone, so focus returns to the current one instead.
  const fullContentRef = useRef<HTMLButtonElement>(null);
  // The graph's centre node, set by the graph while its tab is open.
  const centreNodeRef = useRef<HTMLButtonElement>(null);
  const [fullFromGraph, setFullFromGraph] = useState(false);

  // Memoised, so the graph's provenance, which parses every step's output, is worked out
  // once per run and not on every move of the centre (§4 INP).
  const aens = useMemo(() => getAens(run), [run]);
  const previous: Aen | undefined = aens[centre - 1];
  const current: Aen = aens[centre];
  const next: Aen | undefined = aens[centre + 1];
  // The task is first in the list, so a step's place in run.steps is one lower.
  // Memoised, because it parses the outputs of every earlier step.
  const diff = useMemo(
    () => (isTask(current) ? null : getEditDiff(run.steps, centre - 1)),
    [current, run.steps, centre],
  );

  function goToPrevious() {
    setCentre(centre - 1);
  }

  function goToNext() {
    setCentre(centre + 1);
  }

  // Full content returns the focus to what opened it: the card's button, or the centre
  // node of the graph (decision 8 of #15).
  function openFull(fromGraph: boolean) {
    setFullFromGraph(fromGraph);
    setFullOpen(true);
  }

  // The centre AEN's card: in the middle of the band on the Steps tab, beside the graph on
  // the Graph tab. Only one tab is rendered at a time, so one ref serves both.
  const centreCard = (
    <AenCard
      aen={current}
      faded={false}
      diff={diff}
      onOpenFull={() => openFull(false)}
      fullContentRef={fullContentRef}
    />
  );
  // Beside the graph, so selecting a node shows its AEN without leaving the graph; under
  // it on a phone.
  const graphAside = (
    <Box
      className={classes.band}
      mod="fill"
      w={{ sm: GRAPH.cardWidth }}
      style={{ flexShrink: 0 }}
    >
      {centreCard}
    </Box>
  );

  return (
    <Stack gap="sm" w="100%" flex={1}>
      {/* Two views of the same run, one centre AEN: moving it in either moves it in both,
          and the timeline and overview below serve both (#15). keepMounted={false}: React
          Flow measures its frame, and a hidden panel measures 0 × 0. */}
      <Tabs
        value={tab}
        onChange={(value) => setTab(value === "graph" ? "graph" : "steps")}
        keepMounted={false}
        classNames={{ root: classes.tabs, panel: classes.panel }}
      >
        <Tabs.List>
          <Tabs.Tab value="steps">Steps</Tabs.Tab>
          <Tabs.Tab value="graph">Graph</Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value="steps">
          {/* Cards and arrows sit in a band whose height depends only on the screen, so the
          arrows stay put while stepping through (§2 Nielsen: consistency with standards;
          controls don't move). The band fills the room the screen has, and the centre
          card fills the band. A centre card taller than that (an open badge or reason)
          grows downward. */}
          <Group
            wrap="nowrap"
            align="stretch"
            gap="xs"
            w="100%"
            className={classes.row}
            style={{ "--band-height": `${BAND_HEIGHT}px` }}
          >
            <Box visibleFrom="sm" className={classes.band} style={{ flex: 2 }}>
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

            <Box visibleFrom="sm" className={classes.band} style={{ flex: 2 }}>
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
        </Tabs.Panel>

        <Tabs.Panel value="graph">
          {/* The status line is in the panel before its message, so screen readers
              announce "Loading graph …" (§1 live updates). */}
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
                <RunGraph
                  aens={aens}
                  centre={centre}
                  hovered={hovered}
                  onSelect={setCentre}
                  onHover={setHovered}
                  onOpenFull={() => openFull(true)}
                  centreNodeRef={centreNodeRef}
                  minHeight={isPhone ? GRAPH.phoneHeight : BAND_HEIGHT}
                  aside={graphAside}
                />
              </Suspense>
            </GraphErrorBoundary>
          </Box>
        </Tabs.Panel>
      </Tabs>

      {/* Under the AENs, and on a phone under Previous and Next, so neither moves (#13).
          With only the task there is nothing to move between. */}
      {aens.length > 1 && (
        <>
          <Timeline
            aens={aens}
            centre={centre}
            hovered={hovered}
            onChange={setCentre}
            onHover={setHovered}
          />
          {/* sm on top of the Stack's sm: the overview is a group of its own (§2 Gestalt). */}
          <Box mt="sm">
            <RunOverview aens={aens} centre={centre} hovered={hovered} />
          </Box>
          {/* Under the overview: what the detectors found, for the user to confirm or
              reject (#22). A step's button makes it the centre AEN. */}
          {/* A group of its own, like the overview above it (§2 Gestalt). */}
          <Box mt="sm">
            <RunFlags runId={run.id} centre={centre} onSelectStep={setCentre} />
          </Box>
        </>
      )}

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
