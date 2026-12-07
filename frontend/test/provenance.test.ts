import { describe, expect, it } from "vitest";
import type { Aen } from "../src/aens";
import type { Step, StepKind, StepResult } from "../src/api";
import { getProvenance, type FileAccess } from "../src/provenance";

// The file rules' cases. backend/tests/test_files.py checks backend/files.py, the backend
// copy of these rules, against the same cases: keep the two lists in sync.

const REPRO = "/repo/reproduce.py";
const WIDGET = "/repo/src/widget.py";
const TEST_FILE = "/repo/tests/test_widget.py";
const SYNTAX_ERROR = "Your proposed edit has introduced new syntax error(s)";

function header(path: string, total = 10): string {
  return `[File: ${path} (${total} lines total)]`;
}

type CaseStep = [StepKind, string | null, string | null, StepResult];
type Expected = [string, FileAccess] | null;

const FILE_RULE_CASES: Record<string, [CaseStep[], Expected[]]> = {
  "the output's file view header names the file": [
    [
      [
        "function_call",
        "open src/widget.py",
        header(WIDGET) + "\n1:import os",
        "success",
      ],
    ],
    [[WIDGET, "use"]],
  ],
  "the first header counts when there are several": [
    [
      [
        "function_call",
        "open src/widget.py",
        `${header(WIDGET)}\n${header(REPRO)}`,
        "unknown",
      ],
    ],
    [[WIDGET, "use"]],
  ],
  "an applied edit changes its file": [
    [
      [
        "edit",
        "edit 1:1\nx = 1\nend_of_edit",
        header(WIDGET) + "\nFile updated.",
        "success",
      ],
    ],
    [[WIDGET, "change"]],
  ],
  "a rejected edit only uses its file": [
    [
      [
        "edit",
        "edit 1:1\nx = (\nend_of_edit",
        SYNTAX_ERROR + "\n" + header(WIDGET),
        "error",
      ],
    ],
    [[WIDGET, "use"]],
  ],
  "an edit without a header works on the open file, and an unknown one changes it":
    [
      [
        ["function_call", "open src/widget.py", header(WIDGET), "success"],
        ["command", "ls", "src", "unknown"],
        ["edit", "edit 1:1\nx = 1\nend_of_edit", null, "unknown"],
      ],
      [[WIDGET, "use"], null, [WIDGET, "change"]],
    ],
  "an edit before any file is open touches none": [
    [["edit", "edit 1:1\nx = 1\nend_of_edit", null, "unknown"]],
    [null],
  ],
  "create changes the file it makes": [
    [
      [
        "function_call",
        "create reproduce.py",
        header(REPRO, 1) + "\n1:",
        "success",
      ],
    ],
    [[REPRO, "change"]],
  ],
  "a command names a file already seen": [
    [
      ["function_call", "create reproduce.py", header(REPRO, 1), "success"],
      [
        "command",
        "python reproduce.py",
        "Traceback (most recent call last):",
        "error",
      ],
      ["command", 'python "./reproduce.py"', "ok", "unknown"],
    ],
    [
      [REPRO, "change"],
      [REPRO, "use"],
      [REPRO, "use"],
    ],
  ],
  "a pytest id names the file before '::'": [
    [
      [
        "function_call",
        "open tests/test_widget.py",
        header(TEST_FILE),
        "success",
      ],
      [
        "command",
        "pytest tests/test_widget.py::test_draw -x",
        "1 passed",
        "unknown",
      ],
    ],
    [
      [TEST_FILE, "use"],
      [TEST_FILE, "use"],
    ],
  ],
  "a command naming a file not seen yet touches none": [
    [["command", "python reproduce.py", "ok", "unknown"]],
    [null],
  ],
  "a message or a function call without a header touches none": [
    [
      ["message", null, null, "unknown"],
      ["function_call", 'find_file "widget.py"', "Found 1 matches", "success"],
    ],
    [null, null],
  ],
};

function toAens(steps: CaseStep[]): Aen[] {
  const task: Aen = { kind: "user_input", text: "Fix the bug" };
  return [
    task,
    ...steps.map(([kind, command, output, result], position): Step => ({
      position,
      kind,
      text: "",
      command,
      output,
      result,
    })),
  ];
}

describe("the file rules (also in backend/files.py)", () => {
  it.each(Object.entries(FILE_RULE_CASES))("%s", (_, [steps, expected]) => {
    const files = getProvenance(toAens(steps)).files;
    expect(files[0]).toBeNull(); // the task
    expect(files.slice(1)).toEqual(
      expected.map((e) => (e === null ? null : { path: e[0], access: e[1] })),
    );
  });
});
