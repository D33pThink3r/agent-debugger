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
import { listFlags, setFlagVerdict, type Flag } from "../src/api";
import { createRef, useState, type Ref } from "react";
import { flagEntryId, useRunFlags } from "../src/flags";
import { RunFlags, type FlagPanelHandle } from "../src/RunFlags";
import { resolver, theme } from "../src/theme";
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

function RunFlagsPanel({
  onSelectStep,
  panelRef,
}: {
  onSelectStep: (step: number) => void;
  panelRef?: Ref<FlagPanelHandle>;
}) {
  const flags = useRunFlags(7);
  const [open, setOpen] = useState(true);
  return (
    <RunFlags
      ref={panelRef}
      {...flags}
      centre={17}
      onSelectStep={onSelectStep}
      open={open}
      onToggle={() => setOpen((current) => !current)}
    />
  );
}

it("puts a contained error streak below the rejected edits and keeps its controls available", async () => {
  const streak: Flag = {
    id: 1,
    detector: "error_streak",
    step_positions: [15, 16, 17, 18],
    summary: "Steps 16 to 19 failed one after another",
    verdict: null,
  };
  const rejected: Flag = {
    id: 2,
    detector: "rejected_edits",
    step_positions: [15, 16, 17, 18],
    summary:
      "The editor rejected 4 edit attempts in widget.py, Steps 16 to 19. First error: - E999 SyntaxError: invalid syntax",
    verdict: null,
  };
  const unrelated: Flag = {
    ...streak,
    id: 3,
    step_positions: [20, 21, 22, 23],
    summary: "Steps 21 to 24 failed one after another",
  };
  const partlyCoveredBy: Flag = {
    ...rejected,
    id: 4,
    step_positions: [21, 22, 23],
    summary:
      "The editor rejected 3 edit attempts in widget.py, Steps 22 to 24.",
  };
  vi.mocked(listFlags).mockResolvedValue([
    streak,
    rejected,
    unrelated,
    partlyCoveredBy,
  ]);
  vi.mocked(setFlagVerdict).mockResolvedValue({
    ...streak,
    verdict: "confirmed",
  });
  const selectStep = vi.fn();
  render(
    <MantineProvider theme={theme} cssVariablesResolver={resolver} env="test">
      <MemoryRouter>
        <RunFlagsPanel onSelectStep={selectStep} />
      </MemoryRouter>
    </MantineProvider>,
  );

  const rejectedRow = (await screen.findByText(rejected.summary)).closest(
    "li",
  )!;
  const toggle = within(rejectedRow).getByRole("button", {
    name: "Also found by: error streak",
  });
  expect(toggle).toBeInstanceOf(HTMLButtonElement);
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(screen.getAllByRole("listitem")).toEqual([
    rejectedRow,
    screen.getByText(unrelated.summary).closest("li"),
    screen.getByText(partlyCoveredBy.summary).closest("li"),
  ]);
  expect(screen.getAllByRole("button", { name: "Step 16" })).toHaveLength(1);

  toggle.focus();
  fireEvent.click(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  expect(document.activeElement).toBe(toggle);
  const streakRow = within(rejectedRow)
    .getByText(streak.summary)
    .closest("li")!;
  expect(
    within(streakRow).getByRole("heading", { level: 4, name: "Error streak" }),
  ).toBeTruthy();
  const evidence = within(streakRow).getByRole("button", { name: "Step 17" });
  expect(evidence.getAttribute("aria-current")).toBe("step");
  fireEvent.click(evidence);
  expect(selectStep).toHaveBeenCalledWith(17);

  fireEvent.click(within(streakRow).getByRole("button", { name: "Confirm" }));
  expect(
    await within(streakRow).findByRole("button", { name: "Undo" }),
  ).toBeTruthy();
  expect(setFlagVerdict).toHaveBeenCalledWith(streak.id, "confirmed");
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
});

it("hides the flags under their heading, and a flag badge shows them again", async () => {
  const streak: Flag = {
    id: 5,
    detector: "error_streak",
    step_positions: [3, 4, 5],
    summary: "Steps 4 to 6 failed one after another",
    verdict: null,
  };
  vi.mocked(listFlags).mockResolvedValue([streak]);
  // jsdom doesn't scroll; the reveal scrolls the flag into view.
  HTMLElement.prototype.scrollIntoView = vi.fn();
  const panel = createRef<FlagPanelHandle>();
  render(
    <MantineProvider theme={theme} cssVariablesResolver={resolver} env="test">
      <MemoryRouter>
        <RunFlagsPanel onSelectStep={vi.fn()} panelRef={panel} />
      </MemoryRouter>
    </MantineProvider>,
  );
  const summary = await screen.findByText(streak.summary);

  // jsdom applies no CSS, so the button's name holds both of its words.
  const hide = screen.getByRole("button", { name: /Hide flags/ });
  expect(hide.getAttribute("aria-expanded")).toBe("true");
  fireEvent.click(hide);
  expect(hide.getAttribute("aria-expanded")).toBe("false");
  expect(summary.closest("[hidden]")).not.toBeNull();
  // The heading and the count stay, so the panel says what it holds.
  expect(screen.getByRole("heading", { name: "Flags" })).toBeTruthy();

  act(() => panel.current?.reveal(streak.id));
  expect(hide.getAttribute("aria-expanded")).toBe("true");
  expect(summary.closest("[hidden]")).toBeNull();
  expect(document.activeElement?.id).toBe(flagEntryId(streak.id));
  Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
});

it("puts an error streak below an error cascade that has all its steps", async () => {
  const cascade: Flag = {
    id: 5,
    detector: "error_cascade",
    step_positions: [0, 1, 2, 9],
    summary:
      "The error first seen at Step 1 came back at Steps 2, 3 and 10: ImportError",
    verdict: null,
  };
  const streak: Flag = {
    id: 6,
    detector: "error_streak",
    step_positions: [0, 1, 2],
    summary: "Steps 1 to 3 failed one after another",
    verdict: null,
  };
  vi.mocked(listFlags).mockResolvedValue([cascade, streak]);
  render(
    <MantineProvider theme={theme} cssVariablesResolver={resolver} env="test">
      <MemoryRouter>
        <RunFlagsPanel onSelectStep={vi.fn()} />
      </MemoryRouter>
    </MantineProvider>,
  );

  const cascadeRow = (await screen.findByText(cascade.summary)).closest("li")!;
  expect(screen.getAllByRole("listitem")).toEqual([cascadeRow]);
  expect(
    within(cascadeRow).getByRole("button", {
      name: "Also found by: error streak",
    }),
  ).toBeInstanceOf(HTMLButtonElement);
});

it("labels an AI concern as the AI's, beside a rule's flag, and takes a verdict", async () => {
  const concern: Flag = {
    id: 8,
    detector: "ai_phases",
    step_positions: [4, 5],
    summary: "The agent edited the test file before it read the failure.",
    verdict: null,
  };
  const rule: Flag = {
    id: 9,
    detector: "error_streak",
    step_positions: [0, 1, 2],
    summary: "Steps 1 to 3 failed one after another",
    verdict: null,
  };
  vi.mocked(listFlags).mockResolvedValue([concern, rule]);
  vi.mocked(setFlagVerdict).mockResolvedValue({
    ...concern,
    verdict: "confirmed",
  });
  render(
    <MantineProvider theme={theme} cssVariablesResolver={resolver} env="test">
      <MemoryRouter>
        <RunFlagsPanel onSelectStep={vi.fn()} />
      </MemoryRouter>
    </MantineProvider>,
  );

  const concernRow = (await screen.findByText(concern.summary)).closest("li")!;
  expect(within(concernRow).getByText("AI concern")).toBeTruthy();
  expect(
    within(concernRow).getByRole("heading", { level: 3, name: "AI concern" }),
  ).toBeTruthy();
  expect(within(concernRow).queryByText("Error streak")).toBeNull();
  const ruleRow = screen.getByText(rule.summary).closest("li")!;
  expect(within(ruleRow).getByText("Error streak")).toBeTruthy();
  expect(within(ruleRow).queryByText("AI concern")).toBeNull();
  // The AI concern stays a top-level flag, with its own buttons.
  expect(screen.getAllByRole("listitem")).toEqual([concernRow, ruleRow]);

  fireEvent.click(within(concernRow).getByRole("button", { name: "Confirm" }));
  expect(
    await within(concernRow).findByRole("button", { name: "Undo" }),
  ).toBeTruthy();
  expect(setFlagVerdict).toHaveBeenCalledWith(concern.id, "confirmed");
});
