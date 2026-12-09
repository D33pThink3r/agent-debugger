import { describe, expect, it } from "vitest";
import type { Phase, RunPhases } from "../src/api";
import {
  getPhasesView,
  getProgressText,
  isSearchRunning,
  type PhasesInput,
  shouldStartSearch,
} from "../src/phasesView";

// A RunPhases answer with every field filled. Pass only what a test changes.
function answer(overrides: Partial<RunPhases> = {}): RunPhases {
  return {
    status: null,
    answer_state: null,
    progress: 0,
    step_count: 155,
    model: null,
    error: null,
    error_status: null,
    started_at: null,
    finished_at: null,
    phases: null,
    clusters: null,
    returns: null,
    loops: null,
    ...overrides,
  };
}

const PHASE: Phase = {
  kind: "explore",
  first_step: 1,
  last_step: 3,
  summary: "Read the failing test",
  files: ["src/memset.c"],
  concern: null,
  returns_to: null,
  loop: false,
  loop_reason: null,
};

const PHASES: Phase[] = [PHASE];

function input(overrides: Partial<PhasesInput> = {}): PhasesInput {
  return {
    answer: null,
    requestError: null,
    login: "logged-in",
    stopped: false,
    confirmed: true,
    ...overrides,
  };
}

describe("getPhasesView", () => {
  // Rule 1: phases stored, so the page shows them, whatever the search does.
  it("shows the phases with no status line when no search runs", () => {
    const view = getPhasesView(
      input({ answer: answer({ status: "done", phases: PHASES }) }),
    );
    expect(view).toEqual({ kind: "done", status: null });
  });

  it("shows the progress of a rerun with old phases", () => {
    const view = getPhasesView(
      input({
        answer: answer({
          status: "running",
          answer_state: "writing",
          progress: 3,
          step_count: 13,
          phases: PHASES,
        }),
      }),
    );
    expect(view).toEqual({
      kind: "done",
      status: "Finding phases again … step 3 of 13",
    });
  });

  it("shows the reason when a rerun with old phases failed", () => {
    const view = getPhasesView(
      input({
        answer: answer({
          status: "failed",
          error: "Swiss AI timed out",
          phases: PHASES,
        }),
      }),
    );
    expect(view).toEqual({
      kind: "done",
      status: "Finding phases again failed: Swiss AI timed out",
    });
  });

  it("says no reason was given when a failed rerun has no error", () => {
    const view = getPhasesView(
      input({
        answer: answer({ status: "failed", error: null, phases: PHASES }),
      }),
    );
    expect(view).toEqual({
      kind: "done",
      status: "Finding phases again failed: no reason given",
    });
  });

  it("shows stored phases with no rerun line while stopped", () => {
    const view = getPhasesView(
      input({
        answer: answer({
          status: "running",
          answer_state: "reading",
          phases: PHASES,
        }),
        stopped: true,
      }),
    );
    expect(view).toEqual({ kind: "done", status: null });
  });

  it("shows the request error next to old phases", () => {
    const view = getPhasesView(
      input({
        answer: answer({ status: "done", phases: PHASES }),
        requestError: "No connection to the server",
      }),
    );
    expect(view).toEqual({
      kind: "done",
      status: "No connection to the server",
    });
  });

  // Rule 2: no phases and the request failed.
  it("shows the request error when there are no phases", () => {
    const view = getPhasesView(
      input({
        answer: answer(),
        requestError: "Swiss AI is not configured",
      }),
    );
    expect(view).toEqual({
      kind: "failed",
      text: "Swiss AI is not configured",
    });
  });

  it("shows the request error before the first answer arrives", () => {
    const view = getPhasesView(
      input({ answer: null, requestError: "No connection to the server" }),
    );
    expect(view).toEqual({
      kind: "failed",
      text: "No connection to the server",
    });
  });

  // Rule 3: no answer yet, or the login is still being checked.
  it("shows loading before the first answer", () => {
    const view = getPhasesView(input({ answer: null }));
    expect(view).toEqual({ kind: "loading", text: "Loading phases …" });
  });

  it("shows loading while the login is checked, with no search started", () => {
    const view = getPhasesView(input({ answer: answer(), login: "checking" }));
    expect(view).toEqual({ kind: "loading", text: "Loading phases …" });
  });

  // Rule 4: no search has run and no phases are stored.
  it("logged out with no phases shows 'Log in to find phases'", () => {
    const view = getPhasesView(
      input({ answer: answer(), login: "logged-out" }),
    );
    expect(view).toEqual({
      kind: "logged-out",
      text: "Log in to find phases",
    });
  });

  it("logged in with no phases shows that the page is starting a search", () => {
    const view = getPhasesView(input({ answer: answer() }));
    expect(view).toEqual({ kind: "starting", text: "Finding phases …" });
  });

  // #64: the search never starts by itself; the page asks first.
  it("logged in with no phases, before the visitor said yes, waits for the question", () => {
    const view = getPhasesView(input({ answer: answer(), confirmed: false }));
    expect(view).toEqual({
      kind: "unstarted",
      text: "This run has no phases yet",
    });
  });

  it("logged out with no phases still offers the login, not the question", () => {
    const view = getPhasesView(
      input({ answer: answer(), login: "logged-out", confirmed: false }),
    );
    expect(view.kind).toBe("logged-out");
  });

  // Rule 5: a search runs and there are no phases yet.
  it("shows the writing progress while waiting", () => {
    const view = getPhasesView(
      input({
        answer: answer({
          status: "running",
          answer_state: "writing",
          progress: 80,
          step_count: 155,
        }),
      }),
    );
    expect(view).toEqual({
      kind: "waiting",
      text: "Finding phases … step 80 of 155",
    });
  });

  it("shows the reading text while waiting before any output", () => {
    const view = getPhasesView(
      input({
        answer: answer({ status: "running", answer_state: "reading" }),
      }),
    );
    expect(view).toEqual({
      kind: "waiting",
      text: "Finding phases … the AI is reading the run",
    });
  });

  it("shows stopped when the person pressed Cancel while waiting", () => {
    const view = getPhasesView(
      input({
        answer: answer({
          status: "running",
          answer_state: "writing",
          progress: 80,
        }),
        stopped: true,
      }),
    );
    expect(view).toEqual({
      kind: "stopped",
      text: "Stopped waiting. The phases are still being found.",
    });
  });

  // Rule 6: the search failed and no phases exist.
  it("shows the search error when no phases exist", () => {
    const view = getPhasesView(
      input({ answer: answer({ status: "failed", error: "Model refused" }) }),
    );
    expect(view).toEqual({ kind: "failed", text: "Model refused" });
  });

  it("falls back to a generic text when a failed search has no error", () => {
    const view = getPhasesView(
      input({ answer: answer({ status: "failed", error: null }) }),
    );
    expect(view).toEqual({ kind: "failed", text: "Finding phases failed" });
  });

  // Rule 7: the answer says done but holds no phases.
  it("shows 'No phases were found' when done has no phases", () => {
    const view = getPhasesView(
      input({ answer: answer({ status: "done", phases: null }) }),
    );
    expect(view).toEqual({ kind: "failed", text: "No phases were found" });
  });
});

