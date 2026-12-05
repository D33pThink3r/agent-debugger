// The import popup's dataset lists, kept for the whole visit: the rows loaded so far, the next
// page's state, and the imports made in the popup. They outlive the popup and the run
// library, so closing and opening the popup again, or scrolling back up, never asks for a
// page twice (#45). Each dataset has its own store (createDatasetStore), and components read
// one with its useRows.
import { useSyncExternalStore } from "react";
import {
  importNebiusRun,
  importSweChatSession,
  listDatasetRuns,
  listSweChatSessions,
  type DatasetRun,
  type SweChatSession,
} from "./api";

// Rows per page. The backend allows up to MAX_DATASET_PAGE (backend/main.py) and keeps each
// page it got from Hugging Face by its offset and limit, so every request asks for one whole
// page at a multiple of this.
const DATASET_PAGE_SIZE = 20;

// What every dataset's row has: its place in the dataset, and the stored run if it was
// imported before.
export interface DatasetRow {
  row: number; // the dataset row, counted from 0
  run_id: number | null; // the stored run if this row was imported, else null
}

// One page of the rows a dataset's list holds, and how many it holds: every row of nebius,
// only the importable sessions of SWE-chat.
export interface RowPage<T> {
  total: number;
  rows: T[];
}

// A row's import in the popup, with the stored run's id once it is imported. A row imported
// before has a run_id from the backend instead.
export type RowImport =
  | { status: "importing" }
  | { status: "imported"; runId: number }
  | { status: "error"; error: unknown };

// The next page: none on its way, on its way, or it failed (and loads only on "Try again").
export type NextPage =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; error: unknown };

export interface DatasetRowsState<T> {
  rows: T[]; // in dataset order, from the list's first row
  total: number | null; // how many rows the list holds (RowPage); null until the first page
  nextOffset: number; // where the next page starts, counted in the list's rows
  nextPage: NextPage;
  imports: Readonly<Record<number, RowImport>>; // by dataset row
}

// How a row's import ended: imported, or failed with its error.
export type ImportResult = Exclude<RowImport, { status: "importing" }>;

export interface DatasetStore<T extends DatasetRow> {
  useRows: () => DatasetRowsState<T>;
  // Loads the next page and adds its rows. Does nothing while a page is on its way, so only
  // one request is ever open, or when every row is loaded.
  loadNextPage: () => Promise<void>;
  // Imports one row and keeps the stored run's id, so the row shows "Imported" and "Open"
  // from then on, also after the popup is opened again. Returns how it ended, so the caller
  // can say so (with the error's hint when it failed).
  importRow: (row: number) => Promise<ImportResult>;
}

// The dataset has rows that aren't loaded yet; before the first page, it may.
export function hasMoreRows({
  total,
  nextOffset,
}: Pick<DatasetRowsState<unknown>, "total" | "nextOffset">): boolean {
  return total === null || nextOffset < total;
}

// A store for one dataset: fetchPage gets a page of its rows, importRun stores one as a run
// and returns the run's id.
export function createDatasetStore<T extends DatasetRow>(
  fetchPage: (offset: number, limit: number) => Promise<RowPage<T>>,
  importRun: (row: number) => Promise<number>,
): DatasetStore<T> {
  let state: DatasetRowsState<T> = {
    rows: [],
    total: null,
    nextOffset: 0,
    nextPage: { status: "idle" },
    imports: {},
  };
  const listeners = new Set<() => void>();

  // A new state object on every change, so useSyncExternalStore sees it changed.
  function update(changes: Partial<DatasetRowsState<T>>) {
    state = { ...state, ...changes };
    for (const listener of listeners) listener();
  }

  function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function setRowImport(row: number, rowImport: RowImport) {
    update({ imports: { ...state.imports, [row]: rowImport } });
  }

  return {
    useRows: () => useSyncExternalStore(subscribe, () => state),

    async loadNextPage() {
      if (state.nextPage.status === "loading" || !hasMoreRows(state)) return;
      const offset = state.nextOffset;
      update({ nextPage: { status: "loading" } });
      try {
        const page = await fetchPage(offset, DATASET_PAGE_SIZE);
        update({
          rows: [...state.rows, ...page.rows],
          total: page.total,
          nextOffset: offset + DATASET_PAGE_SIZE,
          nextPage: { status: "idle" },
        });
      } catch (error) {
        update({ nextPage: { status: "error", error } });
      }
    },

    async importRow(row) {
      setRowImport(row, { status: "importing" });
      let result: ImportResult;
      try {
        result = { status: "imported", runId: await importRun(row) };
      } catch (error) {
        result = { status: "error", error };
      }
      setRowImport(row, result);
      return result;
    },
  };
}

// The nebius dataset's runs.
export const nebiusStore = createDatasetStore<DatasetRun>(
  async (offset, limit) => {
    const page = await listDatasetRuns(offset, limit);
    return { total: page.total, rows: page.runs };
  },
  importNebiusRun,
);

// SWE-chat's sessions.
export const sweChatStore = createDatasetStore<SweChatSession>(
  async (offset, limit) => {
    const page = await listSweChatSessions(offset, limit);
    return { total: page.total, rows: page.sessions };
  },
  importSweChatSession,
);
