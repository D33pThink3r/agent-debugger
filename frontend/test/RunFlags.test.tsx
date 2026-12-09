// @vitest-environment jsdom

import { MantineProvider } from "@mantine/core";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import {
  listFlags,
  setFlagVerdict,
  type Analysis,
  type Flag,
  type Phase,
} from "../src/api";
import { createRef, useMemo, useState, type Ref } from "react";
import { mergeFindings } from "../src/findings";
import { flagEntryId, useRunFlags } from "../src/flags";
import { RunFlags, type FlagPanelHandle } from "../src/RunFlags";
import { resolver, theme } from "../src/theme";
import type { AnalysisState } from "../src/useAnalysis";
import { stubMatchMedia } from "./matchMedia";

vi.mock("../src/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/api")>()),
  listFlags: vi.fn(),
  setFlagVerdict: vi.fn(),
}));
vi.mock("../src/loginStore", () => ({ useLoginState: () => "logged-in" }));

beforeAll(() => {
  stubMatchMedia(() => false);
});

afterEach(cleanup);

// No analysis for the run: the panel's top says so, and the flags are the backend's.
const NO_ANALYSIS: AnalysisState = {
  view: { kind: "no-reference", text: "No reference fix, so no analysis" },
  answer: null,
  phases: null,
  analyse: vi.fn(),
  retry: vi.fn(),
  syncPhases: vi.fn(),
};

function RunFlagsPanel({
  onSelectStep,
  panelRef,
  analysis = null,
  phases = null,
}: {
  onSelectStep: (step: number) => void;
  panelRef?: Ref<FlagPanelHandle>;
  analysis?: Analysis | null;
  phases?: Phase[] | null;
}) {
  const flags = useRunFlags(7);
  const findings = useMemo(
    () => mergeFindings(flags.flags, analysis, phases),
    [flags.flags, analysis, phases],
  );
  const [open, setOpen] = useState(true);
  return (
    <RunFlags
      ref={panelRef}
      findings={findings}
      status={flags.status}
      onRetry={flags.onRetry}
      onSaved={flags.onSaved}
      analysis={NO_ANALYSIS}
      onOffTrack={vi.fn()}
      centre={17}
      onSelectStep={onSelectStep}
      open={open}
      onToggle={() => setOpen((current) => !current)}
    />
  );
}

// The panel's merged flags: the items of its outer list, not the source lines inside them.
function flagRows() {
  return [
    ...document.querySelectorAll('ul[role="list"] > li[aria-labelledby]'),
  ];
}

function renderPanel(props: Parameters<typeof RunFlagsPanel>[0]) {
  render(
    <MantineProvider theme={theme} cssVariablesResolver={resolver} env="test">
      <MemoryRouter>
        <RunFlagsPanel {...props} />
      </MemoryRouter>
    </MantineProvider>,
  );
}

const CONCERN: Flag = {
  id: 1,
  detector: "ai_phases",
  step_positions: [
    20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35,
  ],
  summary: "Steps 21–36 repeat an invalid edit and never fix the syntax error.",
  verdict: null,
};
const REJECTED: Flag = {
  id: 2,
  detector: "rejected_edits",
  step_positions: [
    15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33,
    34,
  ],
  summary:
    "The editor rejected 20 edit attempts in rangeslider.py, Steps 16 to 35.",
  verdict: null,
};

it("merges a rule's flag into the AI concern about almost the same steps, with one verdict for both", async () => {
  vi.mocked(listFlags).mockResolvedValue([CONCERN, REJECTED]);
  vi.mocked(setFlagVerdict).mockImplementation(async (id, verdict) => ({
    ...(id === CONCERN.id ? CONCERN : REJECTED),
    verdict,
  }));
  const selectStep = vi.fn();
  renderPanel({ onSelectStep: selectStep });

  const row = (await screen.findByText(CONCERN.summary)).closest("li")!;
  // One flag: the AI concern leads, the rule is one of its sources.
  expect(flagRows()).toEqual([row]);
  expect(
    within(row).getByRole("heading", { level: 3, name: "AI concern" }),
  ).toBeTruthy();
  const sources = within(row).getByRole("list", { name: "Also found by" });
  expect(within(sources).getByText(/Rejected edits/)).toBeTruthy();
  expect(within(sources).getByText("(Steps 16 to 35)")).toBeTruthy();
  // Two sources found it.
  expect(within(row).getByText("Found by 2 sources")).toBeTruthy();
  // The evidence is the AI concern's phase: steps 21 to 36.
  expect(within(row).queryByRole("button", { name: "Step 16" })).toBeNull();
  fireEvent.click(within(row).getByRole("button", { name: "Step 21" }));
  expect(selectStep).toHaveBeenCalledWith(21);

  fireEvent.click(within(row).getByRole("button", { name: "Confirm all" }));
  expect(await within(row).findByRole("button", { name: "Undo" })).toBeTruthy();
  expect(setFlagVerdict).toHaveBeenCalledWith(CONCERN.id, "confirmed");
  expect(setFlagVerdict).toHaveBeenCalledWith(REJECTED.id, "confirmed");
});

