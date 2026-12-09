// @vitest-environment jsdom

// #64: no phase search starts without the visitor clicking "Find phases". The graph page asks
// first; the run screen's "Graph" button asks when it already knows there are no phases.
import { MantineProvider } from "@mantine/core";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  getRun,
  getRunPhases,
  listFlags,
  startRunPhases,
  type Run,
  type RunPhases,
} from "../src/api";
import { useLoginState } from "../src/loginStore";
import { ROUTES } from "../src/routes";
import RunPage from "../src/RunPage";
import { resolver, theme } from "../src/theme";
import { stubMatchMedia } from "./matchMedia";
import phasesText from "./fixtures/phases-run2.json?raw";

vi.mock("../src/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/api")>()),
  getRun: vi.fn(),
  getRunPhases: vi.fn(),
  startRunPhases: vi.fn(),
  listFlags: vi.fn(),
}));
vi.mock("../src/loginStore", () => ({ useLoginState: vi.fn() }));

// The 17 steps of the phases fixture (its step_count), so the graph has its 18 AENs.
const run: Run = {
  id: 7,
  instance_id: "ppizarror__pygame-menu-357",
  task: "Fix RangeSlider validation",
  model_name: "Test model",
  solved: false,
  exit_status: "submitted (exit_context)",
  imported_at: "2026-12-06T00:00:00Z",
  steps: Array.from({ length: 17 }, (_, position) => ({
    position,
    kind: "command",
    text: "",
    command: "scroll_down",
    output: null,
  })),
};

const stored = JSON.parse(phasesText) as RunPhases;
// No phase search has run for the run.
const none: RunPhases = {
  ...stored,
  status: null,
  answer_state: null,
  model: null,
  started_at: null,
  finished_at: null,
  phases: null,
  clusters: null,
  returns: null,
  loops: null,
};
const running: RunPhases = { ...none, status: "running" };

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ summary: null })),
  );
  vi.mocked(getRun).mockResolvedValue(run);
  vi.mocked(getRunPhases).mockResolvedValue(none);
  vi.mocked(startRunPhases).mockResolvedValue(running);
  vi.mocked(listFlags).mockResolvedValue([]);
  vi.mocked(useLoginState).mockReturnValue("logged-in");
  stubMatchMedia(() => false);
  vi.stubGlobal(
    "DOMMatrixReadOnly",
    class {
      readonly m22 = 1;
    },
  );
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private callback: ResizeObserverCallback) {}
      observe(target: Element) {
        this.callback(
          [
            {
              target,
              contentRect: { width: 900, height: 400 },
            } as ResizeObserverEntry,
          ],
          this,
        );
      }
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

// Where the router is, with the state it carries, under each page.
function Where() {
  const { pathname, search, state } = useLocation();
  return (
    <p data-testid="where">
      {pathname + search}
      {state ? ` ${JSON.stringify(state)}` : ""}
    </p>
  );
}

function open(entry: string | { pathname: string; state: unknown }) {
  return render(
    <MantineProvider theme={theme} cssVariablesResolver={resolver} env="test">
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route
            path={ROUTES.graph}
            element={
              <>
                <RunPage route="graph" />
                <Where />
              </>
            }
          />
          <Route
            path={ROUTES.run}
            element={
              <>
                <RunPage route="run" />
                <Where />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    </MantineProvider>,
  );
}

const where = () => screen.getByTestId("where").textContent;
// The graph loads lazily, so the first wait is longer than the default second.
const LAZY = { timeout: 5000 };

it("asks before a search on the graph page, with Show steps focused, and sends no POST", async () => {
  open("/runs/7/graph?step=4");
  const dialog = await screen.findByRole(
    "dialog",
    { name: "Find phases?" },
    LAZY,
  );
  await waitFor(() =>
    expect(document.activeElement?.textContent).toBe("Show steps"),
  );
  expect(dialog.textContent).toContain("This run has no phases yet.");
  expect(startRunPhases).not.toHaveBeenCalled();
});

it("Show steps goes to the run's steps page, keeping the step", async () => {
  open("/runs/7/graph?step=4");
  fireEvent.click(
    await screen.findByRole("button", { name: "Show steps" }, LAZY),
  );
  await waitFor(() => expect(where()).toBe("/runs/7?step=4"));
  expect(startRunPhases).not.toHaveBeenCalled();
});

it("Find phases sends one POST", async () => {
  open("/runs/7/graph");
  const dialog = await screen.findByRole(
    "dialog",
    { name: "Find phases?" },
    LAZY,
  );
  fireEvent.click(within(dialog).getByRole("button", { name: "Find phases" }));
  await waitFor(() => expect(startRunPhases).toHaveBeenCalledTimes(1));
  expect(startRunPhases).toHaveBeenCalledWith(7);
});

it("doesn't ask a logged-out visitor", async () => {
  vi.mocked(useLoginState).mockReturnValue("logged-out");
  open("/runs/7/graph");
  await screen.findByRole("link", { name: "Log in to find phases" }, LAZY);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(startRunPhases).not.toHaveBeenCalled();
});

it("doesn't ask when the phases are stored", async () => {
  vi.mocked(getRunPhases).mockResolvedValue(stored);
  open("/runs/7/graph");
  await waitFor(
    () =>
      expect(
        screen.getAllByRole("button", { expanded: false }).length,
      ).toBeGreaterThan(0),
    LAZY,
  );
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("opened with findPhases, starts at once and takes the note out of the history", async () => {
  open({ pathname: "/runs/7/graph", state: { findPhases: true } });
  await waitFor(() => expect(startRunPhases).toHaveBeenCalledTimes(1), LAZY);
  expect(screen.queryByRole("dialog")).toBeNull();
  await waitFor(() => expect(where()).toBe("/runs/7/graph"));
});

it("the Graph button asks first when the run has no phases; Show steps stays", async () => {
  open("/runs/7?step=2");
  fireEvent.click(await screen.findByRole("button", { name: "Graph" }, LAZY));
  const dialog = await screen.findByRole("dialog", { name: "Find phases?" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Show steps" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(where()).toBe("/runs/7?step=2");
  expect(startRunPhases).not.toHaveBeenCalled();
});

it("the Graph button's Find phases opens the graph page, which starts without asking again", async () => {
  open("/runs/7?step=2");
  fireEvent.click(await screen.findByRole("button", { name: "Graph" }, LAZY));
  const dialog = await screen.findByRole("dialog", { name: "Find phases?" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Find phases" }));
  await waitFor(() => expect(startRunPhases).toHaveBeenCalledTimes(1), LAZY);
  expect(where()?.startsWith("/runs/7/graph?step=2")).toBe(true);
  expect(screen.queryByRole("dialog", { name: "Find phases?" })).toBeNull();
});
