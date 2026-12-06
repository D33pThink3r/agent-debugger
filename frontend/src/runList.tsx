import { createContext, useContext, useState, type ReactNode } from "react";
import { listRuns, type RunSummary } from "./api";
import { useLoad, type LoadState } from "./hooks";

interface RunList {
  state: LoadState<RunSummary[]>;
  // The runs once they are here; empty while they load or after an error.
  runs: RunSummary[];
  reload: () => void; // "Try again": shows "loading" at once
  // Loads the list again in the background, so what is shown stays until the new list
  // replaces it, such as after an import.
  refresh: () => void;
}

const RunListContext = createContext<RunList | null>(null);

// The one list of runs the app loads (GET /api/runs), shared by the run sidebar, the run
// library and the comparison page (#20), so a page that shows two of them asks once, and an
// import in the run library updates the sidebar too.
export function RunListProvider({ children }: { children: ReactNode }) {
  const [version, setVersion] = useState(0);
  const { state, reload } = useLoad(listRuns, [version]);
  const value: RunList = {
    state,
    runs: state.status === "ready" ? state.data : [],
    reload,
    refresh: () => setVersion((v) => v + 1),
  };
  return (
    <RunListContext.Provider value={value}>{children}</RunListContext.Provider>
  );
}

export function useRunList(): RunList {
  const list = useContext(RunListContext);
  if (list === null) throw new Error("useRunList needs a RunListProvider.");
  return list;
}

// Whether the list is here and lacks one of these runs: a page for it is "Page not found".
export function hasMissingRun(
  { state, runs }: RunList,
  ids: number[],
): boolean {
  return (
    state.status === "ready" &&
    ids.some((id) => !runs.some((run) => run.id === id))
  );
}
