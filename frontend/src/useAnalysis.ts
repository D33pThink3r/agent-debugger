import { useCallback, useEffect, useRef, useState } from "react";
import {
  errorDetail,
  getRunAnalysis,
  getRunPhases,
  isNoReference,
  isNotLoggedIn,
  startRunAnalysis,
  startRunPhases,
  type RunAnalysis,
  type RunPhases,
} from "./api";
import {
  getAnalysisView,
  hasPhases,
  isAnalysisRunning,
  type AnalysisView,
} from "./analysisView";
import { useLoginState } from "./loginStore";

// How long to wait between two answers while an analysis or a phase search runs, in ms. The
// progress moves about once a second while the model writes, so a shorter wait would ask for the
// same step again.
export const ANALYSIS_POLL_MS = 2000;

// How often the elapsed time moves while an analysis runs, in ms.
const TICK_MS = 1000;

// The reasons shown when a request failed and the backend sent no detail.
const LOAD_FAILED =
  "The analysis could not be loaded. Check the connection and try again";
const START_FAILED =
  "The analysis could not be started. Check the connection and try again";

export interface AnalysisState {
  view: AnalysisView; // what the analysis panel shows
  answer: RunAnalysis | null; // the analysis as last seen
  phases: RunPhases | null; // the phases as last seen, for the off-track link's label
  analyse: () => void; // the Analyse run / Analyse again button
  retry: () => void; // after a failure: try again
  syncPhases: (answer: RunPhases | null) => void; // the graph page passes its own phases answers here
}

// What the hook holds for one run. It is replaced when the run changes, so a run's analysis
// never shows for another run.
interface Snapshot {
  runId: number;
  analysis: RunAnalysis | null;
  phases: RunPhases | null;
  noReference: boolean; // the analysis GET answered 404: the run has no reference fix
  requestError: string | null;
  chained: boolean; // the person pressed Analyse run with no phases: phases first, then the analysis
  starting: boolean; // the analysis POST was sent and its answer hasn't come back yet
}

function freshSnapshot(runId: number): Snapshot {
  return {
    runId,
    analysis: null,
    phases: null,
    noReference: false,
    requestError: null,
    chained: false,
    starting: false,
  };
}

