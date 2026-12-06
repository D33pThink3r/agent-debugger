import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
  type Ref,
} from "react";
import {
  Box,
  Button,
  Group,
  Stack,
  Table,
  Text,
  VisuallyHidden,
} from "@mantine/core";
import { useElementSize } from "@mantine/hooks";
import {
  defaultRangeExtractor,
  useVirtualizer,
  type Range,
} from "@tanstack/react-virtual";
import {
  hasMoreRows,
  type DatasetRow,
  type DatasetRowsState,
  type DatasetStore,
  type RowImport,
} from "./datasetRunsStore";
import { ErrorMessage } from "./ErrorMessage";
import { OpenRunLink, RunRegion } from "./RunTableParts";
import { StatusLine } from "./StatusLine";
import { failureHint, NUMBER_FORMAT, plural } from "./text";
import {
  DATASET_ROW_ESTIMATE,
  FOCUS_RING_ROOM,
  FOCUS_SCROLL_ROUNDING,
  HAIRLINE,
  IMPORT_COLUMN_WIDTH,
  NOWRAP,
  READING_WIDTH,
  RESULT_COLUMN_WIDTH,
  TABLE_SPACING,
} from "./theme";
import classes from "./DatasetRuns.module.css";
import phoneFill from "./phoneFill.module.css";

// Rows rendered above and below the visible ones, so a quick scroll doesn't show empty rows.
const OVERSCAN = 5;
// The next page loads when the last visible row is this close to the end of the loaded runs,
// so it has usually arrived before the reader gets there.
const LOAD_AHEAD = 10;
// The table's columns: Task, Result and the import's. A spacer row spans them all.
const COLUMN_COUNT = 3;
// aria-rowindex counts from 1, and the header row is row 1, so the first run is row 2.
const FIRST_RUN_ROW_INDEX = 2;

// One dataset the import popup lists (datasets.tsx): its store, its words, and how its rows
// look. The list, its loading, focus and import handling are the same for every dataset.
export interface DatasetList<T extends DatasetRow> {
  store: DatasetStore<T>;
  name: string; // the rows, in a sentence: "nebius runs", "SWE-chat sessions"
  noun: string; // one row, in a sentence: "run", "session"
  mainHeader: string; // the first column's header: "Task", "Session"
  // The first cell: what the row is, then `children`, which the list adds (the result
  // below sm, an import's error).
  MainCell: ComponentType<{ row: T; children: ReactNode }>;
  Result: ComponentType<{ row: T }>; // the Result column, and below sm in the first cell
  // Why the row can't be imported, for the person, or null if it can. The row shows it and
  // turns its Import button off.
  whyNotImportable: (row: T) => string | null;
}

// "nebius runs" → "Nebius runs", at the start of a sentence or a name.
function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// People count from 1: dataset row 0 is run 1.
function rowNumber({ row }: DatasetRow): string {
  return NUMBER_FORMAT.format(row + 1);
}

// How many rows the list holds: the total when the dataset says it, all those loaded once
// the last page is in, else null.
function getRowCount(datasetRows: DatasetRowsState<DatasetRow>): number | null {
  if (datasetRows.total !== null) return datasetRows.total;
  return hasMoreRows(datasetRows) ? null : datasetRows.rows.length;
}

// The status line: "Loading nebius runs …" before the first page, then "40 of 80,036 runs
// loaded" when the total is known or "40 sessions loaded" when it isn't (SWE-chat), and
// "All 12,268 sessions loaded" at the end. Empty while the first page failed: the error is
// in the list.
function describeRows(
  datasetRows: DatasetRowsState<DatasetRow>,
  { name, noun }: Pick<DatasetList<DatasetRow>, "name" | "noun">,
): string {
  const { rows, firstPageLoaded, total, nextPage } = datasetRows;
  // A SWE-chat page can hold no session it can import, so pages can load before the first
  // row arrives: still "Loading", not "0 sessions loaded" (§2 states).
  if (!firstPageLoaded || (rows.length === 0 && hasMoreRows(datasetRows))) {
    return nextPage.status === "loading" ? `Loading ${name} …` : "";
  }
  if (!hasMoreRows(datasetRows)) {
    return rows.length === 0
      ? `No ${noun}s`
      : `All ${plural(rows.length, noun)} loaded`;
  }
  if (total === null) return `${plural(rows.length, noun)} loaded`;
  const loaded = NUMBER_FORMAT.format(rows.length);
  return `${loaded} of ${NUMBER_FORMAT.format(total)} ${noun}s loaded`;
}