describe("getProgressText", () => {
  it("counts the steps while writing", () => {
    expect(
      getProgressText(
        answer({ answer_state: "writing", progress: 80, step_count: 155 }),
      ),
    ).toBe("Finding phases … step 80 of 155");
  });

  it("says the AI is reading while it has written nothing", () => {
    expect(getProgressText(answer({ answer_state: "reading" }))).toBe(
      "Finding phases … the AI is reading the run",
    );
  });

  it("says the AI is reading when the state is null", () => {
    expect(getProgressText(answer({ answer_state: null }))).toBe(
      "Finding phases … the AI is reading the run",
    );
  });
});

describe("shouldStartSearch", () => {
  it("is true for a logged-in person with no search and no phases", () => {
    expect(shouldStartSearch(input({ answer: answer() }), false)).toBe(true);
  });

  // #64: no search before the visitor clicked "Find phases"; one after.
  it("is false until the visitor said yes", () => {
    expect(
      shouldStartSearch(input({ answer: answer(), confirmed: false }), false),
    ).toBe(false);
    expect(
      shouldStartSearch(input({ answer: answer(), confirmed: true }), false),
    ).toBe(true);
  });

  // Logged out must never start one: no request to Swiss AI.
  it("logged out with no phases shows 'Log in to find phases' and shouldStartSearch is false", () => {
    const logged = input({ answer: answer(), login: "logged-out" });
    expect(getPhasesView(logged)).toEqual({
      kind: "logged-out",
      text: "Log in to find phases",
    });
    expect(shouldStartSearch(logged, false)).toBe(false);
  });

  it("is false while the login is still checked", () => {
    expect(
      shouldStartSearch(input({ answer: answer(), login: "checking" }), false),
    ).toBe(false);
  });

  it("is false before the first answer", () => {
    expect(shouldStartSearch(input({ answer: null }), false)).toBe(false);
  });

  it("is false when a search already runs", () => {
    expect(
      shouldStartSearch(
        input({ answer: answer({ status: "running" }) }),
        false,
      ),
    ).toBe(false);
  });

  it("is false when phases are already stored", () => {
    expect(
      shouldStartSearch(
        input({ answer: answer({ status: "done", phases: PHASES }) }),
        false,
      ),
    ).toBe(false);
  });

  it("is false when the request failed", () => {
    expect(
      shouldStartSearch(
        input({ answer: answer(), requestError: "No connection" }),
        false,
      ),
    ).toBe(false);
  });

  it("is false once the search was already started by the page", () => {
    expect(shouldStartSearch(input({ answer: answer() }), true)).toBe(false);
  });
});

describe("isSearchRunning", () => {
  it("is true while the status is running", () => {
    expect(isSearchRunning(answer({ status: "running" }))).toBe(true);
  });

  it("is false when the search is done or failed", () => {
    expect(isSearchRunning(answer({ status: "done" }))).toBe(false);
    expect(isSearchRunning(answer({ status: "failed" }))).toBe(false);
  });

  it("is false with no status or no answer", () => {
    expect(isSearchRunning(answer())).toBe(false);
    expect(isSearchRunning(null)).toBe(false);
  });
});
