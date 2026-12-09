// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  ApiError,
  getRunAnalysis,
  getRunPhases,
  startRunAnalysis,
  startRunPhases,
  type Analysis,
  type Phase,
  type RunAnalysis,
  type RunPhases,
} from "../src/api";
import { NEEDS_PHASES_TEXT } from "../src/analysisView";
import { useLoginState } from "../src/loginStore";
import { useAnalysis } from "../src/useAnalysis";

vi.mock("../src/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/api")>()),
  getRunAnalysis: vi.fn(),
  startRunAnalysis: vi.fn(),
  getRunPhases: vi.fn(),
  startRunPhases: vi.fn(),
}));
vi.mock("../src/loginStore", () => ({ useLoginState: vi.fn() }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.mocked(useLoginState).mockReturnValue("logged-in");
  // Every GET answers a fresh object, as fetch does. A test replaces these with its own answers.
  vi.mocked(getRunAnalysis).mockImplementation(async () => analysisAnswer());
  vi.mocked(getRunPhases).mockImplementation(async () => phasesAnswer());
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// A RunAnalysis answer with every field filled. Pass only what a test changes.
function analysisAnswer(overrides: Partial<RunAnalysis> = {}): RunAnalysis {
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

const phase: Phase = {
  kind: "explore",
  first_step: 1,
  last_step: 10,
  summary: "Read the widget code",
  files: ["widget.py"],
  concern: null,
  returns_to: null,
  loop: false,
  loop_reason: null,
};

const analysis: Analysis = {
  off_track_phase: 0,
  off_track_steps: [1, 10],
  conclusion: "The fix went wrong in the first phase.",
  claims: [],
  differently: "",
  dropped_claims: 0,
};

// The phases of a run that has them stored.
function withPhases(): RunPhases {
  return phasesAnswer({
    status: "done",
    model: "test-model",
    phases: [phase],
    clusters: [[0]],
    returns: [],
    loops: [],
  });
}

const runningPhases = phasesAnswer({
  status: "running",
  answer_state: "reading",
  started_at: "2026-12-01T10:00:00+00:00",
});

const running = analysisAnswer({
  status: "running",
  answer_state: "reading",
  started_at: "2026-12-01T10:00:00+00:00",
});

const done = analysisAnswer({
  status: "done",
  model: "test-model",
  analysis,
});

// Lets the timers and the pending requests run.
async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

it("reads the analysis and the phases on mount and never POSTs, even when logged in", async () => {
  const { result } = renderHook(() => useAnalysis(1));
  await advance(0);

  expect(getRunAnalysis).toHaveBeenCalledWith(1);
  expect(getRunPhases).toHaveBeenCalledWith(1);
  expect(startRunAnalysis).not.toHaveBeenCalled();
  expect(startRunPhases).not.toHaveBeenCalled();
  expect(result.current.view).toEqual({
    kind: "ready",
    text: NEEDS_PHASES_TEXT,
  });
});

it("shows no reference when the analysis GET answers 404", async () => {
  vi.mocked(getRunAnalysis).mockRejectedValueOnce(
    new ApiError(404, "No reference fix, so no analysis"),
  );

  const { result } = renderHook(() => useAnalysis(1));
  await advance(0);

  expect(result.current.view.kind).toBe("no-reference");
});

it("starts the analysis when phases are stored, then shows it done after polling", async () => {
  vi.mocked(getRunPhases).mockResolvedValue(withPhases());
  vi.mocked(getRunAnalysis)
    .mockResolvedValueOnce(analysisAnswer())
    .mockResolvedValueOnce(done);
  vi.mocked(startRunAnalysis).mockResolvedValue({ ...running });

  const { result } = renderHook(() => useAnalysis(1));
  await advance(0);
  act(() => result.current.analyse());
  await advance(0);

  expect(getRunPhases).toHaveBeenCalledTimes(2);
  expect(startRunAnalysis).toHaveBeenCalledTimes(1);
  expect(startRunAnalysis).toHaveBeenCalledWith(1);
  expect(startRunPhases).not.toHaveBeenCalled();
  expect(result.current.view).toEqual({
    kind: "running",
    text: expect.stringMatching(/^Analysing …/),
  });

  await advance(2000);
  expect(result.current.view.kind).toBe("done");
  expect(result.current.answer).toEqual(done);
});

it("finds the phases first when there are none, then starts the analysis once", async () => {
  vi.mocked(getRunPhases)
    .mockResolvedValueOnce(phasesAnswer())
    .mockResolvedValueOnce(phasesAnswer())
    .mockResolvedValueOnce(withPhases());
  vi.mocked(startRunPhases).mockResolvedValue({ ...runningPhases });
  vi.mocked(startRunAnalysis).mockResolvedValue({ ...running });

  const { result } = renderHook(() => useAnalysis(1));
  await advance(0);
  act(() => result.current.analyse());
  await advance(0);

  expect(startRunPhases).toHaveBeenCalledWith(1);
  expect(startRunAnalysis).not.toHaveBeenCalled();
  expect(result.current.view).toEqual({
    kind: "running",
    text: expect.stringMatching(/^Process 1 of 2/),
  });

  // The phases poll finds the phases; the analysis starts once.
  await advance(2000);
  await advance(0);

  expect(startRunAnalysis).toHaveBeenCalledTimes(1);
  expect(startRunAnalysis).toHaveBeenCalledWith(1);
  expect(result.current.view).toEqual({
    kind: "running",
    text: expect.stringMatching(/^Process 2 of 2/),
  });
});

it("shows ready and no error when the analysis POST answers 401", async () => {
  vi.mocked(getRunPhases).mockResolvedValue(withPhases());
  vi.mocked(startRunAnalysis).mockRejectedValue(
    new ApiError(401, "Log in first"),
  );

  const { result } = renderHook(() => useAnalysis(1));
  await advance(0);
  act(() => result.current.analyse());
  await advance(0);

  expect(startRunAnalysis).toHaveBeenCalledTimes(1);
  expect(result.current.view).toEqual({ kind: "ready", text: null });
});

it("ticks the elapsed time while the analysis runs", async () => {
  vi.setSystemTime(new Date("2026-12-01T10:00:00Z"));
  vi.mocked(getRunAnalysis).mockImplementation(async () => ({ ...running }));

  const { result } = renderHook(() => useAnalysis(1));
  await advance(0);
  expect(result.current.view).toEqual({
    kind: "running",
    text: "Analysing … 0:00",
  });

  await advance(3000);
  expect(result.current.view).toEqual({
    kind: "running",
    text: "Analysing … 0:03",
  });
});

it("drops a late answer from the run it was asked for after the run changes", async () => {
  let resolveOld!: (value: RunAnalysis) => void;
  vi.mocked(getRunAnalysis)
    .mockReturnValueOnce(
      new Promise<RunAnalysis>((resolve) => {
        resolveOld = resolve;
      }),
    )
    .mockResolvedValueOnce(analysisAnswer());

  const { result, rerender } = renderHook(({ id }) => useAnalysis(id), {
    initialProps: { id: 1 },
  });
  rerender({ id: 2 });
  await advance(0);

  expect(getRunAnalysis).toHaveBeenLastCalledWith(2);

  await act(async () => {
    resolveOld(done);
  });

  expect(result.current.answer).toEqual(analysisAnswer());
  expect(result.current.view).toEqual({
    kind: "ready",
    text: NEEDS_PHASES_TEXT,
  });
});

it("shows the phases a graph page passes in through syncPhases", async () => {
  const { result } = renderHook(() => useAnalysis(1));
  await advance(0);
  expect(result.current.view).toEqual({
    kind: "ready",
    text: NEEDS_PHASES_TEXT,
  });

  const sync = result.current.syncPhases;
  act(() => sync(withPhases()));

  expect(result.current.view).toEqual({ kind: "ready", text: null });
  expect(result.current.phases).toEqual(withPhases());
  expect(result.current.syncPhases).toBe(sync);
});
