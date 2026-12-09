// @vitest-environment jsdom
import { MantineProvider } from "@mantine/core";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Analysis, RunPhases } from "../src/api";
import { AnalyseAgainButton, AnalysisSummary } from "../src/AnalysisSummary";
import { NEEDS_PHASES_TEXT, type AnalysisView } from "../src/analysisView";
import { useLoginState } from "../src/loginStore";
import type { AnalysisState } from "../src/useAnalysis";

vi.mock("../src/loginStore", () => ({ useLoginState: vi.fn() }));

const ANALYSIS: Analysis = {
  off_track_phase: 1,
  off_track_steps: [4, 6],
  conclusion: "The run stopped after its edit broke the parser.",
  claims: [
    { text: "The edit changed the parser's error path.", steps: [3, 4] },
    { text: "The test was never run again.", steps: [6] },
  ],
  differently: "The reference fix checked the parser before it edited it.",
  dropped_claims: 0,
};

// The analysis state the panel is given, with each action a spy.
function state(view: AnalysisView): AnalysisState {
  return {
    view,
    answer: null,
    phases: null,
    analyse: vi.fn(),
    retry: vi.fn(),
    syncPhases: vi.fn(),
  };
}

function renderPanel(
  view: AnalysisView,
  { phases = null }: { phases?: RunPhases | null } = {},
) {
  const props = {
    state: { ...state(view), phases },
    onOffTrack: vi.fn(),
  };
  render(
    <MantineProvider env="test">
      <MemoryRouter initialEntries={["/runs/7/run"]}>
        {/* In the Flags panel, Analyse again sits in the heading row beside the summary. */}
        <AnalyseAgainButton state={props.state} />
        <AnalysisSummary {...props} />
      </MemoryRouter>
    </MantineProvider>,
  );
  return props;
}

