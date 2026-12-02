import { useEffect, useRef, useState } from "react";
import {
  Box,
  Button,
  Group,
  Stack,
  Table,
  Text,
  useMantineTheme,
  VisuallyHidden,
} from "@mantine/core";
import {
  importNebiusRun,
  listDatasetRuns,
  type DatasetPage,
  type DatasetRun,
} from "./api";
import { ErrorMessage } from "./ErrorMessage";
import { RunRegion, RunResultLabel, TaskCell } from "./RunTableParts";
import { PreviousNextButtons } from "./StepNav";
import { failureHint } from "./text";
import { NOWRAP, TABULAR } from "./theme";

// Dataset runs per page. The backend allows up to MAX_DATASET_PAGE (backend/main.py).
const DATASET_PAGE_SIZE = 20;

// Counts in the reader's own format, for example "80,036".
const NUMBER_FORMAT = new Intl.NumberFormat();

type PageState =
  | { status: "loading" }
  | { status: "error"; error: unknown }
  | { status: "ready" };

// A row's import, while it runs or after it failed. A row that worked shows its run_id instead.
type RowImport = { status: "importing" } | { status: "error"; error: unknown };

// People count from 1: dataset row 0 is run 1.
function runNumber(run: DatasetRun): string {
  return NUMBER_FORMAT.format(run.row + 1);
}

// A page that loaded, with the offset it was loaded from.
type ShownPage = DatasetPage & { offset: number };

// "Runs 1–20 of 80,036", with an en dash for the range.
function describePage(page: ShownPage): string {
  if (page.runs.length === 0) return "No runs";
  const first = NUMBER_FORMAT.format(page.offset + 1);
  const last = NUMBER_FORMAT.format(page.offset + page.runs.length);
  return `Runs ${first}–${last} of ${NUMBER_FORMAT.format(page.total)}`;
}

// Shown in place of the Import button. After an import in this popup it takes the focus,
// because the button it replaces is gone and the focus would fall back to the page (§1 keyboard).
// It doesn't take it from anything else the reader moved on to.
function ImportedLabel({ focus }: { focus: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (focus && document.activeElement === document.body) {
      ref.current?.focus();
    }
  }, [focus]);
  return (
    <Text
      ref={ref}
      component="span"
      c="dimmed"
      tabIndex={focus ? -1 : undefined}
      style={NOWRAP}
    >
      Imported
    </Text>
  );
}

interface DatasetRunsProps {
  onImported: () => void; // a run was stored, so the run library loads again
}

