import { useCallback, useEffect, useRef, useState } from "react";
import { canAskWhereToLook } from "./aenDetails";
import {
  ApiError,
  errorDetail,
  getStepHint,
  isNotLoggedIn,
  startStepHint,
  type RunStepHint,
  type Step,
  type StepHint,
} from "./api";
import { useLoginState } from "./loginStore";
import { LOGIN_ENDED_HINT, WHERE_TO_LOOK } from "./text";

// How often a running hint is read again, as the phases and the analysis are.
export const HINT_POLL_MS = 2000;
// The statuses the hint's messages tell apart, as backend/main.py sends them.
const RATE_LIMITED = 429;
const NOT_CONFIGURED = 503;

// What the card and Full content show for the centre step's hint (#65, Where to look
// decisions 5, 8 and 11).
export type HintView =
  | { kind: "none" } // the step can't be asked about: an edit, an Error, or short output
  | { kind: "loading" } // its stored hint is still being read
  | { kind: "ask" } // logged in, nothing stored: the button
  | { kind: "logged-out" } // logged out, nothing stored: the login link
  | { kind: "running" }
  | { kind: "done"; hint: StepHint }
  | { kind: "failed"; message: string; retry: boolean };

export interface HintState {
  view: HintView;
  ask: () => void; // the button
  // Try again: reads the stored hint again when reading it failed, else asks again.
  retry: () => void;
  // How many times the button has been pressed on this page. The card's box moves the focus
  // when it changes, so moving to a step whose ask is already running never does.
  presses: number;
}

// The latest GET or POST answer of one step, or the request's error, and which request it
// came from, so Try again repeats the one that failed.
interface Entry {
  answer: RunStepHint | null;
  requestError: unknown;
  from: "get" | "post";
}

// The words for a failure: the AI's rate limit and a missing key in our own words, else the
// backend's reason. Retrying can't help without a key.
function failure(
  status: number | null,
  detail: string | null,
): { message: string; retry: boolean } {
  if (status === RATE_LIMITED)
    return { message: WHERE_TO_LOOK.rateLimited, retry: true };
  if (status === NOT_CONFIGURED)
    return { message: WHERE_TO_LOOK.notConfigured, retry: false };
  return { message: detail ?? WHERE_TO_LOOK.notLoaded, retry: true };
}

function getView(entry: Entry | undefined, loggedIn: boolean | null): HintView {
  if (entry === undefined || loggedIn === null) return { kind: "loading" };
  const { answer, requestError } = entry;
  if (requestError !== null) {
    if (isNotLoggedIn(requestError))
      return { kind: "failed", message: LOGIN_ENDED_HINT, retry: false };
    const status =
      requestError instanceof ApiError ? requestError.status : null;
    return { kind: "failed", ...failure(status, errorDetail(requestError)) };
  }
  if (answer?.status === "running") return { kind: "running" };
  if (answer?.status === "done" && answer.hint)
    return { kind: "done", hint: answer.hint };
  if (answer?.status === "failed")
    return { kind: "failed", ...failure(answer.error_status, answer.error) };
  return loggedIn ? { kind: "ask" } : { kind: "logged-out" };
}

/**
 * The hint of a run's centre step: read when the step becomes the centre, read again every
 * HINT_POLL_MS while it runs, and asked for by `ask`. Answers are kept per step, so a step
 * asked about and left shows its state again on return. phasesFinishedAt is when the run's
 * phases were last found: a finished phase search deletes the run's hints (decision 5), so
 * they are read again then.
 */
export function useHint(
  runId: number,
  step: Step | null,
  phasesFinishedAt: string | null,
): HintState {
  const login = useLoginState();
  const loggedIn = login === "checking" ? null : login === "logged-in";
  const askable = step !== null && canAskWhereToLook(step);
  const position = step?.position ?? -1;
  const key = `${runId}:${position}:${phasesFinishedAt ?? ""}`;
  const [entries, setEntries] = useState<Map<string, Entry>>(() => new Map());
  const [presses, setPresses] = useState(0);
  // The key of the step on screen, so an answer for a step that is no longer the centre
  // updates its entry but starts no poll. Set after rendering, as React asks of refs.
  const current = useRef(key);
  useEffect(() => {
    current.current = key;
  }, [key]);

  const store = useCallback((at: string, entry: Entry) => {
    setEntries((previous) => new Map(previous).set(at, entry));
  }, []);

  const load = useCallback(
    (at: string) => {
      getStepHint(runId, position).then(
        (answer) =>
          setEntries((previous) => {
            // A first read that answers after the person pressed the button finds nothing
            // stored yet; it mustn't bring the button back over the ask, whether that is
            // still starting or has already failed.
            const before = previous.get(at);
            if (before?.from === "post" && answer.status === null)
              return previous;
            return new Map(previous).set(at, {
              answer,
              requestError: null,
              from: "get",
            });
          }),
        (requestError: unknown) =>
          store(at, { answer: null, requestError, from: "get" }),
      );
    },
    [runId, position, store],
  );

  // Read the stored hint when a step that can be asked about becomes the centre.
  useEffect(() => {
    if (askable) load(key);
  }, [askable, key, load]);

  const entry = askable ? entries.get(key) : undefined;
  const running = entry?.answer?.status === "running";

  // Read it again while it runs, so the answer shows when it is stored.
  useEffect(() => {
    if (!running) return;
    const timer = window.setTimeout(() => {
      if (current.current === key) load(key);
    }, HINT_POLL_MS);
    return () => window.clearTimeout(timer);
  }, [running, entry, key, load]);

  // Starts an ask: the button's and Try again's.
  const start = useCallback(() => {
    const at = key;
    store(at, {
      answer: { ...emptyAnswer, status: "running" },
      requestError: null,
      from: "post",
    });
    startStepHint(runId, position).then(
      (answer) => store(at, { answer, requestError: null, from: "post" }),
      (requestError: unknown) =>
        store(at, { answer: null, requestError, from: "post" }),
    );
  }, [key, runId, position, store]);

  // The button: an ask, counted, so the card's box takes the focus the button had.
  const ask = useCallback(() => {
    setPresses((count) => count + 1);
    start();
  }, [start]);

  const readFailed = entry?.from === "get" && entry.requestError !== null;
  const retry = useCallback(() => {
    if (readFailed) {
      setEntries((previous) => {
        const next = new Map(previous);
        next.delete(key);
        return next;
      });
      load(key);
    } else start();
  }, [readFailed, key, load, start]);

  return {
    view: askable ? getView(entry, loggedIn) : { kind: "none" },
    ask,
    retry,
    presses,
  };
}

const emptyAnswer: RunStepHint = {
  status: null,
  model: null,
  error: null,
  error_status: null,
  started_at: null,
  finished_at: null,
  hint: null,
};
