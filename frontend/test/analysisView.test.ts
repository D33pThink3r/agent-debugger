import { describe, expect, it } from "vitest";
import type { Analysis, Phase, RunAnalysis, RunPhases } from "../src/api";
import {
  type AnalysisInput,
  elapsedSince,
  formatElapsed,
  getAnalysisView,
  getOffTrack,
  hasPhases,
  isAnalysisRunning,
  NEEDS_PHASES_TEXT,
} from "../src/analysisView";

const STARTED = "2026-12-01T10:00:00+00:00";
const START_MS = Date.parse(STARTED);

// A RunAnalysis answer with every field filled. Pass only what a test changes.
function runAnalysis(overrides: Partial<RunAnalysis> = {}): RunAnalysis {
  return {
    status: null,
    answer_state: null,
    progress: 0,
    model: null,
    error: null,
    error_status: null,
    started_at: null,
    finished_at: null,
    analysis: null,
    ...overrides,
  };
}

// A RunPhases answer with every field filled. Pass only what a test changes.
function phasesAnswer(overrides: Partial<RunPhases> = {}): RunPhases {
  return {
    status: null,
    answer_state: null,
    progress: 0,
    step_count: 30,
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

const VERIFY_PHASE: Phase = {
  kind: "verify",
  first_step: 15,
  last_step: 16,
  summary: "Run the target test",
  files: ["src/memset.c"],
  concern: null,
  returns_to: null,
  loop: false,
  loop_reason: null,
};

const PHASES: Phase[] = [PHASE];

const ANALYSIS: Analysis = {
  off_track_phase: 0,
  off_track_steps: [1, 3],
  conclusion: "The agent never read the failing test's output.",
  claims: [{ text: "It edited the wrong file.", steps: [2, 3] }],
  differently: "The reference fix changed the loop bound.",
  dropped_claims: 0,
};

// The view's input, with a logged-in person, a solved-looking empty state and a fixed clock.
function input(overrides: Partial<AnalysisInput> = {}): AnalysisInput {
  return {
    analysis: null,
    phases: null,
    noReference: false,
    requestError: null,
    login: "logged-in",
    chained: false,
    starting: false,
    now: START_MS + 42000,
    ...overrides,
  };
}

describe("getAnalysisView", () => {
  // Rule 1: the run has no reference fix.
  it("shows 'No reference fix' when the analysis answered 404", () => {
    const view = getAnalysisView(input({ noReference: true }));
    expect(view).toEqual({
      kind: "no-reference",
      text: "No reference fix, so no analysis",
    });
  });

  it("shows 'No reference fix' even when an analysis is stored", () => {
    const view = getAnalysisView(
      input({
        noReference: true,
        analysis: runAnalysis({ status: "done", analysis: ANALYSIS }),
      }),
    );
    expect(view.kind).toBe("no-reference");
  });

  // Rule 2: an analysis is stored, so the page shows it.
  it("shows the stored analysis with no status line when no analysis runs", () => {
    const view = getAnalysisView(
      input({
        analysis: runAnalysis({ status: "done", analysis: ANALYSIS }),
        phases: phasesAnswer({ status: "done", phases: PHASES }),
      }),
    );
    expect(view).toEqual({
      kind: "done",
      analysis: ANALYSIS,
      status: null,
      failed: false,
      running: false,
    });
  });

  it("logged out still sees a stored analysis", () => {
    const view = getAnalysisView(
      input({
        analysis: runAnalysis({ status: "done", analysis: ANALYSIS }),
        phases: phasesAnswer({ status: "done", phases: PHASES }),
        login: "logged-out",
      }),
    );
    expect(view).toEqual({
      kind: "done",
      analysis: ANALYSIS,
      status: null,
      failed: false,
      running: false,
    });
  });

  it("shows the request error next to a stored analysis", () => {
    const view = getAnalysisView(
      input({
        analysis: runAnalysis({ status: "done", analysis: ANALYSIS }),
        requestError: "No connection to the server",
      }),
    );
    expect(view).toEqual({
      kind: "done",
      analysis: ANALYSIS,
      status: "No connection to the server",
      failed: true,
      running: false,
    });
  });

  it("shows the elapsed time of a rerun next to a stored analysis", () => {
    const view = getAnalysisView(
      input({
        analysis: runAnalysis({
          status: "running",
          answer_state: "reading",
          started_at: STARTED,
          analysis: ANALYSIS,
        }),
        now: START_MS + 12000,
      }),
    );
    expect(view).toEqual({
      kind: "done",
      analysis: ANALYSIS,
      status: "Analysing again … 0:12",
      failed: false,
      running: true,
    });
  });

  it("shows the claims written by a rerun next to a stored analysis", () => {
    const view = getAnalysisView(
      input({
        analysis: runAnalysis({
          status: "running",
          answer_state: "writing",
          progress: 2,
          started_at: STARTED,
          analysis: ANALYSIS,
        }),
      }),
    );
    expect(view).toEqual({
      kind: "done",
      analysis: ANALYSIS,
      status: "Analysing again … 0:42 · 2 claims written",
      failed: false,
      running: true,
    });
  });

  it("shows the reason when a rerun with a stored analysis failed", () => {
    const view = getAnalysisView(
      input({
        analysis: runAnalysis({
          status: "failed",
          error: "Swiss AI timed out",
          analysis: ANALYSIS,
        }),
      }),
    );
    expect(view).toEqual({
      kind: "done",
      analysis: ANALYSIS,
      status: "Analysing again failed: Swiss AI timed out",
      failed: true,
      running: false,
    });
  });

  it("says no reason was given when a failed rerun has no error", () => {
    const view = getAnalysisView(
      input({
        analysis: runAnalysis({
          status: "failed",
          error: null,
          analysis: ANALYSIS,
        }),
      }),
    );
    expect(view).toEqual({
      kind: "done",
      analysis: ANALYSIS,
      status: "Analysing again failed: no reason given",
      failed: true,
      running: false,
    });
  });

  // Rule 2, starting: the POST was sent and its answer hasn't come back yet.
  it("shows a rerun as starting next to a stored analysis", () => {
    const view = getAnalysisView(
      input({
        analysis: runAnalysis({ status: "done", analysis: ANALYSIS }),
        phases: phasesAnswer({ status: "done", phases: PHASES }),
        starting: true,
      }),
    );
    expect(view).toEqual({
      kind: "done",
      analysis: ANALYSIS,
      status: "Analysing again …",
      failed: false,
      running: true,
    });
  });

  // Rule 3: no stored analysis, and the request failed.
  it("shows the request error when there is no stored analysis", () => {
    const view = getAnalysisView(
      input({
        analysis: runAnalysis(),
        requestError: "Swiss AI is not configured",
      }),
    );
    expect(view).toEqual({
      kind: "failed",
      text: "Swiss AI is not configured",
    });
  });

  // Rule 4: nothing known yet.
  it("shows loading before the first analysis answer", () => {
    const view = getAnalysisView(input({ analysis: null }));
    expect(view).toEqual({ kind: "loading", text: "Loading analysis …" });
  });

  it("shows loading while the login is checked", () => {
    const view = getAnalysisView(
      input({
        analysis: runAnalysis(),
        phases: phasesAnswer({ status: "done", phases: PHASES }),
        login: "checking",
      }),
    );
    expect(view).toEqual({ kind: "loading", text: "Loading analysis …" });
  });

  it("shows loading while the phases are still unknown", () => {
    const view = getAnalysisView(
      input({ analysis: runAnalysis(), phases: null }),
    );
    expect(view).toEqual({ kind: "loading", text: "Loading analysis …" });
  });

  // Rule 5: an analysis runs for this run.
  it("shows the elapsed time of a running analysis", () => {
    const view = getAnalysisView(
      input({
        analysis: runAnalysis({
          status: "running",
          answer_state: "reading",
          started_at: STARTED,
        }),
        phases: phasesAnswer({ status: "done", phases: PHASES }),
      }),
    );
    expect(view).toEqual({ kind: "running", text: "Analysing … 0:42" });
  });

  it("shows the claims written while a running analysis writes", () => {
    const view = getAnalysisView(
      input({
        analysis: runAnalysis({
          status: "running",
          answer_state: "writing",
          progress: 2,
          started_at: STARTED,
        }),
        phases: phasesAnswer({ status: "done", phases: PHASES }),
      }),
    );
    expect(view).toEqual({
      kind: "running",
      text: "Analysing … 0:42 · 2 claims written",
    });
  });

  it("uses the singular for one claim written", () => {
    const view = getAnalysisView(
      input({
        analysis: runAnalysis({
          status: "running",
          answer_state: "writing",
          progress: 1,
          started_at: STARTED,
        }),
        phases: phasesAnswer({ status: "done", phases: PHASES }),
        now: START_MS + 5000,
      }),
    );
    expect(view).toEqual({
      kind: "running",
      text: "Analysing … 0:05 · 1 claim written",
    });
  });

  it("shows the step 2 of 2 text when the run was chained", () => {
    const view = getAnalysisView(
      input({
        analysis: runAnalysis({
          status: "running",
          answer_state: "writing",
          progress: 2,
          started_at: STARTED,
        }),
        phases: phasesAnswer({ status: "done", phases: PHASES }),
        chained: true,
      }),
    );
    expect(view).toEqual({
      kind: "running",
      text: "Process 2 of 2: analysing … 0:42 · 2 claims written",
    });
  });

  // Rule 6: the person pressed Analyse run and the analysis has not started yet.
  it("shows the phases error when chained and the phases failed", () => {
    const view = getAnalysisView(
      input({
        analysis: runAnalysis(),
        phases: phasesAnswer({ status: "failed", error: "Model refused" }),
        chained: true,
      }),
    );
    expect(view).toEqual({
      kind: "failed",
      text: "Finding phases failed: Model refused",
    });
  });

  it("says no reason was given when chained phases failed without an error", () => {
    const view = getAnalysisView(
      input({
        analysis: runAnalysis(),
        phases: phasesAnswer({ status: "failed", error: null }),
        chained: true,
      }),
    );
    expect(view).toEqual({
      kind: "failed",
      text: "Finding phases failed: no reason given",
    });
  });

  it("shows the phases progress when chained and the phases run", () => {
    const view = getAnalysisView(
      input({
        analysis: runAnalysis(),
        phases: phasesAnswer({
          status: "running",
          answer_state: "writing",
          progress: 12,
          step_count: 30,
        }),
        chained: true,
      }),
    );
    expect(view).toEqual({
      kind: "running",
      text: "Process 1 of 2: finding phases … step 12 of 30",
    });
  });

  it("shows the reading text when chained and the phases have written nothing", () => {
    const view = getAnalysisView(
      input({
        analysis: runAnalysis(),
        phases: phasesAnswer({ status: "running", answer_state: "reading" }),
        chained: true,
      }),
    );
    expect(view).toEqual({
      kind: "running",
      text: "Process 1 of 2: finding phases … the AI is reading the run",
    });
  });

  it("shows the plain phases text when chained and the phases are not running", () => {
    const view = getAnalysisView(
      input({
        analysis: runAnalysis(),
        phases: phasesAnswer({ status: "done" }),
        chained: true,
      }),
    );
    expect(view).toEqual({
      kind: "running",
      text: "Process 1 of 2: finding phases …",
    });
  });

  // Rule 5, starting: the POST was sent and its answer hasn't come back yet.
  it("shows 'Analysing …' when an analysis is starting without a chain", () => {
    const view = getAnalysisView(
      input({
        analysis: runAnalysis(),
        phases: phasesAnswer({ status: "done", phases: PHASES }),
        starting: true,
      }),
    );
    expect(view).toEqual({ kind: "running", text: "Analysing …" });
  });

  it("shows 'Process 2 of 2' when a chained analysis is starting with phases stored", () => {
    const view = getAnalysisView(
      input({
        analysis: runAnalysis(),
        phases: phasesAnswer({ status: "done", phases: PHASES }),
        chained: true,
        starting: true,
      }),
    );
    expect(view).toEqual({
      kind: "running",
      text: "Process 2 of 2: analysing …",
    });
  });

  // Rule 6 applies only when the run has no phases yet.
  it("shows the analysis error when chained with phases stored and the analysis failed", () => {
    const view = getAnalysisView(
      input({
        analysis: runAnalysis({ status: "failed", error: "Model refused" }),
        phases: phasesAnswer({ status: "done", phases: PHASES }),
        chained: true,
      }),
    );
    expect(view).toEqual({ kind: "failed", text: "Model refused" });
  });

  it("is ready when chained with phases stored and no analysis started", () => {
    const view = getAnalysisView(
      input({
        analysis: runAnalysis(),
        phases: phasesAnswer({ status: "done", phases: PHASES }),
        chained: true,
      }),
    );
    expect(view).toEqual({ kind: "ready", text: null });
  });

  // Rule 8: the analysis failed and none is stored.
  it("shows the analysis error when the analysis failed", () => {
    const view = getAnalysisView(
      input({
        analysis: runAnalysis({ status: "failed", error: "Model refused" }),
        phases: phasesAnswer({ status: "done", phases: PHASES }),
      }),
    );
    expect(view).toEqual({ kind: "failed", text: "Model refused" });
  });

  it("falls back to a generic text when a failed analysis has no error", () => {
    const view = getAnalysisView(
      input({
        analysis: runAnalysis({ status: "failed", error: null }),
        phases: phasesAnswer({ status: "done", phases: PHASES }),
      }),
    );
    expect(view).toEqual({ kind: "failed", text: "The analysis failed" });
  });

  // Rule 7: nothing stored, and the person is logged out.
  it("logged out with nothing stored shows 'Log in to analyse this run'", () => {
    const view = getAnalysisView(
      input({
        analysis: runAnalysis(),
        phases: phasesAnswer({ status: "done", phases: PHASES }),
        login: "logged-out",
      }),
    );
    expect(view).toEqual({
      kind: "logged-out",
      text: "Log in to analyse this run",
    });
  });

  it("logged out sees the login link, not Try again, when the last analysis failed", () => {
    const view = getAnalysisView(
      input({
        analysis: runAnalysis({ status: "failed", error: "Model refused" }),
        phases: phasesAnswer({ status: "done", phases: PHASES }),
        login: "logged-out",
      }),
    );
    expect(view).toEqual({
      kind: "logged-out",
      text: "Log in to analyse this run",
    });
  });

  // Rule 9: ready, with the button.
  it("is ready with no text when the run has phases", () => {
    const view = getAnalysisView(
      input({
        analysis: runAnalysis(),
        phases: phasesAnswer({ status: "done", phases: PHASES }),
      }),
    );
    expect(view).toEqual({ kind: "ready", text: null });
  });

  it("is ready with the phases-first text when the run has no phases", () => {
    const view = getAnalysisView(
      input({ analysis: runAnalysis(), phases: phasesAnswer() }),
    );
    expect(view).toEqual({ kind: "ready", text: NEEDS_PHASES_TEXT });
  });

  it("keeps the exact phases-first text", () => {
    expect(NEEDS_PHASES_TEXT).toBe(
      "This run has no phases yet. Analyse run finds the phases first, then analyses the run.",
    );
  });
});

describe("formatElapsed", () => {
  it("formats minutes and seconds", () => {
    expect(formatElapsed(0)).toBe("0:00");
    expect(formatElapsed(42000)).toBe("0:42");
    expect(formatElapsed(725000)).toBe("12:05");
    expect(formatElapsed(59999)).toBe("0:59");
  });

  it("clamps a negative time to zero", () => {
    expect(formatElapsed(-5000)).toBe("0:00");
  });
});

describe("elapsedSince", () => {
  it("counts from the start to now", () => {
    expect(elapsedSince(STARTED, START_MS + 42000)).toBe("0:42");
  });

  it("is 0:00 when the start is unknown", () => {
    expect(elapsedSince(null, START_MS + 42000)).toBe("0:00");
  });
});

describe("hasPhases", () => {
  it("is false with no answer or no phases", () => {
    expect(hasPhases(null)).toBe(false);
    expect(hasPhases(phasesAnswer())).toBe(false);
  });

  it("is true when phases are stored", () => {
    expect(hasPhases(phasesAnswer({ status: "done", phases: PHASES }))).toBe(
      true,
    );
  });
});

describe("isAnalysisRunning", () => {
  it("is true only while the status is running", () => {
    expect(isAnalysisRunning(runAnalysis({ status: "running" }))).toBe(true);
    expect(isAnalysisRunning(runAnalysis({ status: "done" }))).toBe(false);
    expect(isAnalysisRunning(runAnalysis({ status: "failed" }))).toBe(false);
    expect(isAnalysisRunning(runAnalysis())).toBe(false);
    expect(isAnalysisRunning(null)).toBe(false);
  });
});

describe("getOffTrack", () => {
  it("names the phase the off-track steps belong to", () => {
    const offTrack = getOffTrack({ ...ANALYSIS, off_track_steps: [15, 16] }, [
      PHASE,
      VERIFY_PHASE,
    ]);
    expect(offTrack).toEqual({
      firstStep: 15,
      label: "Phase 2 · Verify · steps 15–16",
      concern: null,
    });
  });

  it("gives the matched phase's concern, trimmed", () => {
    const offTrack = getOffTrack({ ...ANALYSIS, off_track_steps: [15, 16] }, [
      PHASE,
      { ...VERIFY_PHASE, concern: "  The test was never run.  " },
    ]);
    expect(offTrack?.concern).toBe("The test was never run.");
  });

  it("gives no concern when the matched phase's concern is only whitespace", () => {
    const offTrack = getOffTrack({ ...ANALYSIS, off_track_steps: [15, 16] }, [
      PHASE,
      { ...VERIFY_PHASE, concern: "   " },
    ]);
    expect(offTrack?.concern).toBeNull();
  });

  it("gives no concern when no phase matches, even if another phase has one", () => {
    const offTrack = getOffTrack({ ...ANALYSIS, off_track_steps: [15, 16] }, [
      { ...PHASE, concern: "Read the wrong file." },
    ]);
    expect(offTrack).toEqual({
      firstStep: 15,
      label: "steps 15–16",
      concern: null,
    });
  });

  it("shows only the steps when no phase matches", () => {
    const offTrack = getOffTrack(
      { ...ANALYSIS, off_track_steps: [15, 16] },
      PHASES,
    );
    expect(offTrack).toEqual({
      firstStep: 15,
      label: "steps 15–16",
      concern: null,
    });
  });

  it("shows only the steps when there are no phases", () => {
    const offTrack = getOffTrack(
      { ...ANALYSIS, off_track_steps: [15, 16] },
      null,
    );
    expect(offTrack).toEqual({
      firstStep: 15,
      label: "steps 15–16",
      concern: null,
    });
  });

  it("uses the singular for one step", () => {
    const offTrack = getOffTrack(
      { ...ANALYSIS, off_track_steps: [7, 7] },
      null,
    );
    expect(offTrack).toEqual({ firstStep: 7, label: "step 7", concern: null });
  });

  it("is null for a solved run", () => {
    expect(
      getOffTrack(
        { ...ANALYSIS, off_track_phase: null, off_track_steps: null },
        PHASES,
      ),
    ).toBeNull();
  });
});