// Shown in place of the Import button: the row's state, "Imported", and a link to the run's
// run page (§2 states). Below sm only the link, so the task keeps the width.
function ImportedLink({
  runId,
  hiddenLabel,
  ref,
}: {
  runId: number;
  hiddenLabel: string;
  ref: Ref<HTMLAnchorElement>;
}) {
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

// Moves the keyboard focus to the element given the returned ref when `take` turns true, but
// only if the focus fell back to the page because the control that had it is gone (an Import
// button that became "Open", a "Load more runs" or "Try again" button that became "Loading
// …"). It never takes the focus from anything else the reader moved on to (§1 keyboard). A
// ref callback, so any element can take it: a button or a link.
function useTakeFocus(take: boolean) {
  const element = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (take && document.activeElement === document.body) {
      element.current?.focus();
    }
  }, [take]);
  return useCallback((node: HTMLElement | null) => {
    element.current = node;
  }, []);
}

interface DatasetRowProps<T extends DatasetRow> {
  dataset: DatasetList<T>;
  row: T;
  index: number; // in the loaded rows
  rowImport: RowImport | undefined;
  // Its Import button or "Open" link takes the focus (useTakeFocus): after its import, because
  // the button the focus was on is gone, or as the first new row after "Load more".
  takeFocus: boolean;
  measureRef: (row: HTMLTableRowElement | null) => void; // the list measures the row
  onImport: (row: T) => void;
}

function DatasetRowView<T extends DatasetRow>({
  dataset,
  row,
  index,
  rowImport,
  takeFocus,
  measureRef,
  onImport,
}: DatasetRowProps<T>) {
  const { MainCell, Result, noun } = dataset;
  const actionRef = useTakeFocus(takeFocus);
  const reasonId = useId();
  const runId = rowImport?.status === "imported" ? rowImport.runId : row.run_id;
  const whyNot = dataset.whyNotImportable(row);
  // For screen readers, after "Import" or "Open": tells rows with the same task apart.
  const hiddenLabel = `${noun} ${rowNumber(row)}`;
  return (
    <Table.Tr
      ref={measureRef}
      data-index={index}
      aria-rowindex={index + FIRST_RUN_ROW_INDEX}
    >
      <MainCell row={row}>
        {/* Says why its Import button is off, in the backend's words (§2 Nielsen: help
            users recognize errors). The button points to it, so a screen reader reads it
            with the button too (§1). */}
        {whyNot !== null && (
          <Text size="sm" c="dimmed" id={reasonId}>
            {whyNot}
          </Text>
        )}
        <Box hiddenFrom="sm" fz="sm">
          <Result row={row} />
        </Box>
        {/* Next to the row it belongs to (§2 error messages). Not announced here: the row
            is rendered again each time it scrolls into view, so handleImport announces the
            failure once (§1 live updates). */}
        {rowImport?.status === "error" && (
          <Box mt="xs">
            <ErrorMessage size="sm" announce={false}>
              The {noun} could not be imported. {failureHint(rowImport.error)}
            </ErrorMessage>
          </Box>
        )}
      </MainCell>
      <Table.Td visibleFrom="sm" style={NOWRAP}>
        <Result row={row} />
      </Table.Td>
      <Table.Td ta="right">
        {runId !== null ? (
          <ImportedLink
            ref={actionRef}
            hiddenLabel={hiddenLabel}
            runId={runId}
          />
        ) : (
          // Quiet, so a list of them doesn't outshout the rows (§2 visual hierarchy). Off
          // for a row the backend can't import, which the first cell says (§2 Nielsen:
          // error prevention); it keeps its place, so the column doesn't shift (§4 CLS).
          <Button
            ref={actionRef}
            variant="default"
            size="xs"
            disabled={whyNot !== null}
            aria-describedby={whyNot === null ? undefined : reasonId}
            loading={rowImport?.status === "importing"}
            onClick={() => onImport(row)}
          >
            Import
            <VisuallyHidden component="span">{` ${hiddenLabel}`}</VisuallyHidden>
          </Button>
        )}
      </Table.Td>
    </Table.Tr>
  );
}

