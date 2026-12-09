import { useCallback, useEffect, useRef, useState } from "react";
import {
  errorDetail,
  getRunPhases,
  isNotLoggedIn,
  startRunPhases,
  type RunPhases,
} from "./api";
import { useLoginState } from "./loginStore";
import {
  getPhasesView,
  isSearchRunning,
  shouldStartSearch,
  type PhasesView,
} from "./phasesView";

// How long to wait between two answers while a search runs, in ms. The progress moves about
// once a second while the model writes, so a shorter wait would ask for the same step again.
export const PHASES_POLL_MS = 2000;

// The reason shown when a request failed and the backend sent no detail.
const LOAD_FAILED =
  "The phases could not be loaded. Check the connection and try again";

export interface PhasesState {
  view: PhasesView; // what the graph page shows for the phases
  answer: RunPhases | null; // the last answer
  cancel: () => void; // stop waiting (the search keeps running on the server; see issue #59's note)
  showProgress: () => void; // after cancel: wait again (POST, which answers the running search)
  retry: () => void; // after a failure: POST again
  findAgain: () => void; // logged in: start a new search (POST), or the first one without autoStart
}

// What the hook holds for one run. It is replaced when the run changes, so a run's phases never
// show for another run.
interface Snapshot {
  runId: number;
  answer: RunPhases | null;
  requestError: string | null;
  stopped: boolean; // the person pressed Cancel while waiting
}

function freshSnapshot(runId: number): Snapshot {
  return { runId, answer: null, requestError: null, stopped: false };
}

// The phases of a run: the GET on mount, the search started once when logged in, and polling
// while a search runs. With autoStart false, a search starts only when the person asks
// (findAgain): the comparison (#63) has a button for it, so opening two runs doesn't use up the
// AI's rate limit.
export function usePhases(
  runId: number,
  { autoStart = true }: { autoStart?: boolean } = {},
): PhasesState {
  const login = useLoginState();
  const [saved, setSaved] = useState(() => freshSnapshot(runId));
  // Until the new run's first answer, the state of the previous run is not shown.
  const snapshot = saved.runId === runId ? saved : freshSnapshot(runId);
  const { answer, requestError, stopped } = snapshot;
  // Bumped when the run changes or the component unmounts, so an answer to an earlier request
  // is dropped.
  const epoch = useRef(0);
  // Whether this run's search has been started, so the page starts it only once.
  const started = useRef(false);

  const patch = useCallback(
    (run: number, change: Partial<Omit<Snapshot, "runId">>) => {
      setSaved((current) => ({
        ...(current.runId === run ? current : freshSnapshot(run)),
        ...change,
      }));
    },
    [],
  );

  // Sends the GET (search false) or the POST (search true) for this run.
  const send = useCallback(
    (search: boolean) => {
      const mine = epoch.current;
      const request = search ? startRunPhases(runId) : getRunPhases(runId);
      request.then(
        (result) => {
          if (mine !== epoch.current) return;
          patch(runId, { answer: result, requestError: null });
        },
        (error: unknown) => {
          if (mine !== epoch.current) return;
          // A 401 on the POST: the api module tells the login store, which shows logged out.
          // Starting again is allowed once the person logs in.
          if (search && isNotLoggedIn(error)) {
            started.current = false;
            return;
          }
          patch(runId, { requestError: errorDetail(error) || LOAD_FAILED });
        },
      );
    },
    [runId, patch],
  );

  // A new run: start over. The cleanup of the previous run drops its late answers.
  useEffect(() => {
    started.current = false;
    send(false);
    return () => {
      epoch.current++;
    };
  }, [runId, send]);

  // Start the search once, when logged in and no search has run for this run.
  useEffect(() => {
    if (
      !autoStart ||
      !shouldStartSearch(
        { answer, requestError, login, stopped },
        started.current,
      )
    ) {
      return;
    }
    started.current = true;
    send(true);
  }, [autoStart, answer, requestError, login, stopped, send]);

  // Poll with a timeout after each answer, while the search runs and the person waits.
  useEffect(() => {
    if (!isSearchRunning(answer) || stopped) return;
    const timer = window.setTimeout(() => send(false), PHASES_POLL_MS);
    return () => window.clearTimeout(timer);
  }, [answer, stopped, send]);

  const cancel = useCallback(() => {
    patch(runId, { stopped: true });
  }, [runId, patch]);

  // A visitor who isn't logged in can't POST, so a retry reads the phases instead. The start
  // effect still POSTs after that GET, if it finds no phases stored and the visitor is logged in.
  const retry = useCallback(() => {
    patch(runId, { requestError: null, stopped: false });
    send(login === "logged-in");
  }, [runId, login, patch, send]);

  // Only offered when logged in, so it POSTs.
  const findAgain = useCallback(() => {
    patch(runId, { requestError: null, stopped: false });
    send(true);
  }, [runId, patch, send]);

  const showProgress = useCallback(() => {
    patch(runId, { stopped: false });
    send(true);
  }, [runId, patch, send]);

  const view = getPhasesView({ answer, requestError, login, stopped });
  return { view, answer, cancel, showProgress, retry, findAgain };
}