// The analysis of a run: the GETs on mount, the analysis started by the person (after the phases
// are found, if there are none yet), and polling while something runs.
export function useAnalysis(runId: number): AnalysisState {
  const login = useLoginState();
  const [saved, setSaved] = useState(() => freshSnapshot(runId));
  // Until the new run's first answer, the state of the previous run is not shown.
  const snapshot = saved.runId === runId ? saved : freshSnapshot(runId);
  const { analysis, phases, noReference, requestError, chained, starting } =
    snapshot;
  // The time the elapsed counter shows. It moves while an analysis runs.
  const [now, setNow] = useState(() => Date.now());
  // Bumped when the run changes or the component unmounts, so an answer to an earlier request
  // is dropped.
  const epoch = useRef(0);
  // Whether this run's analysis has been started after its phases were found, so it starts once.
  const chainSent = useRef(false);

  const patch = useCallback(
    (run: number, change: Partial<Omit<Snapshot, "runId">>) => {
      setSaved((current) => ({
        ...(current.runId === run ? current : freshSnapshot(run)),
        ...change,
      }));
    },
    [],
  );

  // GET the analysis of this run. A 404 means the run has no reference fix.
  const loadAnalysis = useCallback(() => {
    const mine = epoch.current;
    getRunAnalysis(runId).then(
      (result) => {
        if (mine !== epoch.current) return;
        patch(runId, { analysis: result, noReference: false });
      },
      (error: unknown) => {
        if (mine !== epoch.current) return;
        if (isNoReference(error)) {
          patch(runId, { noReference: true });
          return;
        }
        patch(runId, { requestError: errorDetail(error) || LOAD_FAILED });
      },
    );
  }, [runId, patch]);

  // GET the phases of this run.
  const loadPhases = useCallback(() => {
    const mine = epoch.current;
    getRunPhases(runId).then(
      (result) => {
        if (mine !== epoch.current) return;
        patch(runId, { phases: result });
      },
      (error: unknown) => {
        if (mine !== epoch.current) return;
        patch(runId, { requestError: errorDetail(error) || LOAD_FAILED });
      },
    );
  }, [runId, patch]);

  // POST the analysis of this run. Needs phases, so it is only sent once they are stored.
  const startAnalysis = useCallback(() => {
    const mine = epoch.current;
    patch(runId, { starting: true });
    startRunAnalysis(runId).then(
      (result) => {
        if (mine !== epoch.current) return;
        patch(runId, { analysis: result, starting: false, requestError: null });
      },
      (error: unknown) => {
        if (mine !== epoch.current) return;
        // A 401: the login store shows logged out, so no error is shown here.
        if (isNotLoggedIn(error)) {
          patch(runId, { starting: false });
          return;
        }
        patch(runId, {
          requestError: errorDetail(error) || START_FAILED,
          starting: false,
        });
      },
    );
  }, [runId, patch]);

  // A new run: start over. The cleanup of the previous run drops its late answers.
  useEffect(() => {
    chainSent.current = false;
    loadAnalysis();
    loadPhases();
    return () => {
      epoch.current++;
    };
  }, [runId, loadAnalysis, loadPhases]);

  // The Analyse run button. The stored phases may be stale, so they are read again first. With
  // no phases, the phase search starts; the chain effect starts the analysis once they are found.
  const analyse = useCallback(() => {
    const mine = epoch.current;
    patch(runId, { requestError: null, chained: false, starting: false });
    chainSent.current = false;
    const fail = (error: unknown) => {
      if (mine !== epoch.current) return;
      // A 401: the login store shows logged out, so no error is shown here.
      if (isNotLoggedIn(error)) {
        patch(runId, { chained: false, starting: false });
        return;
      }
      patch(runId, {
        requestError: errorDetail(error) || START_FAILED,
        chained: false,
      });
    };
    getRunPhases(runId).then((result) => {
      if (mine !== epoch.current) return;
      patch(runId, { phases: result });
      if (hasPhases(result)) {
        startAnalysis();
        return;
      }
      patch(runId, { chained: true });
      startRunPhases(runId).then((started) => {
        if (mine !== epoch.current) return;
        patch(runId, { phases: started });
      }, fail);
    }, fail);
  }, [runId, patch, startAnalysis]);

  // Starts the analysis once the phases of a chained analyse are found.
  useEffect(() => {
    if (
      !chained ||
      !hasPhases(phases) ||
      starting ||
      isAnalysisRunning(analysis) ||
      chainSent.current
    ) {
      return;
    }
    chainSent.current = true;
    startAnalysis();
  }, [chained, phases, starting, analysis, startAnalysis]);

  // Poll with a timeout after each answer, while the analysis runs.
  useEffect(() => {
    if (!isAnalysisRunning(analysis)) return;
    const timer = window.setTimeout(loadAnalysis, ANALYSIS_POLL_MS);
    return () => window.clearTimeout(timer);
  }, [analysis, loadAnalysis]);

  // Poll the phases while the phase search runs before a chained analysis.
  useEffect(() => {
    if (!chained || hasPhases(phases) || phases?.status !== "running") return;
    const timer = window.setTimeout(loadPhases, ANALYSIS_POLL_MS);
    return () => window.clearTimeout(timer);
  }, [chained, phases, loadPhases]);

  // The elapsed time moves once a second while an analysis runs or is being started. It is read
  // at once when that starts, so the first second doesn't show a stale time.
  const busy = starting || isAnalysisRunning(analysis);
  useEffect(() => {
    if (!busy) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(timer);
  }, [busy]);

  // A visitor who isn't logged in can't POST, so a retry reads the answers instead. Logged in,
  // the retry starts the analysis as the button does.
  const retry = useCallback(() => {
    if (login === "logged-in") {
      analyse();
      return;
    }
    patch(runId, { requestError: null });
    loadAnalysis();
    loadPhases();
  }, [login, runId, patch, analyse, loadAnalysis, loadPhases]);

  // The graph page has its own phases answers; the panel uses the newest of them.
  const syncPhases = useCallback(
    (answer: RunPhases | null) => {
      if (answer !== null) patch(runId, { phases: answer });
    },
    [runId, patch],
  );

  const view = getAnalysisView({
    analysis,
    phases,
    noReference,
    requestError,
    login,
    chained,
    starting,
    now,
  });
  return { view, answer: analysis, phases, analyse, retry, syncPhases };
}