// Stands in for rows that aren't rendered, so the list keeps its full height and the scroll
// bar its place. Hidden from screen readers, which count the rows by aria-rowindex.
function SpacerRow({ height }: { height: number }) {
  return (
    <tr aria-hidden>
      <td
        colSpan={COLUMN_COUNT}
        className={classes.spacer}
        style={{ height }}
      />
    </tr>
  );
}

// The end of the list, where the next runs appear: an error with "Try again" when they
// failed, next to where it happened (§2 error messages); "Loading more runs …" while they
// load; otherwise a "Load more runs" button, for keyboard and screen reader users who don't
// scroll (§1 keyboard). Nothing once every run is loaded, or while the first page loads,
// which the status line says.
function ListEnd({
  datasetRows,
  name,
  noun,
  focusWaiting,
  onLoad,
  ref,
}: {
  datasetRows: DatasetRowsState<DatasetRow>;
  name: string; // the dataset's words (DatasetList)
  noun: string;
  // A row waits for the focus, because it was on "Load more" or "Try again" when the
  // page started loading. If the page fails instead, the new "Try again" takes it.
  focusWaiting: boolean;
  onLoad: () => void;
  ref: Ref<HTMLDivElement>;
}) {
  const { rows, nextPage } = datasetRows;
  const retryRef = useTakeFocus(focusWaiting && nextPage.status === "error");
  let content: ReactNode = null;
  if (nextPage.status === "error") {
    content = (
      // Wraps at the reading width, so the message stays readable across the popup's width
      // (§2 error messages, #12 readable line length).
      <Box maw={READING_WIDTH}>
        <ErrorMessage size="sm" onRetry={onLoad} retryRef={retryRef}>
          {rows.length === 0 ? `The ${name}` : `More ${name}`} could not be
          loaded. {failureHint(nextPage.error)}
        </ErrorMessage>
      </Box>
    );
  } else if (nextPage.status === "loading") {
    if (rows.length > 0) {
      content = (
        <Text size="sm" c="dimmed">
          Loading more {noun}s …
        </Text>
      );
    }
  } else if (hasMoreRows(datasetRows)) {
    content = (
      <Button variant="default" size="xs" onClick={onLoad}>
        Load more {noun}s
      </Button>
    );
  }
  if (content === null) return null;
  // The table cells' spacing, under a line, so it reads as the list's end.
  return (
    <Box
      ref={ref}
      px={TABLE_SPACING.horizontal}
      py={TABLE_SPACING.vertical}
      style={{ borderTop: HAIRLINE }}
    >
      {content}
    </Box>
  );
}

interface DatasetRunsProps<T extends DatasetRow> {
  dataset: DatasetList<T>;
  onImported: () => void; // a run was stored, so the run library loads again
}

