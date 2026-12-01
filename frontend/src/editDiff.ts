// Edits in the SWE-agent format: a line range, the new lines, and a closing marker.
// The command never holds the old lines; those have to come from the outputs.

import { diffArrays } from "diff";
import type { Step } from "./api";

export interface EditCommand {
  start: number; // the first line to replace, counted from 1
  end: number; // the last line to replace
  newLines: string[]; // empty when the edit only deletes lines
}

const RANGE = /^edit (\d+):(\d+)\s*$/;
const END_MARKER = "end_of_edit";

/** The range and new lines of a SWE-agent edit, or null if the command isn't one. */
export function parseEditCommand(command: string): EditCommand | null {
  const [first, ...rest] = command.split("\n");
  const match = first.match(RANGE);
  if (match === null) return null;

  // The new lines are never trimmed, because indentation matters in Python.
  const marker = rest.lastIndexOf(END_MARKER);
  const newLines = marker === -1 ? rest : rest.slice(0, marker);
  return { start: Number(match[1]), end: Number(match[2]), newLines };
}

// A part of a file that SWE-agent printed in an output.
export interface FileView {
  path: string;
  total: number; // how many lines the whole file has
  lines: Map<number, string>; // line number (from 1) mapped to its text
}

const VIEW_HEADER = /^\[File: (.+) \((\d+) lines total\)\]\s*$/;
const MORE_LINES = /^\(\d+ more lines (?:above|below)\)\s*$/;
// [^] also matches \r, so a Windows line ending doesn't end the view early.
const VIEW_LINE = /^(\d+):([^]*)$/;

/** Every file view in an output, in order. */
export function parseFileViews(output: string): FileView[] {
  const views: FileView[] = [];
  let current: FileView | null = null;

  for (const line of output.split("\n")) {
    const header = line.match(VIEW_HEADER);
    if (header) {
      current = { path: header[1], total: Number(header[2]), lines: new Map() };
      views.push(current);
      continue;
    }
    if (current === null || MORE_LINES.test(line)) continue;

    const numbered = line.match(VIEW_LINE);
    if (numbered) {
      // Without the \r, the same line in a command would look changed.
      current.lines.set(Number(numbered[1]), numbered[2].replace(/\r$/, ""));
    } else {
      current = null; // any other line ends the view
    }
  }
  return views;
}

// Where the old lines come from:
// - recorded: the edit's own output shows the original code
// - reconstructed: an earlier step shows the file, which could have changed since
// - unknown: the log doesn't show every old line
export type EditOrigin = "recorded" | "reconstructed" | "unknown";

export interface EditSource {
  path: string | null;
  oldLines: string[] | null; // null when not every old line is known
  origin: EditOrigin;
  rejected: boolean; // SWE-agent refused the edit, so the file didn't change
}

// SWE-agent prints this before the old code when it rejects an edit.
const ORIGINAL_CODE = "This is the original code before your edit";

/** The last file view in a step's output, or undefined if it has none. */
function getLastView(step: Step): FileView | undefined {
  return parseFileViews(step.output ?? "").at(-1);
}

/** The lines an edit replaces, or null if the view doesn't show all of them. */
function pickLines(view: FileView, edit: EditCommand): string[] | null {
  const picked: string[] = [];
  // Numbers above the view's total don't exist in the file, so nothing is removed there.
  for (let n = edit.start; n <= Math.min(edit.end, view.total); n++) {
    const line = view.lines.get(n);
    // An empty line is "", so only undefined means the line is missing.
    if (line === undefined) return null;
    picked.push(line);
  }
  return picked;
}

/** The file an edit changes and the lines it replaces, found in the outputs of the run. */
export function getEditSource(steps: Step[], index: number): EditSource {
  const step = steps[index];
  const output = step.output ?? "";
  const original = output.indexOf(ORIGINAL_CODE);
  const rejected = original !== -1;

  const edit = step.command == null ? null : parseEditCommand(step.command);
  if (edit === null) {
    return { path: null, oldLines: null, origin: "unknown", rejected };
  }

  const earlier = steps.slice(0, index).reverse(); // the nearest step first
  const ownView = parseFileViews(output).at(0);
  const path =
    ownView?.path ??
    earlier.map(getLastView).find((view) => view !== undefined)?.path ??
    null;
  if (path === null) {
    return { path, oldLines: null, origin: "unknown", rejected };
  }

  // A rejected edit: the view after the original-code text is the old code. The one before
  // it shows the file as if the edit had been applied.
  const view = rejected
    ? parseFileViews(output.slice(original)).at(0)
    : earlier.map(getLastView).find((v) => v?.path === path);

  const oldLines = view === undefined ? null : pickLines(view, edit);
  // A partial list would look like a complete diff, so it counts as unknown (§3 honesty).
  if (oldLines === null) {
    return { path, oldLines, origin: "unknown", rejected };
  }
  return {
    path,
    oldLines,
    origin: rejected ? "recorded" : "reconstructed",
    rejected,
  };
}

export interface DiffLine {
  sign: "+" | "-" | " ";
  text: string;
}

/** Compares the old and new lines, so lines an edit only repeats count as unchanged. */
function diffLines(oldLines: string[], newLines: string[]): DiffLine[] {
  return diffArrays(oldLines, newLines).flatMap((part) => {
    const sign = part.added ? "+" : part.removed ? "-" : " ";
    return part.value.map((text): DiffLine => ({ sign, text }));
  });
}

export interface EditDiff {
  path: string | null;
  origin: EditOrigin;
  start: number;
  end: number;
  lines: DiffLine[];
  added: number;
  removed: number | null; // null when the old lines are unknown
  rejected: boolean;
  noOutput: boolean; // without an output, nothing says whether the edit was applied
}

/** The diff of an edit step, or null if the step isn't an edit we can read. */
export function getEditDiff(steps: Step[], index: number): EditDiff | null {
  const { command, output } = steps[index];
  const edit = command == null ? null : parseEditCommand(command);
  if (edit === null) return null;

  const { path, oldLines, origin, rejected } = getEditSource(steps, index);
  // Without the old lines, every new line counts as added.
  const lines =
    oldLines === null
      ? edit.newLines.map((text): DiffLine => ({ sign: "+", text }))
      : diffLines(oldLines, edit.newLines);

  return {
    path,
    origin,
    start: edit.start,
    end: edit.end,
    lines,
    added: lines.filter((line) => line.sign === "+").length,
    // 0 would claim that nothing was removed, so unknown stays null.
    removed:
      oldLines === null
        ? null
        : lines.filter((line) => line.sign === "-").length,
    rejected,
    noOutput: output === null,
  };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** One line about an edit, like "Lines 20–24 · 1 added, 1 removed". */
export function getEditSummary(diff: EditDiff): string {
  const { start, end, added, removed, rejected } = diff;
  return [
    start === end ? `Line ${start}` : `Lines ${start}–${end}`,
    // Without the old lines, "added" would also count lines the edit only repeats.
    removed === null
      ? `${plural(added, "new line")}, removed lines not recorded`
      : `${added} added, ${removed} removed`,
    rejected ? "Not applied" : null,
  ]
    .filter((part) => part !== null)
    .join(" · ");
}
