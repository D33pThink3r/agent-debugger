// @vitest-environment jsdom

import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import type { Aen } from "../src/aens";
import type { Step, StepKind, StepResult } from "../src/api";
import GraphFilters, { MatchCount } from "../src/GraphFilters";
import {
  getAvailableChips,
  getDimmed,
  NO_HIGHLIGHT,
  type Highlight,
} from "../src/graphHighlight";
import { getRunStats } from "../src/runStats";
import { resolver, theme } from "../src/theme";

beforeAll(() => {
  // jsdom has no matchMedia, and MantineProvider reads the colour scheme with it.
  window.matchMedia = vi.fn().mockReturnValue({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
});

afterEach(cleanup);

function step(
  position: number,
  kind: StepKind,
  result: StepResult | null,
): Step {
  return { position, kind, text: "", command: null, output: null, result };
}

// Two edits that worked, three commands (one failed, one worked, one unknown) and a
// function call that worked: no step failed except one command, and no message.
const RUN: Aen[] = [
  { kind: "user_input", text: "Fix memset" },
  step(0, "edit", "success"),
  step(1, "edit", "success"),
  step(2, "command", "error"),
  step(3, "command", "success"),
  step(4, "command", null),
  step(5, "function_call", "success"),
];
const STATS = getRunStats(RUN);

// The page's part, as the graph page does it: it keeps the chips that are on, works out
// which chips can be turned on and says how many steps match.
function Page() {
  const [highlight, setHighlight] = useState<Highlight>(NO_HIGHLIGHT);
  const dimmed = getDimmed(
    RUN,
    RUN.map(() => 0),
    highlight,
    null,
  );
  return (
    <MantineProvider theme={theme} cssVariablesResolver={resolver}>
      <GraphFilters
        counts={STATS}
        available={getAvailableChips(RUN, highlight)}
        highlight={highlight}
        onChange={setHighlight}
      />
      <MatchCount
        highlight={highlight}
        matching={dimmed.filter((isDimmed) => !isDimmed).length}
        total={STATS.steps}
      />
    </MantineProvider>
  );
}

function chip(name: string) {
  return screen.getByRole("button", { name });
}

it("shows each chip with the run's total and says whether it's on", () => {
  render(<Page />);
  const error = chip("Error 1");
  expect(error.getAttribute("aria-pressed")).toBe("false");

  fireEvent.click(error);
  expect(error.getAttribute("aria-pressed")).toBe("true");
  // The numbers are the run's totals, so they don't change.
  expect(chip("Command 3")).toBeTruthy();

  fireEvent.click(error);
  expect(error.getAttribute("aria-pressed")).toBe("false");
});

it("disables a chip that matches no step", () => {
  render(<Page />);
  expect(chip("Message 0").hasAttribute("disabled")).toBe(true);
});

it("disables a chip that would match nothing with the other group's chips", () => {
  render(<Page />);
  fireEvent.click(chip("Error 1"));

  // Only a command failed: Function call and Edit can't be added, and keep their totals.
  expect(chip("Function call 1").hasAttribute("disabled")).toBe(true);
  expect(chip("Edit 2").hasAttribute("disabled")).toBe(true);
  expect(chip("Command 3").hasAttribute("disabled")).toBe(false);
  // The other results stay: within a group, chips only add steps.
  expect(chip("Success 4").hasAttribute("disabled")).toBe(false);
});

it("keeps a chip that is on clickable, so it can always be turned off", () => {
  render(<Page />);
  fireEvent.click(chip("Edit 2"));
  fireEvent.click(chip("Command 3"));
  fireEvent.click(chip("Error 1"));
  // Edit and Error together match no step, but Edit is on.
  fireEvent.click(chip("Command 3"));

  const edit = chip("Edit 2");
  expect(edit.getAttribute("aria-pressed")).toBe("true");
  expect(edit.hasAttribute("disabled")).toBe(false);
  fireEvent.click(edit);
  expect(edit.getAttribute("aria-pressed")).toBe("false");
});

it("says how many steps match only while a chip is on", () => {
  render(<Page />);
  const status = screen.getByRole("status");
  expect(status.textContent).toBe("");

  fireEvent.click(chip("Error 1"));
  expect(status.textContent).toBe("1 of 6 steps match");
});

it("puts the chips in a Kind and a Result group", () => {
  render(<Page />);
  expect(screen.getByRole("group", { name: "Kind" })).toBeTruthy();
  expect(screen.getByRole("group", { name: "Result" })).toBeTruthy();
});
