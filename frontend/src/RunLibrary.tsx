import { useId, useState } from "react";
import {
  Anchor,
  Button,
  Group,
  SegmentedControl,
  Stack,
  Table,
  Text,
  Title,
  VisuallyHidden,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { listRuns, type RunSource, type RunSummary } from "./api";
import { ErrorMessage } from "./ErrorMessage";
import { useLoad, useMotion } from "./hooks";
import { ImportPopup } from "./ImportPopup";
import {
  getRunResult,
  RUN_RESULT_STYLES,
  RunRegion,
  RunResultLabel,
  RunRow,
  TaskCell,
  type RunResult,
} from "./RunTableParts";
import { StatusLine } from "./StatusLine";
import {
  DATE_TIME_FORMAT,
  IMPORT_RUNS,
  formatScore,
  LOADING_RUNS,
  plural,
  RUN_SOURCES,
  RUNS,
  RUNS_NOT_LOADED,
} from "./text";
import { NOWRAP, TABULAR } from "./theme";

const ALL = "all";
type ResultFilter = typeof ALL | RunResult;
type SourceFilter = typeof ALL | RunSource;

// What the two filters above the table let through: a result, a source, or every run.
interface RunFilter {
  result: ResultFilter;
  source: SourceFilter;
}

const NO_FILTER: RunFilter = { result: ALL, source: ALL };

function matchesFilter(
  run: RunSummary,
  { result, source }: RunFilter,
): boolean {
  return (
    (result === ALL || getRunResult(run.solved) === result) &&
    (source === ALL || run.source === source)
  );
}

// The line above the table: "4 runs", "1 solved run", "2 failed SWE-chat runs",
// "No uploaded runs" or "No runs yet".
function describeRuns(
  shown: number,
  total: number,
  { result, source }: RunFilter,
): string {
  if (total === 0) return "No runs yet";
  const noun = [
    result === ALL ? null : result,
    source === ALL ? null : RUN_SOURCES[source].inSentence,
    "run",
  ]
    .filter((word) => word !== null)
    .join(" ");
  if (shown === 0) return `No ${noun}s`;
  return plural(shown, noun);
}

// "All results", then one filter per result, with the same words as the Result column. It
// says "results", as the other filter says "sources", so the two read as a pair.
const RESULT_FILTERS: { value: ResultFilter; label: string }[] = [
  { value: ALL, label: "All results" },
  ...(Object.keys(RUN_RESULT_STYLES) as RunResult[]).map((value) => ({
    value,
    label: RUN_RESULT_STYLES[value].label,
  })),
];

// The sources the runs come from, in RUN_SOURCES' order. With one source only there is
// nothing to choose, and the source filter isn't shown.
function getSources(runs: RunSummary[]): RunSource[] {
  const present = new Set(runs.map((run) => run.source));
  return (Object.keys(RUN_SOURCES) as RunSource[]).filter((source) =>
    present.has(source),
  );
}

// "All sources", then one filter per source in `sources`, with the Source column's words. A
// source no run has isn't offered, so no choice is empty.
function getSourceFilters(
  sources: RunSource[],
): { value: SourceFilter; label: string }[] {
  return [
    { value: ALL, label: "All sources" },
    ...sources.map((value) => ({ value, label: RUN_SOURCES[value].label })),
  ];
}

// Where the run came from, and a SWE-chat session's score after it in the muted ink, so the
// source leads (§2 visual hierarchy): "SWE-chat · score 95".
function RunSourceLabel({ run }: { run: RunSummary }) {
  return (
    <>
      {RUN_SOURCES[run.source].label}
      {run.score !== null && (
        <Text span inherit c="dimmed">
          {` · ${formatScore(run.score)}`}
        </Text>
      )}
    </>
  );
}

function ImportDate({ run }: { run: RunSummary }) {
  return (
    <time dateTime={run.imported_at}>
      {DATE_TIME_FORMAT.format(new Date(run.imported_at))}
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
            {/* Below the sm breakpoint the source moves under the task, as the date does, so
                the task keeps the width (§2 visual hierarchy). */}
            <Table.Th visibleFrom="sm" style={NOWRAP}>
              Source
            </Table.Th>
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
            <RunRow key={run.id}>
              <TaskCell
                instanceId={run.instance_id}
                title={run.task_title}
                runId={run.id}
              >
                {/* The Source and Imported headers are hidden here, so screen readers get
                    the words. */}
                <Text size="xs" c="dimmed" hiddenFrom="sm" style={NUMBER_STYLE}>
                  <VisuallyHidden component="span">Source </VisuallyHidden>
                  <RunSourceLabel run={run} />
                  {" · "}
                  <VisuallyHidden component="span">Imported </VisuallyHidden>
                  <ImportDate run={run} />
                </Text>
              </TaskCell>
              <Table.Td style={NOWRAP}>
                <RunResultLabel solved={run.solved} />
              </Table.Td>
              <Table.Td visibleFrom="sm" style={NUMBER_STYLE}>
                <RunSourceLabel run={run} />
              </Table.Td>
              <Table.Td ta="right" style={NUMBER_STYLE}>
                {run.step_count}
              </Table.Td>
              <Table.Td visibleFrom="sm" c="dimmed" style={NUMBER_STYLE}>
                <ImportDate run={run} />
              </Table.Td>
            </RunRow>
          ))}
        </Table.Tbody>
      </Table>
    </RunRegion>
  );
}

