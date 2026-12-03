// The import popup's dataset runs, kept for the whole visit: the runs loaded so far, the next
// page's state, and the imports made in the popup. They outlive the popup and the run
// library, so closing and opening the popup again, or scrolling back up, never asks for a
// page twice (#45). Components read them with useDatasetRuns.
import { useSyncExternalStore } from "react";
import { importNebiusRun, listDatasetRuns, type DatasetRun } from "./api";

// Dataset runs per page. The backend allows up to MAX_DATASET_PAGE (backend/main.py) and
// keeps each page it got from Hugging Face by its offset and limit, so every request asks for
// one whole page at a multiple of this.
const DATASET_PAGE_SIZE = 20;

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

export interface DatasetRunsState {
  runs: DatasetRun[]; // in dataset order, from row 0
  total: number | null; // how many runs the dataset has; null until the first page arrives
  nextOffset: number; // where the next page starts
  nextPage: NextPage;
  imports: Readonly<Record<number, RowImport>>; // by dataset row
}

let state: DatasetRunsState = {
  runs: [],
  total: null,
  nextOffset: 0,
  nextPage: { status: "idle" },
  imports: {},
};
const listeners = new Set<() => void>();

// A new state object on every change, so useSyncExternalStore sees it changed.
function update(changes: Partial<DatasetRunsState>) {
  state = { ...state, ...changes };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useDatasetRuns(): DatasetRunsState {
  return useSyncExternalStore(subscribe, () => state);
}

// The dataset has runs that aren't loaded yet; before the first page, it may.
export function hasMoreRuns({ total, nextOffset }: DatasetRunsState): boolean {
  return total === null || nextOffset < total;
}

// Loads the next page and adds its runs. Does nothing while a page is on its way, so only one
// request is ever open, or when every run is loaded.
export async function loadNextPage(): Promise<void> {
  if (state.nextPage.status === "loading" || !hasMoreRuns(state)) return;
  const offset = state.nextOffset;
  update({ nextPage: { status: "loading" } });
  try {
    const page = await listDatasetRuns(offset, DATASET_PAGE_SIZE);
    update({
      runs: [...state.runs, ...page.runs],
      total: page.total,
      nextOffset: offset + DATASET_PAGE_SIZE,
      nextPage: { status: "idle" },
    });
  } catch (error) {
    update({ nextPage: { status: "error", error } });
  }
}

function setRowImport(row: number, rowImport: RowImport) {
  update({ imports: { ...state.imports, [row]: rowImport } });
}

// How a row's import ended: imported, or failed with its error.
export type ImportResult = Exclude<RowImport, { status: "importing" }>;

// Imports one dataset run and keeps the stored run's id, so its row shows "Imported" and
// "Open" from then on, also after the popup is opened again. Returns how it ended, so the
// caller can say so (with the error's hint when it failed).
export async function importDatasetRun(row: number): Promise<ImportResult> {
  setRowImport(row, { status: "importing" });
  let result: ImportResult;
  try {
    result = { status: "imported", runId: await importNebiusRun(row) };
  } catch (error) {
    result = { status: "error", error };
  }
  setRowImport(row, result);
  return result;
}
