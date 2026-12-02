import { useId, useState } from "react";
import {
  Anchor,
  Group,
  SegmentedControl,
  Stack,
  Table,
  Text,
  Title,
  VisuallyHidden,
} from "@mantine/core";
import { listRuns, type RunSummary } from "./api";
import { ErrorMessage } from "./ErrorMessage";
import { useLoad, useMotion } from "./hooks";
import {
  getRunResult,
  RUN_RESULT_STYLES,
  RunRegion,
  RunResultLabel,
  TaskCell,
  type RunResult,
} from "./RunTableParts";
import { StatusLine } from "./StatusLine";
import { BACKEND_DOWN_HINT, plural } from "./text";
import { NOWRAP, PAGE_WIDTH, TABULAR } from "./theme";

type Filter = "all" | RunResult;

// The reader's own locale and time zone, for example "1 Dec 2026, 14:03".
const DATE_FORMAT = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

function matchesFilter(run: RunSummary, filter: Filter): boolean {
  return filter === "all" || getRunResult(run.solved) === filter;
}

// The line above the table: "4 runs", "1 solved run", "No failed runs" or "No runs yet".
function describeRuns(shown: number, total: number, filter: Filter): string {
  if (total === 0) return "No runs yet";
  const noun = filter === "all" ? "run" : `${filter} run`;
  if (shown === 0) return `No ${noun}s`;
  return plural(shown, noun);
}

// "All", then one filter per result, with the same words as the Result column.
const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  ...(Object.keys(RUN_RESULT_STYLES) as RunResult[]).map((value) => ({
    value,
    label: RUN_RESULT_STYLES[value].label,
  })),
];

function ImportDate({ run }: { run: RunSummary }) {
  return (
    <time dateTime={run.imported_at}>
      {DATE_FORMAT.format(new Date(run.imported_at))}
    </time>
  );
}

// Result, Steps and Imported stay on one line, so only the task title gets cut. Step counts
// and dates also get digits of equal width, so they line up.
const NUMBER_STYLE = { ...NOWRAP, ...TABULAR } as const;

function RunTable({
  runs,
  labelledBy,
}: {
  runs: RunSummary[];
  labelledBy: string;
}) {
  return (
    <RunRegion>
      {/* Spacing, lines and the header's colours come from the theme (theme.ts). */}
      <Table aria-labelledby={labelledBy}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Task</Table.Th>
            <Table.Th style={NOWRAP}>Result</Table.Th>
            <Table.Th ta="right" style={NOWRAP}>
              Steps
            </Table.Th>
            {/* Below the sm breakpoint the date moves under the task, so no column is cut off. */}
            <Table.Th visibleFrom="sm" style={NOWRAP}>
              Imported
            </Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {runs.map((run) => (
            <Table.Tr key={run.id}>
              <TaskCell instanceId={run.instance_id} title={run.task_title}>
                {/* The Imported header is hidden here, so screen readers get the word. */}
                <Text size="xs" c="dimmed" hiddenFrom="sm" style={NUMBER_STYLE}>
                  <VisuallyHidden component="span">Imported </VisuallyHidden>
                  <ImportDate run={run} />
                </Text>
              </TaskCell>
              <Table.Td style={NOWRAP}>
                <RunResultLabel solved={run.solved} />
              </Table.Td>
              <Table.Td ta="right" style={NUMBER_STYLE}>
                {run.step_count}
              </Table.Td>
              <Table.Td visibleFrom="sm" c="dimmed" style={NUMBER_STYLE}>
                <ImportDate run={run} />
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </RunRegion>
  );
}

interface RunLibraryProps {
  // Goes up after each import in the import popup, so the list loads again.
  importCount: number;
}

export default function RunLibrary({ importCount }: RunLibraryProps) {
  const motion = useMotion();
  // After an import, the table stays until the new list replaces it, so nothing jumps.
  const { state, reload } = useLoad(listRuns, [importCount]);
  const [filter, setFilter] = useState<Filter>("all");
  const titleId = useId();

  const runs = state.status === "ready" ? state.data : [];
  const shown = runs.filter((run) => matchesFilter(run, filter));
  // Shown (disabled) while loading too, so the control itself holds the row's height and
  // nothing jumps when the runs arrive (§4 CLS).
  const showFilter = state.status === "loading" || runs.length > 0;

  return (
    // More space between the title and the run list than inside the list (§2 grouping).
    // The cap keeps the date close to its task on wide screens.
    <Stack gap="lg" maw={PAGE_WIDTH} aria-busy={state.status === "loading"}>
      <Title order={1} id={titleId}>
        Runs
      </Title>

      <Stack gap="sm">
        <Group gap="md">
          {showFilter && (
            <SegmentedControl
              aria-label="Show runs"
              data={FILTERS}
              value={filter}
              onChange={(value) => setFilter(value as Filter)}
              disabled={state.status === "loading"}
              transitionDuration={motion.duration}
              transitionTimingFunction={motion.timingFunction}
            />
          )}

          <StatusLine>
            {state.status === "loading" && "Loading runs …"}
            {state.status === "ready" &&
              describeRuns(shown.length, runs.length, filter)}
          </StatusLine>
        </Group>

        {state.status === "ready" && runs.length === 0 && (
          <RunRegion padded>
            {/* "Import" is the start of the button's words at every width: on a phone it
                says only "Import" (App.tsx). */}
            <Text>
              Import runs with the Import button at the top right, and they show
              up here.
            </Text>
          </RunRegion>
        )}

        {/* The filter matches nothing: offer the way back instead of repeating the status line. */}
        {runs.length > 0 && shown.length === 0 && (
          <RunRegion padded>
            {/* A text link, so it lines up with the region's padding. */}
            <Anchor
              component="button"
              type="button"
              underline="always"
              onClick={() => setFilter("all")}
            >
              Show all runs
            </Anchor>
          </RunRegion>
        )}

        {state.status === "error" && (
          <ErrorMessage onRetry={reload}>
            The runs could not be loaded. {BACKEND_DOWN_HINT}
          </ErrorMessage>
        )}

        {shown.length > 0 && <RunTable runs={shown} labelledBy={titleId} />}
      </Stack>
    </Stack>
  );
}
