import { useEffect, useRef, useState } from "react";
import {
  Box,
  Button,
  Group,
  Stack,
  Table,
  Text,
  VisuallyHidden,
} from "@mantine/core";
import {
  importNebiusRun,
  listDatasetRuns,
  type DatasetPage,
  type DatasetRun,
} from "./api";
import { ErrorMessage } from "./ErrorMessage";
import { useLoad } from "./hooks";
import {
  OpenRunLink,
  RunRegion,
  RunResultLabel,
  TaskCell,
} from "./RunTableParts";
import { StatusLine } from "./StatusLine";
import { PreviousNextButtons } from "./StepNav";
import { failureHint } from "./text";
import { NOWRAP } from "./theme";

// Dataset runs per page. The backend allows up to MAX_DATASET_PAGE (backend/main.py).
const DATASET_PAGE_SIZE = 20;

// Counts in the reader's own format, for example "80,036".
const NUMBER_FORMAT = new Intl.NumberFormat();

// A row's import in this popup, with the stored run's id once it is imported. A row imported
// before has a run_id from the backend instead.
type RowImport =
  | { status: "importing" }
  | { status: "imported"; runId: number }
  | { status: "error"; error: unknown };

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

// Shown in place of the Import button: the row's state, "Imported", and a link to the run's
// run page (§2 states). Below sm only the link, so the task keeps the width. After an
// import in this popup the link takes the focus, because the button it replaces is gone and
// the focus would fall back to the page (§1 keyboard). It doesn't take it from anything else
// the reader moved on to.
function ImportedLink({
  runId,
  hiddenLabel,
  focus,
}: {
  runId: number;
  hiddenLabel: string;
  focus: boolean;
}) {
  const ref = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (focus && document.activeElement === document.body) {
      ref.current?.focus();
    }
  }, [focus]);
  return (
    <Group gap="sm" wrap="nowrap" justify="flex-end">
      {/* The row's text size, as the result and the task's title (theme: Table). */}
      <Text span inherit c="dimmed" visibleFrom="sm" style={NOWRAP}>
        Imported
      </Text>
      <OpenRunLink ref={ref} runId={runId} hiddenLabel={hiddenLabel} />
    </Group>
  );
}

interface DatasetRunsProps {
  onImported: () => void; // a run was stored, so the run library loads again
}

// The import popup's first tab: the nebius dataset one page at a time, with an Import button
// per run.
export function DatasetRuns({ onImported }: DatasetRunsProps) {
  // The page asked for. Previous and Next count from the page shown, which differs while the
  // next page loads or after it failed.
  const [offset, setOffset] = useState(0);
  const { state, reload } = useLoad(
    () =>
      listDatasetRuns(offset, DATASET_PAGE_SIZE).then((loaded): ShownPage => ({
        ...loaded,
        offset,
      })),
    [offset],
  );
  // The last page that loaded. It stays while the next one loads, so the popup keeps its size.
  const page = state.data;
  const [imports, setImports] = useState<Record<number, RowImport>>({});
  // The row imported last, whose "Imported" takes the focus.
  const [lastImported, setLastImported] = useState<number | null>(null);
  // Told to screen readers: an import started or finished (§1 live updates).
  const [announcement, setAnnouncement] = useState("");

  // Loads even when the offset stays the same: Next again after the next page failed.
  function goTo(newOffset: number) {
    setOffset(newOffset);
    reload();
  }

  function setRowImport(row: number, rowImport: RowImport) {
    setImports((current) => ({ ...current, [row]: rowImport }));
  }

  async function handleImport(run: DatasetRun) {
    setRowImport(run.row, { status: "importing" });
    setAnnouncement(`Importing run ${runNumber(run)} …`);
    try {
      const runId = await importNebiusRun(run.row);
      // The row now shows "Imported" and its "Open" link, as it would after loading the
      // page again.
      setRowImport(run.row, { status: "imported", runId });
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
        <StatusLine>
          {loading && "Loading dataset runs …"}
          {state.status === "ready" && describePage(state.data)}
        </StatusLine>
        {/* Not grown: the buttons keep the width of their words next to the status line. Size
            sm, closer to the rows' Import buttons than the run screen's md. */}
        <PreviousNextButtons
          size="sm"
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
        <ErrorMessage onRetry={reload}>
          The dataset runs could not be loaded. {failureHint(state.error)}
        </ErrorMessage>
      )}

      {state.status !== "error" && page && page.runs.length > 0 && (
        <RunRegion>
          {/* Spacing, lines and the header's colours come from the theme (theme.ts). */}
          <Table aria-label="Dataset runs">
            <Table.Thead>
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
                const runId =
                  rowImport?.status === "imported"
                    ? rowImport.runId
                    : run.run_id;
                // For screen readers, after "Import" or "Open": tells rows with the same
                // task apart.
                const hiddenLabel = `run ${runNumber(run)}`;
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
                      {runId !== null ? (
                        <ImportedLink
                          hiddenLabel={hiddenLabel}
                          runId={runId}
                          focus={lastImported === run.row}
                        />
                      ) : (
                        // Quiet, so twenty of them don't outshout the runs (§2 visual
                        // hierarchy).
                        <Button
                          variant="default"
                          size="xs"
                          loading={rowImport?.status === "importing"}
                          onClick={() => handleImport(run)}
                        >
                          Import
                          <VisuallyHidden component="span">
                            {` ${hiddenLabel}`}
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
