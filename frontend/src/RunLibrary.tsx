import { useEffect, useId, useState, type ReactNode } from "react";
import {
  Anchor,
  Button,
  Group,
  Paper,
  SegmentedControl,
  Stack,
  Table,
  Text,
  Title,
  useMantineTheme,
  VisuallyHidden,
} from "@mantine/core";
import { useReducedMotion } from "@mantine/hooks";
import {
  IconAlertTriangle,
  IconCircleCheck,
  IconCircleX,
  type TablerIcon,
} from "@tabler/icons-react";
import { Link } from "react-router";
import { listRuns, type RunSummary } from "./api";
import { ROUTES } from "./routes";
import { plural } from "./text";
import {
  ICON,
  ICON_AT_FIRST_LINE,
  NOWRAP,
  PAGE_WIDTH,
  TABULAR,
  WEIGHT,
  WRAP,
} from "./theme";

// The API says solved: true or false; the filter and the Result column use these words.
type RunResult = "solved" | "failed";
type Filter = "all" | RunResult;

type LoadState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; runs: RunSummary[] };

// The reader's own locale and time zone, for example "1 Dec 2026, 14:03".
const DATE_FORMAT = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

function getRunResult(run: RunSummary): RunResult {
  return run.solved ? "solved" : "failed";
}

function matchesFilter(run: RunSummary, filter: Filter): boolean {
  return filter === "all" || getRunResult(run) === filter;
}

// The line above the table: "4 runs", "1 solved run", "No failed runs" or "No runs yet".
function describeRuns(shown: number, total: number, filter: Filter): string {
  if (total === 0) return "No runs yet";
  const noun = filter === "all" ? "run" : `${filter} run`;
  if (shown === 0) return `No ${noun}s`;
  return plural(shown, noun);
}

interface RunResultStyle {
  label: string;
  icon: TablerIcon;
  color: string;
}

// Icon and word, so the result never depends on colour alone (§1).
const RUN_RESULT_STYLES: Record<RunResult, RunResultStyle> = {
  solved: {
    label: "Solved",
    icon: IconCircleCheck,
    color: "var(--mantine-color-positive-7)",
  },
  failed: {
    label: "Failed",
    icon: IconCircleX,
    color: "var(--mantine-color-negative-7)",
  },
};

// "All", then one filter per result, with the same words as the Result column.
const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  ...(Object.keys(RUN_RESULT_STYLES) as RunResult[]).map((value) => ({
    value,
    label: RUN_RESULT_STYLES[value].label,
  })),
];

function RunResultLabel({ run }: { run: RunSummary }) {
  const { label, icon: Icon, color } = RUN_RESULT_STYLES[getRunResult(run)];
  return (
    <Group gap="xs" wrap="nowrap" c={color}>
      <Icon {...ICON} aria-hidden />
      <Text span inherit fw={WEIGHT.medium}>
        {label}
      </Text>
    </Group>
  );
}

function ImportDate({ run }: { run: RunSummary }) {
  return (
    <time dateTime={run.imported_at}>
      {DATE_FORMAT.format(new Date(run.imported_at))}
    </time>
  );
}

// The bordered region where the runs appear. The table and the empty states share it,
// so the page keeps its shape when a filter matches nothing (§2 Gestalt grouping).
function RunRegion({
  padded,
  children,
}: {
  padded?: boolean;
  children: ReactNode;
}) {
  const theme = useMantineTheme();
  return (
    <Paper
      withBorder
      radius="lg"
      p={padded ? "xl" : 0}
      bg={theme.other.surface}
      style={{ borderColor: theme.other.hairline, overflow: "hidden" }}
    >
      {children}
    </Paper>
  );
}

// Result, Steps and Imported stay on one line, so only the task title gets cut. Step counts
// and dates also get digits of equal width, so they line up.
const NUMBER_STYLE = { ...NOWRAP, ...TABULAR } as const;
// The Task column never gets narrower than this, so a run's ID stays readable on a phone.
const TASK_MIN_WIDTH = "16ch";

