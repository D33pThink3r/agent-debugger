// @vitest-environment jsdom

import { DEFAULT_THEME, MantineProvider } from "@mantine/core";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  MemoryRouter,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  getRun,
  listFlags,
  setFlagVerdict,
  type Flag,
  type OutcomeSummary,
  type Run,
} from "../src/api";
import { phoneQuery } from "../src/hooks";
import { useLoginState } from "../src/loginStore";
import { ROUTES } from "../src/routes";
import RunPage from "../src/RunPage";
import { resolver, theme } from "../src/theme";
import { stubMatchMedia } from "./matchMedia";

vi.mock("../src/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/api")>()),
  getRun: vi.fn(),
  listFlags: vi.fn(),
  setFlagVerdict: vi.fn(),
}));
vi.mock("../src/loginStore", () => ({ useLoginState: vi.fn() }));

const row1001: Run = {
  id: 7,
  instance_id: "ppizarror__pygame-menu-357",
  task: "Fix RangeSlider validation",
  model_name: "Test model",
  solved: false,
  exit_status: "submitted (exit_context)",
  imported_at: "2026-12-06T00:00:00Z",
  steps: Array.from({ length: 36 }, (_, position) => ({
    position,
    kind: "command",
    text: "",
    command: "scroll_down",
    output: null,
  })),
};

const rejectedEdits: Flag = {
  id: 2,
  detector: "rejected_edits",
  step_positions: Array.from({ length: 20 }, (_, index) => 15 + index),
  summary:
    "The editor rejected 20 edit attempts in rangeslider.py, Steps 16 to 35.",
  verdict: null,
};

const lastStepFlag: Flag = {
  id: 3,
  detector: "error_streak",
  step_positions: [35],
  summary: "Step 36 was flagged",
  verdict: null,
};

function responsiveViewport(phone: boolean) {
  stubMatchMedia((query) => phone && query === phoneQuery(DEFAULT_THEME));
}

const fetchOutcome = vi.fn<typeof fetch>();
let timelineWidth: number;

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", fetchOutcome);
  fetchOutcome.mockImplementation(async () => Response.json({ summary: null }));
  vi.mocked(getRun).mockResolvedValue(row1001);
  vi.mocked(listFlags).mockResolvedValue([rejectedEdits]);
  vi.mocked(useLoginState).mockReturnValue("logged-out");
  responsiveViewport(false);
  timelineWidth = 900;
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
              contentRect: { width: timelineWidth, height: 400 },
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

function Address() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output aria-label="Address">{pathname + search}</output>
      <button onClick={() => navigate(-1)}>Browser back</button>
    </>
  );
}

function openRun(address = "/runs/7") {
  return render(
    <MantineProvider theme={theme} cssVariablesResolver={resolver} env="test">
      <MemoryRouter initialEntries={[address]}>
        <Address />
        <Routes>
          <Route path={ROUTES.run} element={<RunPage route="run" />} />
          <Route path={ROUTES.graph} element={<RunPage route="graph" />} />
        </Routes>
      </MemoryRouter>
    </MantineProvider>,
  );
}

function currentAddress() {
  return screen.getByLabelText("Address").textContent;
}

const loadedOutcome = {
  run_id: 7,
  source: "nebius",
  exit_status: "submitted (exit_context)",
  judgement: { solved: false, basis: "hidden_tests", score: null },
  artifacts: {
    eval_log: { status: "present", chars: 150 },
    final_patch: { status: "missing", chars: null },
  },
  evaluation: {
    parsed: true,
    complete: true,
    counts_from_summary: true,
    counts: { failed: 1, passed: 7, errors: 0, skipped: 0 },
    tests: [],
  },
  patch: null,
  summary: { start_step: 12, start_reason: "Inspect the recorded edit" },
};

