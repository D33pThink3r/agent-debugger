// @vitest-environment jsdom

import { DEFAULT_THEME, MantineProvider } from "@mantine/core";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  getRun,
  getRunPhases,
  listFlags,
  type Run,
  type RunPhases,
} from "../src/api";
import { layoutOverview } from "../src/clusterLayout";
import { phoneQuery } from "../src/hooks";
import { useLoginState } from "../src/loginStore";
import { ROUTES } from "../src/routes";
import RunPage from "../src/RunPage";
import { resolver, theme } from "../src/theme";
import { stubMatchMedia } from "./matchMedia";
import phasesText from "./fixtures/phases-run2.json?raw";

// The graph's layout rejects once; later calls run the real layout, so Try again can succeed.
vi.mock("../src/clusterLayout", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/clusterLayout")>();
  return { ...actual, layoutOverview: vi.fn(actual.layoutOverview) };
});
vi.mock("../src/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/api")>()),
  getRun: vi.fn(),
  getRunPhases: vi.fn(),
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

// The fixtures are read as text: the tsconfig doesn't allow importing JSON directly.
const phases = JSON.parse(phasesText) as RunPhases;

function responsiveViewport(phone: boolean) {
  stubMatchMedia((query) => phone && query === phoneQuery(DEFAULT_THEME));
}

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ summary: null })),
  );
  vi.mocked(getRun).mockResolvedValue(run);
  vi.mocked(getRunPhases).mockResolvedValue(phases);
  vi.mocked(listFlags).mockResolvedValue([]);
  vi.mocked(useLoginState).mockReturnValue("logged-out");
  responsiveViewport(false);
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
  vi.unstubAllGlobals();
});

function openGraph() {
  return render(
    <MantineProvider theme={theme} cssVariablesResolver={resolver} env="test">
      <MemoryRouter initialEntries={["/runs/7/graph"]}>
        <Routes>
          <Route path={ROUTES.graph} element={<RunPage route="graph" />} />
        </Routes>
      </MemoryRouter>
    </MantineProvider>,
  );
}

it("shows the layout error with Try again, then the boxes after a retry", async () => {
  vi.mocked(layoutOverview).mockRejectedValueOnce(new Error("elk failed"));
  openGraph();

  // The graph loads lazily, so the first wait is longer than the default second.
  await screen.findByText("The graph couldn't be laid out.", undefined, {
    timeout: 5000,
  });
  expect(screen.queryByText("Laying out the graph …")).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Try again" }));

  await waitFor(() =>
    expect(
      screen.getAllByRole("button", { expanded: false }).length,
    ).toBeGreaterThan(0),
  );
  expect(screen.queryByText("The graph couldn't be laid out.")).toBeNull();
});