// The import popup's first tab: one dataset as one list that scrolls, with an Import button
// per row. Only the rows in view are rendered (§4 long lists), and the next page loads as the
// reader nears the end. The loaded rows are kept outside the popup (datasetRunsStore.ts).
// Give it a key per dataset, so a switch to another starts with its own scroll and focus.
export function DatasetRuns<T extends DatasetRow>({
  dataset,
  onImported,
}: DatasetRunsProps<T>) {
  const { store, name, noun, mainHeader } = dataset;
  const datasetRows = store.useRows();
  const { rows: runs, nextPage, imports } = datasetRows;
  const hasMore = hasMoreRows(datasetRows);
  const rowCount = getRowCount(datasetRows);
  // The row imported last, whose "Open" takes the focus.
  const [lastImported, setLastImported] = useState<number | null>(null);
  // Told to screen readers: an import started or finished (§1 live updates).
  const [announcement, setAnnouncement] = useState("");
  // The run that takes the focus when its page arrives (index in runs): the first new run, when
  // the focus was on "Load more runs" or "Try again", which are gone while the page loads.
  const [pendingFocusIndex, setPendingFocusIndex] = useState<number | null>(
    null,
  );
  // The run whose row holds the keyboard focus (index in runs). It stays rendered while it is
  // scrolled out of view, because the focus would fall back to the page if it went (§1
  // keyboard).
  const focusedIndex = useRef<number | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const listEndRef = useRef<HTMLDivElement>(null);
  // The sticky header's measured height. The list keeps that much room at its top, and the
  // focus ring's, when it scrolls a focused control into view, so the header never covers the
  // control or its focus outline (§1 keyboard). The header's bottom line is drawn inside the
  // header (an inset shadow), so the measured height includes it. The browser's scroll to the
  // control can fall short by a pixel or two (FOCUS_SCROLL_ROUNDING).
  const { ref: headerRef, height: headerHeight } =
    useElementSize<HTMLTableSectionElement>();

  // The rows in view and the overscan, and also the focused row and the one waiting for the
  // focus, wherever they are.
  const rangeExtractor = useCallback(
    (range: Range) => {
      const indexes = defaultRangeExtractor(range);
      for (const index of [focusedIndex.current, pendingFocusIndex]) {
        if (index !== null && index < range.count && !indexes.includes(index)) {
          indexes.push(index);
        }
      }
      return indexes.sort((a, b) => a - b);
    },
    [pendingFocusIndex],
  );

  // The same function until the runs change, because the virtualizer works out every row's
  // place again whenever it gets a new one (§4 long lists).
  const getItemKey = useCallback((index: number) => runs[index].row, [runs]);

  const virtualizer = useVirtualizer({
    count: runs.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => DATASET_ROW_ESTIMATE,
    overscan: OVERSCAN,
    getItemKey,
    rangeExtractor,
    // React 19 warns about flushSync during rendering; a frame later is fine for a list.
    useFlushSync: false,
  });
  const items = virtualizer.getVirtualItems();
  const lastVisible = virtualizer.range?.endIndex ?? -1;

  // Before the browser paints, so "Load more runs" doesn't flash up for a frame before the
  // page it would load starts loading. Also loads the first page. After an error, only "Try
  // again" loads.
  useLayoutEffect(() => {
    if (
      nextPage.status === "idle" &&
      hasMore &&
      lastVisible >= runs.length - LOAD_AHEAD
    ) {
      loadMore();
    }
  }, [nextPage.status, hasMore, lastVisible, runs.length]);

  // The first new run has arrived and its row has taken the focus (a row's effects run before
  // this one), or the reader had moved on. Either way no row waits for the focus any more.
  useEffect(() => {
    if (pendingFocusIndex !== null && pendingFocusIndex < runs.length) {
      setPendingFocusIndex(null);
    }
  }, [pendingFocusIndex, runs.length]);

  // Loads the next page, from the end of the list or as the reader nears it. A keyboard
  // reader who moves to "Load more runs" also scrolls the list to its end, so the page may
  // start loading on its own while the button has the focus. Either way the button gives way
  // to "Loading more runs …", so the first new run takes the focus when it arrives (§1
  // keyboard).
  function loadMore() {
    if (listEndRef.current?.contains(document.activeElement)) {
      setPendingFocusIndex(runs.length);
    }
    void store.loadNextPage();
  }

  async function handleImport(run: T) {
    const label = `${noun} ${rowNumber(run)}`;
    setAnnouncement(`Importing ${label} …`);
    const result = await store.importRow(run.row);
    if (result.status === "imported") {
      // The row now shows "Imported" and its "Open" link.
      setLastImported(run.row);
      setAnnouncement(`${capitalize(label)} imported`);
      onImported();
    } else {
      // The row shows the error and what to do but doesn't announce it, so this says both
      // (§2 error messages).
      setAnnouncement(
        `${capitalize(label)} could not be imported. ${failureHint(result.error)}`,
      );
    }
  }

  // The rendered rows in order, with a spacer row for each stretch of rows that isn't.
  const rows: ReactNode[] = [];
  let renderedEnd = 0; // where the rows so far end, in px from the top of the table's body
  for (const item of items) {
    if (item.start > renderedEnd) {
      rows.push(
        <SpacerRow
          key={`spacer-${item.index}`}
          height={item.start - renderedEnd}
        />,
      );
    }
    const run = runs[item.index];
    rows.push(
      <DatasetRowView
        key={item.key}
        dataset={dataset}
        row={run}
        index={item.index}
        rowImport={imports[run.row]}
        takeFocus={item.index === pendingFocusIndex || run.row === lastImported}
        measureRef={virtualizer.measureElement}
        onImport={handleImport}
      />,
    );
    renderedEnd = item.end;
  }
  const totalSize = virtualizer.getTotalSize();
  if (totalSize > renderedEnd) {
    rows.push(<SpacerRow key="spacer-end" height={totalSize - renderedEnd} />);
  }

  return (
    <Stack gap="sm" className={phoneFill.fill}>
      <VisuallyHidden role="status">{announcement}</VisuallyHidden>
      <StatusLine>{describeRows(datasetRows, dataset)}</StatusLine>

      {/* The region draws the list's focus ring (DatasetRuns.module.css, §1 keyboard). */}
      <RunRegion className={`${phoneFill.fill} ${classes.region}`}>
        {/* Focusable and named, so the keyboard can scroll it and screen readers say what
            it is (§1 keyboard). Busy while a page loads, the first one too (§1 live
            updates): only the list, so the status line and the import announcements above
            it aren't held back while pages load on their own. */}
        <Box
          ref={scrollRef}
          className={classes.list}
          style={{
            scrollPaddingTop: `calc(${headerHeight}px + ${FOCUS_RING_ROOM} + ${FOCUS_SCROLL_ROUNDING})`,
          }}
          tabIndex={0}
          role="region"
          aria-label={capitalize(name)}
          aria-busy={nextPage.status === "loading"}
        >
          {/* The header stays in view while the runs scroll under it. Screen readers get
              the whole dataset's row count, -1 while it isn't known (SWE-chat), and each
              rendered row's place in it. Spacing, lines and the header's colours come from
              the theme (theme.ts). */}
          <Table
            stickyHeader
            aria-rowcount={rowCount === null ? -1 : rowCount + 1}
          >
            <Table.Thead ref={headerRef}>
              <Table.Tr aria-rowindex={1}>
                <Table.Th>{mainHeader}</Table.Th>
                {/* Below the sm breakpoint the result moves under the task, so the task gets
                    the width (as the run library's date). The Box holds the column as wide as
                    the widest result, so it doesn't change as rows scroll in (§4 CLS). */}
                <Table.Th visibleFrom="sm" style={NOWRAP}>
                  <Box miw={RESULT_COLUMN_WIDTH}>Result</Box>
                </Table.Th>
                {/* The buttons say what the column holds; screen readers get a header too. The
                    Box holds the column as wide as its widest content, so the columns don't
                    shift as rows scroll in (§4 CLS). */}
                <Table.Th>
                  <Box miw={IMPORT_COLUMN_WIDTH}>
                    <VisuallyHidden>Import</VisuallyHidden>
                  </Box>
                </Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody
              onFocus={(event) => {
                const row = event.target.closest("tr");
                focusedIndex.current = row
                  ? virtualizer.indexFromElement(row)
                  : null;
              }}
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) {
                  focusedIndex.current = null;
                }
              }}
            >
              {rows}
            </Table.Tbody>
          </Table>
          <ListEnd
            ref={listEndRef}
            datasetRows={datasetRows}
            name={name}
            noun={noun}
            focusWaiting={pendingFocusIndex !== null}
            onLoad={loadMore}
          />
        </Box>
      </RunRegion>
    </Stack>
  );
}
