// @vitest-environment jsdom

import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import type { Step } from "../src/api";
import { FileStatePanel } from "../src/FileStatePanel";
import { resolver, theme } from "../src/theme";
import { stubMatchMedia } from "./matchMedia";

beforeAll(() => {
  stubMatchMedia(() => false);
});

afterEach(cleanup);

const steps: Step[] = [
  {
    position: 0,
    kind: "function_call",
    text: "",
    command: "open /repo/app.py",
    // Lines 1 and 2 of 5: lines 3 to 5 were never printed.
    output: "[File: /repo/app.py (5 lines total)]\n1:import os\n2:print(os)",
    result: "success",
  },
  {
    position: 1,
    kind: "command",
    text: "",
    command: "sed -i 's/os/sys/' app.py",
    output: "",
    result: "success",
  },
];

function renderPanel(centre: number, onSelectStep = vi.fn()) {
  render(
    <MantineProvider theme={theme} cssVariablesResolver={resolver}>
      <FileStatePanel
        steps={steps}
        centre={centre}
        onSelectStep={onSelectStep}
        open
        onToggle={() => {}}
      />
    </MantineProvider>,
  );
  return onSelectStep;
}

it("says no file is shown yet while the task is selected", () => {
  renderPanel(0);
  expect(screen.getByText(/no file is shown yet/)).toBeTruthy();
});

it("shows a recorded file's lines and names the lines the log never printed", () => {
  renderPanel(1);
  expect(screen.getByText("Recorded")).toBeTruthy();
  expect(screen.getByText("import os")).toBeTruthy();
  expect(screen.getByText("Lines 3–5 not shown")).toBeTruthy();
  expect(screen.getByText("2 of 5 lines known")).toBeTruthy();
  // Printed by the selected step itself: its button is marked, like the flags' (§1, §2).
  expect(screen.getByText("Printed by")).toBeTruthy();
  const button = screen.getByRole("button", { name: "Step 1" });
  expect(button.getAttribute("aria-current")).toBe("step");
});

it("marks the file unknown after a command that may change it, with its step", () => {
  const onSelectStep = renderPanel(2);
  expect(screen.getByText("Unknown")).toBeTruthy();
  expect(screen.queryByText("import os")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Step 2" }));
  expect(onSelectStep).toHaveBeenCalledWith(2);
});

it("names the step's own file in words, since the rows never move", () => {
  renderPanel(1);
  expect(screen.getByText("This step ·")).toBeTruthy();
});

it("says when a run's source never prints a file", () => {
  // A SWE-chat session reads files without SWE-agent's [File: …] headers.
  const chat: Step[] = [
    { ...steps[0], command: "Read app.py", output: "     1→import os" },
  ];
  render(
    <MantineProvider theme={theme} cssVariablesResolver={resolver}>
      <FileStatePanel
        steps={chat}
        centre={1}
        onSelectStep={() => {}}
        open
        onToggle={() => {}}
      />
    </MantineProvider>,
  );
  expect(screen.getByText(/source doesn't print file views/)).toBeTruthy();
});

it("shows a step's own file's lines again on a later step, after they were hidden", () => {
  const view = (n: number) => ({
    ...steps[0],
    output: `[File: /repo/app.py (5 lines total)]\n${n}:line ${n}`,
  });
  const twoViews: Step[] = [view(1), view(2)];
  const Panel = ({ centre }: { centre: number }) => (
    <MantineProvider theme={theme} cssVariablesResolver={resolver}>
      <FileStatePanel
        steps={twoViews}
        centre={centre}
        onSelectStep={() => {}}
        open
        onToggle={() => {}}
      />
    </MantineProvider>
  );
  const { rerender } = render(<Panel centre={1} />);
  fireEvent.click(screen.getByRole("button", { name: "Hide lines" }));
  expect(screen.getByRole("button", { name: "Show lines" })).toBeTruthy();
  rerender(<Panel centre={2} />);
  expect(screen.getByRole("button", { name: "Hide lines" })).toBeTruthy();
});
