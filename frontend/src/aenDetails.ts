import {
  IconAlertTriangle,
  IconCircleX,
  IconX,
  type TablerIcon,
} from "@tabler/icons-react";
import type { Step } from "./api";
import { plural } from "./text";

// The same pattern as CODE_BLOCK in backend/parse.py.
const CODE_BLOCK = /```[^\n]*\n[\s\S]*?\n?```/g;

/** The agent's stated reason: its text without the command block, or null if it gave none. */
export function getReason(step: Step): string | null {
  // A message has no command, so its text is the content, not a reason.
  if (step.command == null) return null;
  const blocks = [...step.text.matchAll(CODE_BLOCK)];
  const last = blocks[blocks.length - 1];
  if (last === undefined) return null;
  const end = last.index + last[0].length;
  const reason = (step.text.slice(0, last.index) + step.text.slice(end)).trim();
  return reason === "" ? null : reason;
}

export type KeyLineKind = "failing_test" | "error" | "exit_code";

// Everything about one kind of key line in one place: the rules that find it, its icon,
// the badge text, and what a screen reader hears before the line. Icon + words, never
// colour alone. Checked in order, so a failing test is not also counted as an error.
export const KEY_LINE_KINDS: {
  kind: KeyLineKind;
  patterns: RegExp[]; // a line is this kind if any pattern matches
  icon: TablerIcon;
  badge: (n: number) => string;
  lineLabel: string;
}[] = [
  {
    kind: "failing_test",
    patterns: [
      // pytest: "FAILED tests/a.py::test_x" and "a.py::test_x FAILED"
      /^FAILED \S|::\S+ FAILED\b/,
      // unittest: "FAIL: test_x (...)", "ERROR: runTest (...)"
      /^(?:FAIL|ERROR): (?:test\w*|runTest) \(/,
    ],
    icon: IconX,
    badge: (n) => plural(n, "failing test"),
    lineLabel: "Failing test",
  },
  {
    // A traceback counts once, by its last line ("TypeError: ..."), not also by its
    // "Traceback (most recent call last)" header. "E   " is pytest's prefix for the same line.
    kind: "error",
    patterns: [
      // "TypeError: x", "E   AssertionError: x", a bare "AssertionError"
      /^\s*(?:E\s+)?(?:\w+\.)*\w+(?:Error|Exception)(?::|$)/,
      // an exception with a module path but another ending: "django...ImproperlyConfigured: x".
      // The path is lowercase, as Python modules are, so a log prefix like "WARNING.Foo: x" doesn't match.
      /^\s*(?:E\s+)?(?:[a-z_]\w*\.)+[A-Z]\w*: /,
      // built-in exceptions that don't end in Error
      /^\s*(?:E\s+)?(?:StopIteration|KeyboardInterrupt|SystemExit|GeneratorExit)\b/,
      // "Error: x", "error: could not compile", Rust's "error[E0308]: x"
      /^(?:Error|ERROR|error)(?:\[\w+\])?: /,
      // pytest collection error: "ERROR tests/a.py - ImportError"
      /^ERROR \S+ - /,
      // "make: *** [all] Error 2"
      /^make(?:\[\d+\])?: \*\*\* /,
      // "bash: foo: command not found"
      /: command not found$/,
      // Errors any command or tool reports, as backend/result.py counts them for both
      // (COMMAND_ERROR, FUNCTION_CALL_ERROR); keep in sync with it.
      // "cat: a.py: No such file or directory", "awk: cannot open a.py (No such file or
      // directory)". Only at the end of a line, so source code that mentions it isn't marked.
      /(?:: |\()No such file or directory\)?$/,
      // "Usage: open <file> [<line_number>]", after a call with wrong arguments
      /^Usage: /,
    ],
    icon: IconAlertTriangle,
    badge: (n) => plural(n, "error"),
    lineLabel: "Error",
  },
  {
    kind: "exit_code",
    patterns: [
      /\bexit(?:ed with)? (?:code|status):? *[1-9]|non-zero exit status/i,
    ],
    icon: IconCircleX,
    badge: () => "Non-zero exit",
    lineLabel: "Non-zero exit",
  },
];

// SWE-agent's own tool errors (#10). They count only for function calls, as in
// FUNCTION_CALL_ERROR in backend/result.py (keep in sync), so a command that prints
// "File config.yaml not found" isn't marked where its result doesn't say Error.
const TOOL_ERROR_PATTERNS = [
  // "File a.py not found", "Directory src not found"
  /^(?:File|Directory) .*not found$/,
  // "No matches found for "x" in src", from search_dir, search_file and find_file
  /^No matches found/,
];

export interface OutputKeyLines {
  lines: string[]; // the output split into lines
  byLine: Map<number, KeyLineKind>; // line number (from 0) mapped to its kind
  counts: Map<KeyLineKind, number>; // how many of each kind, for the badges
}

/**
 * A text's lines (output or stderr), its key lines, and how many of each kind it has.
 * A recorded exit code of 0 wins over "exit code N" lines, so they are not marked.
 * toolErrors adds SWE-agent's tool errors, for a function call's returned value.
 */
export function getKeyLines(
  text: string | null | undefined,
  exitCode: number | null | undefined,
  toolErrors = false,
): OutputKeyLines {
  // A final newline ends the last line; it doesn't start an empty one.
  const lines = text?.replace(/\n$/, "").split("\n") ?? [];
  const byLine = new Map<number, KeyLineKind>();
  const counts = new Map<KeyLineKind, number>();
  lines.forEach((line, i) => {
    const kind =
      KEY_LINE_KINDS.find((k) => k.patterns.some((p) => p.test(line)))?.kind ??
      (toolErrors && TOOL_ERROR_PATTERNS.some((p) => p.test(line))
        ? "error"
        : undefined);
    if (!kind) return;
    // A recorded exit code wins: with 0, an "exit code 137" line in the output is not a failure.
    if (kind === "exit_code" && exitCode === 0) return;
    byLine.set(i, kind);
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  });
  return { lines, byLine, counts };
}

/** The step's output lines, its key lines, and how many of each kind it has. */
export function getOutputKeyLines(step: Step): OutputKeyLines {
  const keyLines = getKeyLines(
    step.output,
    step.exit_code,
    step.kind === "function_call",
  );
  // A recorded non-zero exit code counts even when no output line mentions it. Only here:
  // the step's badges and the Output header show it once, not again for stderr.
  const { counts } = keyLines;
  if (
    step.exit_code != null &&
    step.exit_code !== 0 &&
    !counts.has("exit_code")
  ) {
    counts.set("exit_code", 1);
  }
  return keyLines;
}

// Output this short shows on the card itself; longer output gets "Where should I look?"
// (#65, Where to look decisions 1 and 2). The same numbers as SHORT_MAX_LINES and
// SHORT_MAX_CHARS in backend/hints.py; keep them in sync.
export const SHORT_OUTPUT = { lines: 4, chars: 200 } as const;

// A blank line holds only these, as BLANK_CHARS in backend/hints.py: ASCII whitespace, since
// JavaScript and Python disagree on some other Unicode spaces.
const BLANK_LINE = /^[ \t\r\f\v]*$/;

// A text without its whole blank lines at the start and the end; blank lines inside stay.
function trimBlankLines(text: string): string {
  const lines = text.split("\n");
  const isBlank = (line: string) => BLANK_LINE.test(line);
  let start = 0;
  let end = lines.length;
  while (start < end && isBlank(lines[start])) start++;
  while (end > start && isBlank(lines[end - 1])) end--;
  return lines.slice(start, end).join("\n");
}

/**
 * What the card shows of a step's output: its stdout, then its stderr when recorded, each
 * without blank lines at its start and end. Empty strings where there is nothing.
 */
export function getShownOutput(step: Step): { stdout: string; stderr: string } {
  return {
    stdout: trimBlankLines(step.output ?? ""),
    stderr: trimBlankLines(step.stderr ?? ""),
  };
}

/**
 * Whether a step's output is long: more than SHORT_OUTPUT.lines lines or SHORT_OUTPUT.chars
 * characters, stdout and stderr counted together (as backend/hints.is_long_output). Characters
 * are counted by code point, as Python's len() counts them, not by UTF-16 unit (an emoji is
 * one character, not two).
 */
export function isLongOutput(step: Step): boolean {
  const { stdout, stderr } = getShownOutput(step);
  const shown = [stdout, stderr].filter((text) => text !== "").join("\n");
  if (shown === "") return false;
  return (
    shown.split("\n").length > SHORT_OUTPUT.lines ||
    [...shown].length > SHORT_OUTPUT.chars
  );
}

/**
 * Whether the AI can be asked where to look in a step's output (#65): any kind but an edit,
 * a result other than Error, and long output. As backend/hints.can_hint.
 */
export function canAskWhereToLook(step: Step): boolean {
  return step.kind !== "edit" && step.result !== "error" && isLongOutput(step);
}

// Long output collapses its middle (design-principles.md, Command AEN decisions #8):
// the start says what the command did, and errors and tracebacks come at the end.
const COLLAPSE_OVER = 50; // lines; the longest nebius output so far is 22
const KEEP_LINES = 20; // shown at the start and at the end

/**
 * The lines a long output hides, as Array.slice positions: start is the first hidden
 * line, end the first visible line after them. Null when the output is short enough
 * to show whole.
 */
export function getHiddenRange(
  lineCount: number,
): { start: number; end: number } | null {
  if (lineCount <= COLLAPSE_OVER) return null;
  return { start: KEEP_LINES, end: lineCount - KEEP_LINES };
}