export default function RunLibrary() {
  const motion = useMotion();
  const [importOpened, importPopup] = useDisclosure(false);
  // Goes up after each import in the popup, so the list loads again without a reload.
  const [importCount, setImportCount] = useState(0);
  // After an import, the table stays until the new list replaces it, so nothing jumps.
  const { state, reload } = useLoad(listRuns, [importCount]);
  const [chosenFilter, setFilter] = useState<RunFilter>(NO_FILTER);
  const titleId = useId();

  const runs = state.status === "ready" ? state.data : [];
  // Shown (disabled) while loading too, so the control itself holds the row's height and
  // nothing jumps when the runs arrive (§4 CLS).
  const showFilter = state.status === "loading" || runs.length > 0;
  // Only once the runs are here, and only with more than one source to choose from. It
  // appears at the end of the row, so nothing else moves (§4 CLS).
  const sources = getSources(runs);
  const sourceFilters = getSourceFilters(sources);
  const showSourceFilter = sources.length > 1;
  // A source the filter no longer offers lets every run through, so the list never hides
  // runs behind a choice the reader can't see.
  const filter: RunFilter = sourceFilters.some(
    ({ value }) => value === chosenFilter.source,
  )
    ? chosenFilter
    : { ...chosenFilter, source: ALL };
  const shown = runs.filter((run) => matchesFilter(run, filter));

  return (
    // More space between the title and the run list than inside the list (§2 grouping).
    // The table uses the page's whole width: the Task column takes what the others leave.
    <Stack gap="lg" aria-busy={state.status === "loading"}>
      {/* Importing adds to this list, so its button sits with the list's title, the page's
          one primary action (§2 visual hierarchy). */}
      <Group justify="space-between" gap="md">
        <Title order={1} id={titleId}>
          {RUNS}
        </Title>
        <Button onClick={importPopup.open}>{IMPORT_RUNS}</Button>
      </Group>

      <ImportPopup
        opened={importOpened}
        onClose={importPopup.close}
        onImported={() => setImportCount((n) => n + 1)}
      />

      <Stack gap="sm">
        {showFilter && (
          <Group gap="md">
            <SegmentedControl
              aria-label="Show runs"
              data={RESULT_FILTERS}
              value={filter.result}
              onChange={(value) =>
                setFilter({ ...filter, result: value as ResultFilter })
              }
              disabled={state.status === "loading"}
              transitionDuration={motion.duration}
              transitionTimingFunction={motion.timingFunction}
            />

            {/* The same control for the second filter, next to the first, since both narrow
                the same list (§2 Nielsen: consistency, Gestalt proximity). */}
            {showSourceFilter && (
              <SegmentedControl
                aria-label="Show runs from"
                data={sourceFilters}
                value={filter.source}
                onChange={(value) =>
                  setFilter({ ...filter, source: value as SourceFilter })
                }
                transitionDuration={motion.duration}
                transitionTimingFunction={motion.timingFunction}
              />
            )}
          </Group>
        )}

        {/* On its own line under the filters, as in the import popup, so it never moves when
            a filter appears or the row wraps on a phone (§4 CLS, §2 consistency). */}
        <StatusLine>
          {state.status === "loading" && LOADING_RUNS}
          {state.status === "ready" &&
            describeRuns(shown.length, runs.length, filter)}
        </StatusLine>

        {state.status === "ready" && runs.length === 0 && (
          <RunRegion padded>
            <Text>
              Import runs with the {IMPORT_RUNS} button above, and they show up
              here.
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
              onClick={() => setFilter(NO_FILTER)}
            >
              Show all runs
            </Anchor>
          </RunRegion>
        )}

        {state.status === "error" && (
          <ErrorMessage onRetry={reload}>{RUNS_NOT_LOADED}</ErrorMessage>
        )}

        {shown.length > 0 && <RunTable runs={shown} labelledBy={titleId} />}
      </Stack>
    </Stack>
  );
}