it("hides the flags under their heading, and a merged rule's badge shows its flag again", async () => {
  vi.mocked(listFlags).mockResolvedValue([CONCERN, REJECTED]);
  // jsdom doesn't scroll; the reveal scrolls the flag into view.
  HTMLElement.prototype.scrollIntoView = vi.fn();
  const panel = createRef<FlagPanelHandle>();
  renderPanel({ onSelectStep: vi.fn(), panelRef: panel });
  const summary = await screen.findByText(CONCERN.summary);

  // jsdom applies no CSS, so the button's name holds both of its words.
  const hide = screen.getByRole("button", { name: /Hide flags/ });
  fireEvent.click(hide);
  expect(hide.getAttribute("aria-expanded")).toBe("false");
  expect(summary.closest("[hidden]")).not.toBeNull();
  // The heading and the count stay, so the panel says what it holds.
  expect(screen.getByRole("heading", { name: "Flags" })).toBeTruthy();
  expect(screen.getByText("1 flag")).toBeTruthy();

  // The card's link names the rule's flag; the merged flag it is in shows and takes focus.
  act(() => panel.current?.reveal(REJECTED.id));
  expect(hide.getAttribute("aria-expanded")).toBe("true");
  expect(summary.closest("[hidden]")).toBeNull();
  expect(document.activeElement?.id).toBe(flagEntryId(CONCERN.id));
  Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
});

it("merges two rules about the same steps, and keeps one about other steps apart", async () => {
  const cascade: Flag = {
    id: 5,
    detector: "error_cascade",
    step_positions: [0, 1, 2, 9],
    summary: "The error first seen at Step 1 came back at Steps 2, 3 and 10",
    verdict: null,
  };
  const rejected: Flag = {
    ...REJECTED,
    id: 6,
    step_positions: [0, 1, 2],
    summary: "The editor rejected 3 edit attempts, Steps 1 to 3.",
  };
  const path: Flag = {
    id: 7,
    detector: "path_not_found",
    step_positions: [14],
    summary: "Step 15 used the path src",
    verdict: null,
  };
  vi.mocked(listFlags).mockResolvedValue([cascade, rejected, path]);
  renderPanel({ onSelectStep: vi.fn() });

  const merged = (await screen.findByText(cascade.summary)).closest("li")!;
  expect(within(merged).getByText("Found by 2 sources")).toBeTruthy();
  expect(
    within(merged).getByRole("heading", { level: 3, name: "Error cascade" }),
  ).toBeTruthy();
  const alone = screen.getByText(path.summary).closest("li")!;
  expect(within(alone).getByText("Found by 1 source")).toBeTruthy();
  // The most-found first.
  expect(flagRows()).toEqual([merged, alone]);
});

it("shows a claim about steps no flag covers as an AI analysis flag, with no verdict", async () => {
  vi.mocked(listFlags).mockResolvedValue([]);
  const analysis: Analysis = {
    off_track_phase: null,
    off_track_steps: null,
    conclusion: "The run tested only one path.",
    claims: [{ text: "The run tested only the string path.", steps: [13, 14] }],
    differently: "The reference fix changed the routing.",
    dropped_claims: 0,
  };
  renderPanel({ onSelectStep: vi.fn(), analysis });

  const row = (await screen.findByText(analysis.claims[0].text)).closest("li")!;
  expect(
    within(row).getByRole("heading", { level: 3, name: "AI analysis" }),
  ).toBeTruthy();
  expect(within(row).getByText("Found by 1 source")).toBeTruthy();
  expect(within(row).queryByRole("button", { name: /^Confirm/ })).toBeNull();
});