beforeEach(() => {
  window.matchMedia = vi.fn().mockReturnValue({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  vi.mocked(useLoginState).mockReturnValue("logged-in");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("shows the heading with the AI analysis name", () => {
  renderPanel({ kind: "ready", text: null });
  expect(screen.getByRole("heading", { name: "AI analysis" })).toBeTruthy();
});

it("asks before it starts the analysis from the Analyse run button", async () => {
  const props = renderPanel({ kind: "ready", text: null });
  fireEvent.click(screen.getByRole("button", { name: "Analyse run" }));
  const dialog = await screen.findByRole("dialog", { name: "Analyse run?" });
  // Nothing starts until the visitor says so; Cancel is focused, so Enter keeps what is there.
  expect(props.state.analyse).not.toHaveBeenCalled();
  await waitFor(() =>
    expect(document.activeElement).toBe(
      within(dialog).getByRole("button", { name: "Cancel" }),
    ),
  );
  fireEvent.click(within(dialog).getByRole("button", { name: "Analyse run" }));
  // The button's handler is the state's analyse, which the panel was given.
  expect(props.state.analyse).toHaveBeenCalledTimes(1);
});

// #64: with no phases, Analyse run finds them first, and the question says so.
it("says the phases are found first when the run has none", async () => {
  const noPhases = {
    status: null,
    answer_state: null,
    progress: 0,
    step_count: 17,
    model: null,
    error: null,
    error_status: null,
    started_at: null,
    finished_at: null,
    phases: null,
    clusters: null,
    returns: null,
    loops: null,
  } satisfies RunPhases;
  renderPanel({ kind: "ready", text: null }, { phases: noPhases });
  fireEvent.click(screen.getByRole("button", { name: "Analyse run" }));
  const dialog = await screen.findByRole("dialog", { name: "Analyse run?" });
  expect(dialog.textContent).toContain(
    "The run has no phases yet, so they are found first.",
  );
});

it("doesn't say the phases are found first while they aren't known", async () => {
  renderPanel({ kind: "ready", text: null });
  fireEvent.click(screen.getByRole("button", { name: "Analyse run" }));
  const dialog = await screen.findByRole("dialog", { name: "Analyse run?" });
  expect(dialog.textContent).not.toContain("found first");
});

it("starts nothing when the confirmation is cancelled", async () => {
  const props = renderPanel({ kind: "ready", text: null });
  fireEvent.click(screen.getByRole("button", { name: "Analyse run" }));
  const dialog = await screen.findByRole("dialog", { name: "Analyse run?" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(props.state.analyse).not.toHaveBeenCalled();
});

it("asks before Analyse again, and says the current analysis is replaced", async () => {
  const props = renderPanel({
    kind: "done",
    analysis: ANALYSIS,
    status: null,
    failed: false,
    running: false,
  });
  fireEvent.click(screen.getByRole("button", { name: "Analyse again" }));
  const dialog = await screen.findByRole("dialog", { name: "Analyse again?" });
  expect(within(dialog).getByText(/replaces the current one/)).toBeTruthy();
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Analyse again" }),
  );
  expect(props.state.analyse).toHaveBeenCalledTimes(1);
});

it("shows the phases first when the run has none", () => {
  renderPanel({ kind: "ready", text: NEEDS_PHASES_TEXT });
  expect(screen.getByText(NEEDS_PHASES_TEXT)).toBeTruthy();
});

it("shows the failure and retries on Try again", () => {
  const text =
    "The analysis could not be loaded. Check the connection and try again";
  const props = renderPanel({ kind: "failed", text });
  expect(screen.getByText(text)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(props.state.retry).toHaveBeenCalledTimes(1);
});

it("asks before Try again replaces a stored analysis after a failed rerun", async () => {
  const props = renderPanel({
    kind: "done",
    analysis: ANALYSIS,
    status: "The new analysis failed",
    failed: true,
    running: false,
  });
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  const dialog = await screen.findByRole("dialog", { name: "Analyse again?" });
  expect(props.state.retry).not.toHaveBeenCalled();
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Analyse again" }),
  );
  expect(props.state.retry).toHaveBeenCalledTimes(1);
});

it("links to the login page when logged out", () => {
  renderPanel({ kind: "logged-out", text: "Log in to analyse this run" });
  const link = screen.getByRole("link", {
    name: "Log in to analyse this run",
  });
  expect(link.getAttribute("href")).toBe("/login");
});

it("shows the no-reference text", () => {
  renderPanel({
    kind: "no-reference",
    text: "No reference fix, so no analysis",
  });
  expect(screen.getByText("No reference fix, so no analysis")).toBeTruthy();
});

it("shows the conclusion and the off-track link of a done analysis, and leaves the claims to the flags", () => {
  const props = renderPanel({
    kind: "done",
    analysis: ANALYSIS,
    status: null,
    failed: false,
    running: false,
  });
  expect(screen.getByText(ANALYSIS.conclusion)).toBeTruthy();
  expect(screen.getByText(ANALYSIS.differently)).toBeTruthy();
  expect(
    screen.getByRole("heading", {
      name: "What the reference fix did differently",
    }),
  ).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "steps 4–6" }));
  expect(props.onOffTrack).toHaveBeenCalledWith(4);

  // Each claim is in the flag about its steps (findings.ts), not here.
  expect(screen.queryByText(ANALYSIS.claims[0].text)).toBeNull();
});

it("offers Analyse again to a logged-in visitor, and not when logged out", () => {
  renderPanel({
    kind: "done",
    analysis: ANALYSIS,
    status: null,
    failed: false,
    running: false,
  });
  expect(screen.getByRole("button", { name: "Analyse again" })).toBeTruthy();
  cleanup();

  vi.mocked(useLoginState).mockReturnValue("logged-out");
  renderPanel({
    kind: "done",
    analysis: ANALYSIS,
    status: null,
    failed: false,
    running: false,
  });
  expect(screen.queryByRole("button", { name: "Analyse again" })).toBeNull();
});
