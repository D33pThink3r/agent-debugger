// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  ApiError,
  getRunPhases,
  startRunPhases,
  type Phase,
  type RunPhases,
} from "../src/api";
import { useLoginState } from "../src/loginStore";
import { usePhases } from "../src/usePhases";

vi.mock("../src/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/api")>()),
  getRunPhases: vi.fn(),
  startRunPhases: vi.fn(),
}));
vi.mock("../src/loginStore", () => ({ useLoginState: vi.fn() }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.mocked(useLoginState).mockReturnValue("logged-in");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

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

const running = answer({
  status: "running",
  answer_state: "reading",
  started_at: "2026-12-01T10:00:00+00:00",
});

const done = answer({
  status: "done",
  model: "test-model",
  phases: [phase],
  clusters: [[0]],
  returns: [],
  loops: [],
});

// Lets the timers and the pending requests run.
async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

it("shows logged out and never starts a search when no phases are stored", async () => {
  vi.mocked(useLoginState).mockReturnValue("logged-out");
  vi.mocked(getRunPhases).mockResolvedValue(answer());

  const { result } = renderHook(() => usePhases(1));
  await advance(0);

  expect(result.current.view.kind).toBe("logged-out");
  expect(startRunPhases).not.toHaveBeenCalled();
});

// #64: the search never starts by itself.
it("asks first when logged in and no phases are stored, and sends no POST", async () => {
  vi.mocked(getRunPhases).mockResolvedValue(answer());

  const { result } = renderHook(() => usePhases(1));
  await advance(4000);

  expect(result.current.view.kind).toBe("unstarted");
  expect(startRunPhases).not.toHaveBeenCalled();
});

it("start sends one POST", async () => {
  vi.mocked(getRunPhases).mockResolvedValue(answer());
  vi.mocked(startRunPhases).mockResolvedValue(running);

  const { result } = renderHook(() => usePhases(1));
  await advance(0);
  act(() => result.current.start());
  await advance(0);

  expect(startRunPhases).toHaveBeenCalledTimes(1);
  expect(result.current.view.kind).toBe("waiting");
});

it("starts a search once when opened with findPhases, polls while it runs and stops when done", async () => {
  vi.mocked(getRunPhases)
    .mockResolvedValueOnce(answer())
    .mockResolvedValueOnce(done);
  vi.mocked(startRunPhases).mockResolvedValue(running);

  const { result } = renderHook(() => usePhases(1, true));
  await advance(0);

  expect(startRunPhases).toHaveBeenCalledTimes(1);
  expect(startRunPhases).toHaveBeenCalledWith(1);
  expect(result.current.view.kind).toBe("waiting");
  expect(getRunPhases).toHaveBeenCalledTimes(1);

  await advance(2000);
  expect(getRunPhases).toHaveBeenCalledTimes(2);
  expect(result.current.view.kind).toBe("done");
  expect(result.current.answer?.phases).toEqual([phase]);

  await advance(4000);
  expect(getRunPhases).toHaveBeenCalledTimes(2);
  expect(startRunPhases).toHaveBeenCalledTimes(1);
});

it("stops polling on cancel and waits again with a POST on showProgress", async () => {
  vi.mocked(getRunPhases).mockResolvedValue(running);
  vi.mocked(startRunPhases).mockResolvedValue(running);

  const { result } = renderHook(() => usePhases(1));
  await advance(0);
  expect(result.current.view.kind).toBe("waiting");

  act(() => result.current.cancel());
  expect(result.current.view.kind).toBe("stopped");

  await advance(4000);
  expect(getRunPhases).toHaveBeenCalledTimes(1);

  act(() => result.current.showProgress());
  await advance(0);
  expect(startRunPhases).toHaveBeenCalledTimes(1);
  expect(result.current.view.kind).toBe("waiting");
});

it("shows the default reason when a GET fails without detail, and retry reads again, then asks", async () => {
  vi.mocked(getRunPhases)
    .mockRejectedValueOnce(new ApiError(500, null))
    .mockResolvedValueOnce(answer());

  const { result } = renderHook(() => usePhases(1));
  await advance(0);

  expect(result.current.view).toEqual({
    kind: "failed",
    text: "The phases could not be loaded. Check the connection and try again",
  });

  act(() => result.current.retry());
  await advance(0);

  expect(getRunPhases).toHaveBeenCalledTimes(2);
  expect(startRunPhases).not.toHaveBeenCalled();
  expect(result.current.view.kind).toBe("unstarted");
});

it("retry after a failed search starts it again at once", async () => {
  vi.mocked(getRunPhases).mockResolvedValue(
    answer({ status: "failed", error: "The model timed out" }),
  );
  vi.mocked(startRunPhases).mockResolvedValue(done);

  const { result } = renderHook(() => usePhases(1));
  await advance(0);
  expect(result.current.view.kind).toBe("failed");

  act(() => result.current.retry());
  await advance(0);

  expect(startRunPhases).toHaveBeenCalledTimes(1);
  expect(result.current.view.kind).toBe("done");
});

it("retry reads the phases, not POSTs, when logged out", async () => {
  vi.mocked(useLoginState).mockReturnValue("logged-out");
  vi.mocked(getRunPhases)
    .mockRejectedValueOnce(new ApiError(500, null))
    .mockResolvedValueOnce(answer());

  const { result } = renderHook(() => usePhases(1));
  await advance(0);
  expect(result.current.view.kind).toBe("failed");

  act(() => result.current.retry());
  await advance(0);

  expect(getRunPhases).toHaveBeenCalledTimes(2);
  expect(startRunPhases).not.toHaveBeenCalled();
  expect(result.current.view.kind).toBe("logged-out");
});

it("drops a late answer from the run it was asked for after the run changes", async () => {
  let resolveOld!: (value: RunPhases) => void;
  vi.mocked(getRunPhases)
    .mockReturnValueOnce(
      new Promise<RunPhases>((resolve) => {
        resolveOld = resolve;
      }),
    )
    .mockResolvedValueOnce(answer({ status: null }));
  vi.mocked(startRunPhases).mockResolvedValue(running);

  const { result, rerender } = renderHook(({ id }) => usePhases(id, true), {
    initialProps: { id: 1 },
  });
  rerender({ id: 2 });
  await advance(0);

  expect(result.current.view.kind).toBe("waiting");
  expect(startRunPhases).toHaveBeenCalledTimes(1);
  expect(startRunPhases).toHaveBeenLastCalledWith(2);

  await act(async () => {
    resolveOld(done);
  });

  expect(result.current.answer).toEqual(running);
  expect(result.current.view.kind).toBe("waiting");
});
