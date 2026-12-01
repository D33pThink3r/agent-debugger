import { useEffect, useState, type ReactNode } from "react";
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
import {
  IconAlertCircle,
  IconCircleCheck,
  IconCircleX,
} from "@tabler/icons-react";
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

// Result, Steps and Imported stay on one line, so only the task title gets cut.
const NOWRAP = { whiteSpace: "nowrap" } as const;
// Imported is meta: muted, with digits of equal width so the times line up.
const META = { ...NOWRAP, fontVariantNumeric: "tabular-nums" } as const;

function RunTable({ runs }: { runs: RunSummary[] }) {
  const theme = useMantineTheme();
  return (
    <RunRegion>
      <Table
        aria-labelledby="run-library-title"
        verticalSpacing="sm"
        horizontalSpacing="md"
        borderColor={theme.other.hairline}
        // Headers quieter than the values below them, so the two rows read apart.
        styles={{
          th: { fontWeight: 500, color: "var(--mantine-color-dimmed)" },
        }}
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
                style={{ width: "100%", maxWidth: 0, minWidth: "16ch" }}
              >
                <Text
                  inherit
                  ff="monospace"
                  style={{ overflowWrap: "anywhere" }}
                >
                  {run.instance_id}
                </Text>
                {/* Dimmed is #5f5d58 on white, about 6.6:1 (§1 contrast). The title attribute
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
                <Text size="xs" c="dimmed" hiddenFrom="sm" style={META}>
                  <ImportDate run={run} />
                </Text>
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
              <Table.Td visibleFrom="sm" c="dimmed" style={META}>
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
  // Shown (disabled) while loading too, so the line below doesn't jump when the runs arrive (§4 CLS).
  const showFilter = state.status === "loading" || runs.length > 0;

  return (
    // 24 px between the title and the run list, 12 px inside the list (§2 grouping).
    // The cap keeps the date close to its task on wide screens.
    <Stack gap="lg" maw={1200} aria-busy={state.status === "loading"}>
      <Title order={1} id="run-library-title">
        Runs
      </Title>

      <Stack gap="sm">
        {/* The filter's height, so the row keeps its size while the status text changes. */}
        <Group gap="md" mih={showFilter ? 36 : undefined}>
          {showFilter && (
            <SegmentedControl
              aria-label="Show runs"
              data={FILTERS}
              value={filter}
              onChange={(value) => setFilter(value as Filter)}
              disabled={state.status === "loading"}
              transitionDuration={reduceMotion ? 0 : 150}
              transitionTimingFunction={theme.other.easing}
            />
          )}

          {/* Always in the page, so screen readers announce each new message (§1 live updates). */}
          <Text
            role="status"
            c="dimmed"
            style={{ fontVariantNumeric: "tabular-nums" }}
          >
            {state.status === "loading" && "Loading runs …"}
            {state.status === "ready" &&
              describeRuns(shown.length, runs.length, filter)}
          </Text>
        </Group>

        {state.status === "ready" && runs.length === 0 && (
          <RunRegion padded>
            <Text>
              Import a run on the{" "}
              <Anchor component={Link} to="/" underline="always">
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
              <IconAlertCircle
                size={ICON.size}
                stroke={ICON.stroke}
                aria-hidden
                style={{ flexShrink: 0, marginTop: 4 }}
              />
              <Text role="alert" inherit>
                The runs could not be loaded. Check that the backend is running,
                then try again.
              </Text>
            </Group>
            <Button onClick={retry}>Try again</Button>
          </Stack>
        )}

        {shown.length > 0 && <RunTable runs={shown} />}
      </Stack>
    </Stack>
  );
}
