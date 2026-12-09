import { describe, expect, it } from "vitest";
import type { Step } from "../src/api";
import {
  canAskWhereToLook,
  getShownOutput,
  isLongOutput,
} from "../src/aenDetails";

// A command step with this output, Unknown like most nebius commands.
function step(output: string | null, extra: Partial<Step> = {}): Step {
  return {
    position: 3,
    kind: "command",
    text: "",
    command: "ls",
    output,
    result: "unknown",
    ...extra,
  };
}

const lines = (n: number) =>
  Array.from({ length: n }, (_, i) => `line ${i + 1}`).join("\n");

// The rule of #65, Where to look decision 1, as backend/hints.is_long_output has it.
describe("isLongOutput", () => {
  it("keeps 4 lines short and makes 5 long", () => {
    expect(isLongOutput(step(lines(4)))).toBe(false);
    expect(isLongOutput(step(lines(5)))).toBe(true);
  });

  it("makes 200 characters short and 201 long, on one line", () => {
    expect(isLongOutput(step("x".repeat(200)))).toBe(false);
    expect(isLongOutput(step("x".repeat(201)))).toBe(true);
  });

  it("doesn't count blank lines at the start and end, but counts them inside", () => {
    expect(isLongOutput(step(`\n\n${lines(4)}\n\n\n`))).toBe(false);
    expect(isLongOutput(step("a\n\nb\n\nc"))).toBe(true);
  });

  it("counts stdout and stderr together", () => {
    expect(isLongOutput(step(lines(3), { stderr: "warn 1\nwarn 2" }))).toBe(
      true,
    );
  });

  it("counts an emoji as one character, as the backend does", () => {
    expect(isLongOutput(step("😀".repeat(200)))).toBe(false);
    expect(isLongOutput(step("😀".repeat(201)))).toBe(true);
  });

  it("counts a line of only a no-break space, as the backend does", () => {
    expect(isLongOutput(step(`${lines(4)}\n `))).toBe(true);
  });

  it("finds no output long", () => {
    expect(isLongOutput(step(null))).toBe(false);
    expect(isLongOutput(step("  \n\n"))).toBe(false);
  });
});

describe("getShownOutput", () => {
  it("trims blank lines around stdout and stderr", () => {
    expect(getShownOutput(step("\nok\n", { stderr: "\n  \nwarn\n" }))).toEqual({
      stdout: "ok",
      stderr: "warn",
    });
  });
});

describe("canAskWhereToLook", () => {
  it("allows a long Unknown command and a long Success function call", () => {
    expect(canAskWhereToLook(step(lines(10)))).toBe(true);
    expect(
      canAskWhereToLook(
        step(lines(10), { kind: "function_call", result: "success" }),
      ),
    ).toBe(true);
  });

  it("refuses edits, Error steps and short output", () => {
    expect(canAskWhereToLook(step(lines(10), { kind: "edit" }))).toBe(false);
    expect(canAskWhereToLook(step(lines(10), { result: "error" }))).toBe(false);
    expect(canAskWhereToLook(step(lines(2)))).toBe(false);
  });
});
