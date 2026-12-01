import { useEffect, useState } from "react";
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
} from "@mantine/core";
import { useReducedMotion } from "@mantine/hooks";
import { IconCircleCheck, IconCircleX } from "@tabler/icons-react";
import { Link } from "react-router";
import { listRuns, type RunSummary } from "./api";
import { ICON } from "./theme";

type Filter = "all" | "solved" | "failed";

const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "solved", label: "Solved" },
  { value: "failed", label: "Failed" },
];

type LoadState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; runs: RunSummary[] };

// The reader's own locale and time zone, for example "1 Dec 2026, 14:03".
const DATE_FORMAT = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

function matchesFilter(run: RunSummary, filter: Filter): boolean {
  return filter === "all" || run.solved === (filter === "solved");
}

// The line above the table: "4 runs", "1 solved run", "No failed runs" or "No runs yet".
function describeRuns(shown: number, total: number, filter: Filter): string {
  if (total === 0) return "No runs yet";
  const noun = filter === "all" ? "run" : `${filter} run`;
  if (shown === 0) return `No ${noun}s`;
  return `${shown} ${noun}${shown === 1 ? "" : "s"}`;
}

// Icon and word, so the result never depends on colour alone (§1).
function RunResult({ solved }: { solved: boolean }) {
  const Icon = solved ? IconCircleCheck : IconCircleX;
  return (
    <Group
      gap="xs"
      wrap="nowrap"
      c={
        solved
          ? "var(--mantine-color-positive-7)"
          : "var(--mantine-color-negative-7)"
      }
    >
      <Icon size={ICON.size} stroke={ICON.stroke} aria-hidden />
      <Text span inherit fw={500}>
        {solved ? "Solved" : "Failed"}
      </Text>
    </Group>
  );
}

// Result, Steps and Imported stay on one line, so only the task title gets cut.
const NOWRAP = { whiteSpace: "nowrap" } as const;

function RunTable({ runs }: { runs: RunSummary[] }) {
  const theme = useMantineTheme();
  return (
    <Paper
      withBorder
      radius="lg"
      bg={theme.other.surface}
      style={{ borderColor: theme.other.hairline, overflow: "hidden" }}
    >
      <Table
        aria-labelledby="run-library-title"
        verticalSpacing="sm"
        horizontalSpacing="md"
        borderColor={theme.other.hairline}
      >
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Task</Table.Th>
            <Table.Th style={NOWRAP}>Result</Table.Th>
            <Table.Th ta="right" style={NOWRAP}>
              Steps
            </Table.Th>
            <Table.Th style={NOWRAP}>Imported</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {runs.map((run) => (
            <Table.Tr key={run.id}>
              {/* The Task column takes the space the others leave (width 100%), and maxWidth 0
                  stops a long title from widening it, so the title is cut instead. */}
              <Table.Td style={{ width: "100%", maxWidth: 0, minWidth: "16ch" }}>
                <Text inherit ff="monospace" style={{ overflowWrap: "anywhere" }}>
                  {run.instance_id}
                </Text>
                {/* Dimmed is #5f5d58 on white, about 6.6:1 (§1 contrast). The title attribute
                    shows the whole title on hover; screen readers read it in full anyway. */}
                {run.task_title && (
                  <Text size="sm" c="dimmed" truncate="end" title={run.task_title}>
                    {run.task_title}
                  </Text>
                )}
              </Table.Td>
              <Table.Td style={NOWRAP}>
                <RunResult solved={run.solved} />
              </Table.Td>
              <Table.Td
                ta="right"
                style={{ ...NOWRAP, fontVariantNumeric: "tabular-nums" }}
              >
                {run.step_count}
              </Table.Td>
              <Table.Td style={NOWRAP}>
                <time dateTime={run.imported_at}>
                  {DATE_FORMAT.format(new Date(run.imported_at))}
                </time>
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Paper>
  );
}

export default function RunLibrary() {
  const theme = useMantineTheme();
  const reduceMotion = useReducedMotion();
  const [state, setState] = useState<LoadState>({ status: "loading" });
  // Bumped by "Try again" to load the list once more.
  const [attempt, setAttempt] = useState(0);
  const [filter, setFilter] = useState<Filter>("all");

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

  return (
    <Stack gap="md" aria-busy={state.status === "loading"}>
      <Title order={1} id="run-library-title">
        Runs
      </Title>

      {runs.length > 0 && (
        <SegmentedControl
          aria-label="Show runs"
          data={FILTERS}
          value={filter}
          onChange={(value) => setFilter(value as Filter)}
          transitionDuration={reduceMotion ? 0 : 150}
          transitionTimingFunction={theme.other.easing}
          style={{ alignSelf: "flex-start" }}
        />
      )}

      {/* Always in the page, so screen readers announce each new message (§1 live updates). */}
      <Text role="status">
        {state.status === "loading" && "Loading runs …"}
        {state.status === "ready" &&
          describeRuns(shown.length, runs.length, filter)}
      </Text>

      {state.status === "ready" && runs.length === 0 && (
        <Text>
          Import a run on the{" "}
          <Anchor component={Link} to="/" underline="always">
            run page
          </Anchor>
          , and it shows up here.
        </Text>
      )}

      {state.status === "error" && (
        <Stack gap="sm" align="flex-start">
          <Text role="alert" c="var(--mantine-color-error)">
            The runs could not be loaded. Check that the backend is running,
            then try again.
          </Text>
          <Button onClick={retry}>Try again</Button>
        </Stack>
      )}

      {shown.length > 0 && <RunTable runs={shown} />}
    </Stack>
  );
}
