import { Stack, Text, Title } from "@mantine/core";
import { useParams } from "react-router";
import { compareRuns, type Comparison, type Run } from "./api";
import { COMPARED_COUNT, getRunName, sameTask } from "./comparison";
import { ComparisonView, EmptyComparison } from "./ComparisonView";
import { ErrorMessage } from "./ErrorMessage";
import { LoadedRuns, loadRuns } from "./LoadedRuns";
import { BackToLibraryButton, NotFound } from "./NotFound";
import { getChosenRuns } from "./routes";
import { hasMissingRun, useRunList } from "./runList";
import { RunPickers } from "./RunPickers";
import { StatusLine } from "./StatusLine";
import {
  COMPARISON,
  DIFFERENT_TASKS,
  LOADING_RUNS,
  RUN_LIBRARY,
  RUNS_NOT_LOADED,
} from "./text";
import { READING_WIDTH } from "./theme";

interface LoadedComparison {
  runs: Run[];
  comparison: Comparison | null; // null for runs of different tasks
}

// Both runs, then their comparison. The backend compares only runs of one task, so for runs
// of different tasks it isn't asked.
async function loadComparison(ids: number[]): Promise<LoadedComparison> {
  const runs = await loadRuns(ids);
  const [a, b] = runs;
  if (!sameTask(a, b)) return { runs, comparison: null };
  return { runs, comparison: await compareRuns(a.id, b.id) };
}

// An address with two runs of different tasks, such as one typed or edited by hand: what is
// wrong, and the way back (§2 error messages).
function DifferentTasks({ runs }: { runs: Run[] }) {
  return (
    <Stack gap="md" align="flex-start">
      <Text maw={READING_WIDTH}>
        {DIFFERENT_TASKS}: {getRunName(0)} is a run of{" "}
        <Text span ff="monospace">
          {runs[0].instance_id}
        </Text>
        , {getRunName(1)} of{" "}
        <Text span ff="monospace">
          {runs[1].instance_id}
        </Text>
        . Choose two runs of one task in the {RUN_LIBRARY}.
      </Text>
      <BackToLibraryButton />
    </Stack>
  );
}

// Two runs side by side (#20), at /compare/<A>/<B>, so it can be reloaded, bookmarked and
// shared. The navbar's link opens it with no runs: the two dropdowns choose them, and stay
// above the comparison, so either run can be changed there. Until both are chosen, empty
// slots stand where the runs' steps will be. An address with a broken id, or a run that
// doesn't exist, is "Page not found", as on a run page.
export default function ComparePage() {
  const chosen = getChosenRuns(useParams());
  const runList = useRunList();
  const { state, runs, reload } = runList;
  if (chosen === null || hasMissingRun(runList, chosen)) return <NotFound />;
  return (
    <Stack gap="lg">
      <Stack gap="sm">
        <Title order={1} fz="h2">
          {COMPARISON}
        </Title>
        {state.status === "error" ? (
          <ErrorMessage onRetry={reload}>{RUNS_NOT_LOADED}</ErrorMessage>
        ) : (
          <RunPickers runs={runs} chosen={chosen} />
        )}
      </Stack>
      {chosen.length < COMPARED_COUNT && <EmptyComparison />}
      {/* Only once the run list says both runs exist, so a missing run is the whole page's
          "Page not found", never one under the title and the dropdowns. */}
      {chosen.length === COMPARED_COUNT && state.status === "loading" && (
        <StatusLine>{LOADING_RUNS}</StatusLine>
      )}
      {chosen.length === COMPARED_COUNT && state.status === "ready" && (
        <LoadedRuns ids={chosen} load={loadComparison}>
          {({ runs, comparison }) =>
            comparison === null ? (
              <DifferentTasks runs={runs} />
            ) : (
              // Keyed by the runs shown, so the view (its filter, its scroll) starts again
              // only once the next runs are here, not while the last ones stay faded.
              <ComparisonView
                key={runs.map((run) => run.id).join()}
                runs={runs}
                comparison={comparison}
              />
            )
          }
        </LoadedRuns>
      )}
    </Stack>
  );
}