it("shares the run outcome between Evaluation and Start here", async () => {
  fetchOutcome.mockResolvedValueOnce(Response.json(loadedOutcome));
  openRun();
  await screen.findByRole(
    "button",
    { name: "Start here: Step 13" },
    { timeout: 4000 },
  );
  expect(await screen.findByText("1 failed, 7 passed")).toBeTruthy();
  expect(fetchOutcome).toHaveBeenCalledTimes(1);
});

// The Evaluation section sits above the AENs and leaves the run screen's timeline in place
// on a phone (!38).
it("keeps the timeline under the Evaluation section on a phone", async () => {
  responsiveViewport(true);
  fetchOutcome.mockResolvedValueOnce(Response.json(loadedOutcome));
  openRun();
  await screen.findByText("1 failed, 7 passed");
  const evaluation = screen.getByRole("region", { name: "Evaluation" });
  const timeline = await screen.findByRole("slider", { name: "Timeline" });
  expect(evaluation.contains(timeline)).toBe(false);
  expect(
    evaluation.compareDocumentPosition(timeline) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

function flagButton(direction: "Previous" | "Next") {
  return screen.getByRole<HTMLButtonElement>("button", {
    name: `${direction} flag`,
  });
}

it.each(["marker", "Next flag"])(
  "opens row 1001 at Step 16 via %s and keeps the address",
  async (control) => {
    const run = openRun();
    const jump = await screen.findByRole("button", {
      name:
        control === "marker"
          ? /failure flag: rejected edits, steps 16 to 35/i
          : control,
    });
    await waitFor(() =>
      expect((jump as HTMLButtonElement).disabled).toBe(false),
    );
    fireEvent.click(jump);
    expect(currentAddress()).toBe("/runs/7?step=16");
    fireEvent.click(screen.getByRole("link", { name: "Graph" }));
    expect(currentAddress()).toBe("/runs/7/graph?step=16");
    expect(
      screen
        .getByRole("slider", { name: "Timeline" })
        .getAttribute("aria-valuenow"),
    ).toBe("16");
    expect(listFlags).toHaveBeenCalledTimes(1);
    const graphAddress = currentAddress()!;
    fireEvent.click(screen.getByRole("link", { name: "Steps" }));
    const address = currentAddress()!;
    expect(address).toBe("/runs/7?step=16");
    run.unmount();
    openRun(control === "marker" ? graphAddress : address);
    expect(
      (await screen.findByRole("slider", { name: "Timeline" })).getAttribute(
        "aria-valuenow",
      ),
    ).toBe("16");
  },
  10_000,
);

// The graph page loads lazily, so the test gets its own 10 s limit: waiting for the graph
// can take up to 4 s, close to the default 5 s.
it("orders tied findings, then opens and focuses a finding inside the collapsed disclosure", async () => {
  const errorStreak: Flag = {
    id: 1,
    detector: "error_streak",
    step_positions: [15, 16, 17],
    summary: "Steps 16 to 18 failed one after another",
    verdict: null,
  };
  vi.mocked(listFlags).mockResolvedValue([errorStreak, rejectedEdits]);
  const scroll = vi.fn();
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: scroll,
  });
  const run = openRun("/runs/7/graph");
  try {
    // RunGraph loads lazily. Until it does, the step card sits in the Suspense fallback,
    // and it moves into the graph's layout as new elements once the graph arrives, so the
    // links below would go stale. The card's toggle (open by default) is rendered only by
    // the loaded graph.
    await screen.findByRole("button", { name: /Hide step/ }, { timeout: 4000 });
    await waitFor(() => expect(flagButton("Next").disabled).toBe(false));
    fireEvent.click(flagButton("Next"));
    const step = await screen.findByRole("list", {
      name: "Failure flags for this step",
    });
    expect(
      within(step)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual(["View rejected edits in Flags", "View error streak in Flags"]);
    expect(within(step).getByText(rejectedEdits.summary)).toBeTruthy();
    expect(within(step).getByText(errorStreak.summary)).toBeTruthy();
    const edits = within(step).getByRole("link", {
      name: "View rejected edits in Flags",
    });
    const streak = within(step).getByRole("link", {
      name: "View error streak in Flags",
    });
    expect(edits.getAttribute("aria-current")).toBe("true");
    fireEvent.click(flagButton("Next"));
    expect(streak.getAttribute("aria-current")).toBe("true");
    fireEvent.click(flagButton("Previous"));
    expect(edits.getAttribute("aria-current")).toBe("true");
    await waitFor(() => expect(currentAddress()).toBe("/runs/7/graph?step=16"));

    const disclosure = screen.getByRole("button", {
      name: "Also found by: error streak",
    });
    expect(disclosure.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(streak);
    expect(disclosure.getAttribute("aria-expanded")).toBe("true");
    const row = screen.getByRole("listitem", { name: errorStreak.summary });
    expect(document.activeElement).toBe(row);
    expect(scroll).toHaveBeenCalledOnce();
    const login = within(row).getByRole("link", { name: "Log in" });
    expect(login.getAttribute("href")).toBe("/login");
    expect(within(row).queryByRole("button", { name: "Reject" })).toBeNull();
  } finally {
    run.unmount();
    Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  }
}, 10_000);

it("restores the run's step when going back after jumping to a different flag on the graph", async () => {
  vi.mocked(listFlags).mockResolvedValue([lastStepFlag, rejectedEdits]);
  openRun();
  await waitFor(() => expect(flagButton("Next").disabled).toBe(false));
  fireEvent.click(flagButton("Next"));
  expect(currentAddress()).toBe("/runs/7?step=16");
  fireEvent.click(screen.getByRole("link", { name: "Graph" }));
  fireEvent.click(flagButton("Next"));
  expect(currentAddress()).toBe("/runs/7/graph?step=36");
  fireEvent.click(screen.getByRole("button", { name: "Browser back" }));
  expect(currentAddress()).toBe("/runs/7?step=16");
  expect(
    screen
      .getByRole("slider", { name: "Timeline" })
      .getAttribute("aria-valuenow"),
  ).toBe("16");
});

it("skips rejected flags and updates both the panel and navigation when a verdict is saved or undone", async () => {
  vi.mocked(listFlags).mockResolvedValue([
    lastStepFlag,
    { ...rejectedEdits, verdict: "rejected" },
  ]);
  vi.mocked(useLoginState).mockReturnValue("logged-in");
  vi.mocked(setFlagVerdict)
    .mockResolvedValueOnce({ ...lastStepFlag, verdict: "rejected" })
    .mockResolvedValueOnce(rejectedEdits);
  openRun();
  await waitFor(() => expect(flagButton("Next").disabled).toBe(false));
  fireEvent.click(flagButton("Next"));
  await waitFor(() => expect(currentAddress()).toBe("/runs/7?step=36"));
  fireEvent.click(screen.getByRole("button", { name: "Reject" }));
  await screen.findByText("All failure flags were rejected");
  expect(screen.queryByText("No failure flags for this run")).toBeNull();
  expect(flagButton("Next").disabled).toBe(true);
  expect(flagButton("Previous").disabled).toBe(true);
  expect(screen.getAllByText("Rejected", { exact: true })).toHaveLength(2);

  const row = screen.getByRole("listitem", { name: rejectedEdits.summary });
  fireEvent.click(within(row).getByRole("button", { name: "Undo" }));
  await within(row).findByRole("button", { name: "Confirm" });
  expect(screen.queryByText("All failure flags were rejected")).toBeNull();
  fireEvent.click(flagButton("Previous"));
  await waitFor(() => expect(currentAddress()).toBe("/runs/7?step=16"));
  expect(listFlags).toHaveBeenCalledTimes(1);
});

it("names a rejected flag's timeline marker as rejected, and Next flag skips it", async () => {
  vi.mocked(listFlags).mockResolvedValue([
    { ...rejectedEdits, verdict: "rejected" },
    lastStepFlag,
  ]);
  openRun();
  const rejected = await screen.findByRole("button", {
    name: /^Failure flag: rejected edits/,
  });
  expect(rejected.getAttribute("aria-label")).toMatch(/, rejected$/);
  const open = screen.getByRole("button", {
    name: /^Failure flag: error streak/,
  });
  expect(open.getAttribute("aria-label")).not.toMatch(/, rejected$/);

  await waitFor(() => expect(flagButton("Next").disabled).toBe(false));
  fireEvent.click(flagButton("Next"));
  await waitFor(() => expect(currentAddress()).toBe("/runs/7?step=36"));
});

it("shows an empty state when the run has no flags", async () => {
  vi.mocked(listFlags).mockResolvedValue([]);
  openRun();
  await screen.findByText("No failure flags for this run");
  expect(screen.queryByText("All failure flags were rejected")).toBeNull();
  expect(flagButton("Previous").disabled).toBe(true);
  expect(flagButton("Next").disabled).toBe(true);
  expect(screen.queryByRole("button", { name: /^Failure flag:/ })).toBeNull();
});

it("says all flags were rejected when the run has flags but every one is rejected", async () => {
  vi.mocked(listFlags).mockResolvedValue([
    { ...rejectedEdits, verdict: "rejected" },
    { ...lastStepFlag, verdict: "rejected" },
  ]);
  openRun();
  await screen.findByText("All failure flags were rejected");
  expect(screen.queryByText("No failure flags for this run")).toBeNull();
  expect(flagButton("Previous").disabled).toBe(true);
  expect(flagButton("Next").disabled).toBe(true);
});

it("keeps focus on Next flag after jumping to the last flag", async () => {
  vi.mocked(listFlags).mockResolvedValue([rejectedEdits, lastStepFlag]);
  openRun();
  await waitFor(() => expect(flagButton("Next").disabled).toBe(false));
  const next = flagButton("Next");
  next.focus();
  fireEvent.click(next);
  await waitFor(() => expect(currentAddress()).toBe("/runs/7?step=16"));
  fireEvent.click(next);
  await waitFor(() => expect(currentAddress()).toBe("/runs/7?step=36"));
  expect(flagButton("Next")).toBe(next);
  expect(next.getAttribute("aria-disabled")).toBe("true");
  expect(next.disabled).toBe(false);
  expect(document.activeElement).toBe(next);
  fireEvent.click(next);
  expect(currentAddress()).toBe("/runs/7?step=36");
  expect(flagButton("Previous").getAttribute("aria-disabled")).toBeNull();
});

it("slides the last step's marker inside the timeline with its pole on the step", async () => {
  vi.mocked(listFlags).mockResolvedValue([lastStepFlag]);
  openRun();
  const marker = await screen.findByRole("button", {
    name: /^Failure flag: error streak, step 36$/i,
  });
  const stack = marker.parentElement!;
  expect(stack.hidden).toBe(false);
  // 900 px wide: the last step is at 888 px, so the 24 px target spans 881 to 905 and
  // slides 5 px left to end at 900.
  expect(stack.style.left).toBe("888px");
  expect(stack.style.getPropertyValue("--flag-shift")).toBe("5px");
});

it("reveals a focusable marker after moving the playhead by keyboard in a windowed timeline", async () => {
  timelineWidth = 240;
  openRun("/runs/7?step=10");
  const name = /failure flag: rejected edits, steps 16 to 35/i;
  const slider = await screen.findByRole("slider", { name: "Timeline" });
  const marker = await screen.findByLabelText(name);
  await waitFor(() =>
    expect(screen.queryByRole("button", { name })).toBeNull(),
  );
  slider.focus();
  fireEvent.keyDown(slider, { key: "ArrowRight" });
  fireEvent.keyDown(slider, { key: "ArrowRight" });
  expect(slider.getAttribute("aria-valuenow")).toBe("12");
  expect(screen.getByRole("button", { name })).toBe(marker);
  expect(marker).toBeInstanceOf(HTMLButtonElement);
  expect(marker.tabIndex).toBe(0);
  marker.focus();
  expect(document.activeElement).toBe(marker);
  // jsdom does not turn Enter/Space on a native button into a click on its own.
  fireEvent.click(marker, { detail: 0 });
  await waitFor(() => expect(currentAddress()).toBe("/runs/7?step=16"));
});

// On a phone the run screen keeps flag navigation and the timeline. The compact graph page
// (#47) has neither, for the graph's room.
it("keeps flag navigation in the phone layout on the run screen", async () => {
  responsiveViewport(true);
  openRun("/runs/7");
  await waitFor(() => expect(flagButton("Next").disabled).toBe(false));
  expect(screen.getByRole("slider", { name: "Timeline" })).toBeTruthy();
  fireEvent.click(flagButton("Next"));
  await waitFor(() => expect(currentAddress()).toBe("/runs/7?step=16"));
});

it("shows no flag buttons, Start here or timeline on the compact graph page", async () => {
  responsiveViewport(true);
  openRun("/runs/7/graph");
  await screen.findByRole("link", { name: /Steps/ });
  await waitFor(() => expect(listFlags).toHaveBeenCalled());
  expect(screen.queryByRole("button", { name: "Next flag" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Previous flag" })).toBeNull();
  expect(screen.queryByRole("button", { name: /Start here/ })).toBeNull();
  expect(screen.queryByRole("slider", { name: "Timeline" })).toBeNull();
});

// #56: the compact graph page scrolls, and the Flags panel sits under the graph, open or
// hidden as it was last left.
it("shows the Flags panel, hidden as last left, on the compact graph page", async () => {
  responsiveViewport(true);
  localStorage.setItem("mosaic-flags-open", "false");
  try {
    openRun("/runs/7/graph");
    expect(
      await screen.findByRole("heading", { level: 2, name: "Flags" }),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("button", { name: /Show flags/ })
        .getAttribute("aria-expanded"),
    ).toBe("false");
  } finally {
    localStorage.removeItem("mosaic-flags-open");
  }
});

it.each([
  [12, 13],
  [0, 1],
])("maps outcome position %s to Step %s", async (position, step) => {
  const reason = "This step wrote the change that reached the final patch";
  // The graph page also asks for the run's phases, so the reply is routed by URL: a one-off
  // reply would go to whichever request came first.
  fetchOutcome.mockImplementation(async (url) =>
    Response.json(
      String(url).endsWith("/outcome")
        ? { summary: { start_step: position, start_reason: reason } }
        : { summary: null },
    ),
  );
  openRun("/runs/7/graph");
  const button = await screen.findByRole("button", {
    name: `Start here: Step ${step}`,
    description: reason,
  });
  expect(fetchOutcome).toHaveBeenCalledWith(
    expect.stringMatching(/\/api\/runs\/7\/outcome$/),
    expect.anything(),
  );
  fireEvent.click(button);
  await waitFor(() =>
    expect(currentAddress()).toBe(`/runs/7/graph?step=${step}`),
  );
});

it.each<[string, OutcomeSummary | null | undefined, number]>([
  ["null summary", null, 200],
  ["missing summary", undefined, 200],
  [
    "missing start position",
    { start_reason: "No matching edit recorded" },
    200,
  ],
  ["null start position", { start_step: null }, 200],
  ["a position outside the run", { start_step: 36 }, 200],
  ["missing outcome endpoint", undefined, 404],
])(
  "hides Start here with %s while flag navigation remains available",
  async (_state, summary, status) => {
    fetchOutcome.mockResolvedValueOnce(Response.json({ summary }, { status }));
    openRun();
    await waitFor(() => expect(flagButton("Next").disabled).toBe(false));
    fireEvent.click(flagButton("Next"));
    await waitFor(() => expect(currentAddress()).toBe("/runs/7?step=16"));
    expect(screen.queryByRole("button", { name: /^Start here/ })).toBeNull();
  },
);