function RunTable({
  runs,
  labelledBy,
}: {
  runs: RunSummary[];
  labelledBy: string;
}) {
  const theme = useMantineTheme();
  return (
    <RunRegion>
      {/* The header's quieter weight and colour come from the theme (theme.ts). */}
      <Table
        aria-labelledby={labelledBy}
        verticalSpacing="sm"
        horizontalSpacing="md"
        borderColor={theme.other.hairline}
      >
        <Table.Thead bg={theme.other.canvas}>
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
              {/* The Task column takes the space the others leave (width 100%), and maxWidth 0
                  stops a long title from widening it, so the title is cut instead. */}
              <Table.Td
                style={{ width: "100%", maxWidth: 0, minWidth: TASK_MIN_WIDTH }}
              >
                <Text inherit ff="monospace" style={WRAP}>
                  {run.instance_id}
                </Text>
                {/* Dimmed (theme.other.muted) on white is about 6.6:1 (§1 contrast). The title attribute
                    shows the whole title on hover; screen readers read it in full anyway.
                    "No title" keeps every row the same height. */}
                {run.task_title ? (
                  <Text
                    size="sm"
                    c="dimmed"
                    truncate="end"
                    title={run.task_title}
                  >
                    {run.task_title}
                  </Text>
                ) : (
                  <Text size="sm" c="dimmed">
                    No title
                  </Text>
                )}
                {/* The Imported header is hidden here, so screen readers get the word. */}
                <Text size="xs" c="dimmed" hiddenFrom="sm" style={NUMBER_STYLE}>
                  <VisuallyHidden component="span">Imported </VisuallyHidden>
                  <ImportDate run={run} />
                </Text>
              </Table.Td>
              <Table.Td style={NOWRAP}>
                <RunResultLabel run={run} />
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

export default function RunLibrary() {
  const theme = useMantineTheme();
  const reduceMotion = useReducedMotion();
  const [state, setState] = useState<LoadState>({ status: "loading" });
  // Bumped by "Try again" to load the list once more.
  const [attempt, setAttempt] = useState(0);
  const [filter, setFilter] = useState<Filter>("all");
  const titleId = useId();

  useEffect(() => {
    // A response that arrives after the page is left (or after a newer request) is dropped.
    let ignore = false;
    listRuns().then(
      (runs) => {
        if (!ignore) setState({ status: "ready", runs });
      },
      () => {
        if (!ignore) setState({ status: "error" });
      },
    );
    return () => {
      ignore = true;
    };
  }, [attempt]);

  function retry() {
    setState({ status: "loading" });
    setAttempt((n) => n + 1);
  }

  const runs = state.status === "ready" ? state.runs : [];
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
              // The motion duration and easing for things that move (theme.ts), as on the
              // run screen's popup; none when the user asks.
              transitionDuration={reduceMotion ? 0 : theme.other.motionDuration}
              transitionTimingFunction={theme.other.easing}
            />
          )}

          {/* Always in the page, so screen readers announce each new message (§1 live updates). */}
          <Text role="status" c="dimmed" style={TABULAR}>
            {state.status === "loading" && "Loading runs …"}
            {state.status === "ready" &&
              describeRuns(shown.length, runs.length, filter)}
          </Text>
        </Group>

        {state.status === "ready" && runs.length === 0 && (
          <RunRegion padded>
            <Text>
              Import a run on the{" "}
              <Anchor component={Link} to={ROUTES.run} underline="always">
                run page
              </Anchor>
              , and it shows up here.
            </Text>
          </RunRegion>
        )}

        {/* The filter matches nothing: offer the way back instead of repeating the status line. */}
        {runs.length > 0 && shown.length === 0 && (
          <RunRegion padded>
            {/* A text link, so it lines up with the region's padding like the "run page" link. */}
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
          <Stack gap="sm" align="flex-start">
            {/* Icon and words, as on the run cards' error state (§1). */}
            <Group
              gap="xs"
              wrap="nowrap"
              align="flex-start"
              c="var(--mantine-color-error)"
            >
              <IconAlertTriangle
                {...ICON}
                aria-hidden
                style={ICON_AT_FIRST_LINE}
              />
              <Text role="alert" inherit>
                The runs could not be loaded. Check that the backend is running,
                then try again.
              </Text>
            </Group>
            <Button onClick={retry}>Try again</Button>
          </Stack>
        )}

        {shown.length > 0 && <RunTable runs={shown} labelledBy={titleId} />}
      </Stack>
    </Stack>
  );
}