// The import popup's first tab: the nebius dataset one page at a time, with an Import button
// per run.
export function DatasetRuns({ onImported }: DatasetRunsProps) {
  const theme = useMantineTheme();
  // The page asked for. Previous and Next count from the page shown, which differs while the
  // next page loads or after it failed.
  const [offset, setOffset] = useState(0);
  const [state, setState] = useState<PageState>({ status: "loading" });
  // The last page that loaded. It stays while the next one loads, so the popup keeps its size.
  const [page, setPage] = useState<ShownPage | null>(null);
  // Bumped to load a page once more: "Try again", or Next again after it failed.
  const [reloadKey, setReloadKey] = useState(0);
  const [imports, setImports] = useState<Record<number, RowImport>>({});
  // The row imported last, whose "Imported" takes the focus.
  const [lastImported, setLastImported] = useState<number | null>(null);
  // Told to screen readers: an import started or finished (§1 live updates).
  const [announcement, setAnnouncement] = useState("");

  useEffect(() => {
    // A page that arrives after a newer request, or after the popup closed, is dropped.
    let ignore = false;
    listDatasetRuns(offset, DATASET_PAGE_SIZE).then(
      (loaded) => {
        if (ignore) return;
        setPage({ ...loaded, offset });
        setState({ status: "ready" });
      },
      (error: unknown) => {
        if (!ignore) setState({ status: "error", error });
      },
    );
    return () => {
      ignore = true;
    };
  }, [offset, reloadKey]);

  function goTo(newOffset: number) {
    setState({ status: "loading" });
    setOffset(newOffset);
    setReloadKey((n) => n + 1);
  }

  function retry() {
    setState({ status: "loading" });
    setReloadKey((n) => n + 1);
  }

  function setRowImport(row: number, rowImport: RowImport | null) {
    setImports((current) => {
      const next = { ...current };
      if (rowImport) next[row] = rowImport;
      else delete next[row];
      return next;
    });
  }

  async function handleImport(run: DatasetRun) {
    setRowImport(run.row, { status: "importing" });
    setAnnouncement(`Importing run ${runNumber(run)} …`);
    try {
      const id = await importNebiusRun(run.row);
      setRowImport(run.row, null);
      // The page now shows the stored run, as it would after loading again.
      setPage(
        (current) =>
          current && {
            ...current,
            runs: current.runs.map((r) =>
              r.row === run.row ? { ...r, run_id: id } : r,
            ),
          },
      );
      setLastImported(run.row);
      setAnnouncement(`Run ${runNumber(run)} imported`);
      onImported();
    } catch (error) {
      setRowImport(run.row, { status: "error", error });
      setAnnouncement("");
    }
  }

  const loading = state.status === "loading";
  const lastPage =
    page !== null && page.offset + DATASET_PAGE_SIZE >= page.total;

  return (
    <Stack gap="sm" aria-busy={loading}>
      <VisuallyHidden role="status">{announcement}</VisuallyHidden>

      {/* Where you are and the way on, above the runs, so a new page starts in view. */}
      <Group justify="space-between" gap="sm">
        {/* Always in the page, so screen readers announce each new page (§1 live updates). */}
        <Text role="status" c="dimmed" style={TABULAR}>
          {loading && "Loading dataset runs …"}
          {state.status === "ready" && page && describePage(page)}
        </Text>
        {/* Not grown: the buttons keep the width of their words next to the status line. */}
        <PreviousNextButtons
          grow={false}
          onPrevious={
            page && page.offset > 0 && !loading
              ? () => goTo(page.offset - DATASET_PAGE_SIZE)
              : null
          }
          onNext={
            page && !lastPage && !loading
              ? () => goTo(page.offset + DATASET_PAGE_SIZE)
              : null
          }
        />
      </Group>

      {state.status === "error" && (
        <ErrorMessage onRetry={retry}>
          The dataset runs could not be loaded. {failureHint(state.error)}
        </ErrorMessage>
      )}

      {state.status !== "error" && page && page.runs.length > 0 && (
        <RunRegion>
          <Table
            aria-label="Dataset runs"
            verticalSpacing="sm"
            horizontalSpacing="md"
            borderColor={theme.other.hairline}
          >
            <Table.Thead bg={theme.other.canvas}>
              <Table.Tr>
                <Table.Th>Task</Table.Th>
                {/* Below the sm breakpoint the result moves under the task, so the task gets
                    the width (as the run library's date). */}
                <Table.Th visibleFrom="sm" style={NOWRAP}>
                  Result
                </Table.Th>
                {/* The buttons say what the column holds; screen readers get a header too. */}
                <Table.Th>
                  <VisuallyHidden>Import</VisuallyHidden>
                </Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {page.runs.map((run) => {
                const rowImport = imports[run.row];
                return (
                  <Table.Tr key={run.row}>
                    <TaskCell
                      instanceId={run.instance_id}
                      title={run.task_title}
                    >
                      <Box hiddenFrom="sm" fz="sm">
                        <RunResultLabel solved={run.solved} />
                      </Box>
                      {/* Next to the run it belongs to (§2 error messages). */}
                      {rowImport?.status === "error" && (
                        <Box mt="xs">
                          <ErrorMessage size="sm">
                            The run could not be imported.{" "}
                            {failureHint(rowImport.error)}
                          </ErrorMessage>
                        </Box>
                      )}
                    </TaskCell>
                    <Table.Td visibleFrom="sm" style={NOWRAP}>
                      <RunResultLabel solved={run.solved} />
                    </Table.Td>
                    <Table.Td ta="right">
                      {run.run_id !== null ? (
                        <ImportedLabel focus={lastImported === run.row} />
                      ) : (
                        // Quiet, so twenty of them don't outshout the runs (§2 visual
                        // hierarchy). The hidden words tell rows with the same task apart.
                        <Button
                          variant="default"
                          size="xs"
                          loading={rowImport?.status === "importing"}
                          onClick={() => handleImport(run)}
                        >
                          Import
                          <VisuallyHidden component="span">
                            {` run ${runNumber(run)}`}
                          </VisuallyHidden>
                        </Button>
                      )}
                    </Table.Td>
                  </Table.Tr>
                );
              })}
            </Table.Tbody>
          </Table>
        </RunRegion>
      )}
    </Stack>
  );
}
