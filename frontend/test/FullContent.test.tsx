// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import type { Step } from "../src/api";
import { getEditDiff } from "../src/editDiff";
import { FullContent } from "../src/FullContent";
import { resolver, theme } from "../src/theme";

beforeAll(() => {
  // jsdom has neither, and Mantine's popup uses both.
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

afterEach(cleanup);

function renderEdit(oldLines: string[], newLines: string[]) {
  const steps: Step[] = [
    {
      position: 1,
      kind: "command",
      text: "",
      command: "open file.py",
      output: [
        `[File: /repo/file.py (${oldLines.length} lines total)]`,
        ...oldLines.map((line, i) => `${i + 1}:${line}`),
      ].join("\n"),
      result: "success",
    },
    {
      position: 2,
      kind: "edit",
      text: "",
      command: [`edit 1:${oldLines.length}`, ...newLines, "end_of_edit"].join(
        "\n",
      ),
      output: "",
      result: "success",
    },
  ];
  render(
    <MantineProvider theme={theme} cssVariablesResolver={resolver}>
      <FullContent
        aen={steps[1]}
        diff={getEditDiff(steps, 1)}
        total={2}
        opened
        onClose={() => {}}
        returnFocusRef={{ current: null }}
        onPrevious={null}
        onNext={null}
      />
    </MantineProvider>,
  );
  // The popup is rendered in a portal, outside the render container.
  return document.body;
}

// Every element that marks text as changed.
const MARKS = "del, ins";

// The diff's lines: each one is a row of the popup's only code block.
function diffRows(body: HTMLElement) {
  return [...(body.querySelector("pre")?.children ?? [])];
}

describe("the Full content diff", () => {
  it("marks only the changed word of a one-word edit with <del> and <ins>", () => {
    const body = renderEdit(["    return total + 1"], ["    return count + 1"]);

    const dels = body.querySelectorAll("del");
    const inses = body.querySelectorAll("ins");
    expect(dels).toHaveLength(1);
    expect(inses).toHaveLength(1);
    expect(dels[0].textContent).toBe("total");
    expect(inses[0].textContent).toBe("count");

    // The rest of each line is there as unmarked text.
    const [oldRow, newRow] = diffRows(body);
    expect(oldRow.textContent).toBe("-Removed:     return total + 1");
    expect(newRow.textContent).toBe("+Added:     return count + 1");
    expect(oldRow.querySelectorAll(MARKS)).toHaveLength(1);
    expect(newRow.querySelectorAll(MARKS)).toHaveLength(1);
    expect(oldRow.contains(dels[0])).toBe(true);
    expect(newRow.contains(inses[0])).toBe(true);
  });

  it("shows a word-marked new line right under the line it rewrites", () => {
    const body = renderEdit(
      ["x = 1", "# Create a config with the required parameters"],
      ["print(a)", "# Create a config resolver with the required parameters"],
    );
    expect(diffRows(body).map((row) => row.textContent)).toEqual([
      "-Removed: x = 1",
      "+Added: print(a)",
      "-Removed: # Create a config with the required parameters",
      "+Added: # Create a config resolver with the required parameters",
    ]);
  });

  it("marks a change of indentation", () => {
    const body = renderEdit(["  x = 1"], ["    x = 1"]);
    expect([...body.querySelectorAll("del")].map((e) => e.textContent)).toEqual(
      ["  "],
    );
    expect([...body.querySelectorAll("ins")].map((e) => e.textContent)).toEqual(
      ["    "],
    );
  });

  it("shows a full rewrite as plain removed and added lines", () => {
    const body = renderEdit(["x = 1"], ["print(y)"]);
    expect(body.querySelectorAll(MARKS)).toHaveLength(0);
    expect(diffRows(body).map((row) => row.textContent)).toEqual([
      "-Removed: x = 1",
      "+Added: print(y)",
    ]);
  });

  it("shows pure additions and deletions as plain lines", () => {
    const body = renderEdit(["a = 1", "b = 2"], ["a = 1", "c = 3", "d = 4"]);
    // b = 2 → c = 3 is a pair with too little in common; d = 4 has no pair.
    expect(body.querySelectorAll(MARKS)).toHaveLength(0);
    expect(diffRows(body).map((row) => row.textContent)).toEqual([
      " a = 1",
      "-Removed: b = 2",
      "+Added: c = 3",
      "+Added: d = 4",
    ]);
  });
});
