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
  pathGuessed: boolean; // the edit's own output shows no file, so the path is the last file shown before it
  oldLines: string[] | null; // null when not every old line is known
  origin: EditOrigin;
}

// Whether the edit changed the file. The importer decides this from the output (#35).
export type EditApplied = "yes" | "no" | "unknown";

function getApplied(step: Step): EditApplied {
  if (step.result === "success") return "yes";
  if (step.result === "error") return "no";
  return "unknown";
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

/** The original code in the output of a rejected edit, or undefined if it isn't there. */
function getOriginalView(step: Step): FileView | undefined {
  const output = step.output ?? "";
  const original = output.indexOf(ORIGINAL_CODE);
  // Only a rejected edit prints it. Elsewhere the text could be part of a file.
  if (getApplied(step) !== "no" || original === -1) return undefined;
  // The view before this text shows the file as if the edit had been applied.
  return parseFileViews(output.slice(original)).at(0);
}

/** The file an edit changes and the lines it replaces, found in the outputs of the run. */
function getEditSource(
  steps: Step[],
  index: number,
  edit: EditCommand,
): EditSource {
  const step = steps[index];
  // Each earlier step's last file view, the nearest step first. Parsed once.
  const earlierViews = steps
    .slice(0, index)
    .reverse()
    .map(getLastView)
    .filter((view) => view !== undefined);
  const ownView = parseFileViews(step.output ?? "").at(0);
  const path = ownView?.path ?? earlierViews.at(0)?.path ?? null;
  const pathGuessed = ownView === undefined && path !== null;

  const originalView = getOriginalView(step);
  const view = originalView ?? earlierViews.find((v) => v.path === path);

  const oldLines = view === undefined ? null : pickLines(view, edit);
  // A partial list would look like a complete diff, so it counts as unknown.
  if (oldLines === null)
    return { path, pathGuessed, oldLines, origin: "unknown" };
  return {
    path,
    pathGuessed,
    oldLines,
    origin: originalView ? "recorded" : "reconstructed",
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
  pathGuessed: boolean;
  origin: EditOrigin;
  start: number;
  end: number;
  lines: DiffLine[];
  added: number;
  removed: number | null; // null when the old lines are unknown
  applied: EditApplied;
}

/** The diff of an edit step, or null if the step isn't an edit we can read. */
export function getEditDiff(steps: Step[], index: number): EditDiff | null {
  const step = steps[index];
  const edit = step.command == null ? null : parseEditCommand(step.command);
  if (edit === null) return null;

  const { path, pathGuessed, oldLines, origin } = getEditSource(
    steps,
    index,
    edit,
  );
  // Without the old lines, every new line counts as added.
  const lines =
    oldLines === null
      ? edit.newLines.map((text): DiffLine => ({ sign: "+", text }))
      : diffLines(oldLines, edit.newLines);

  return {
    path,
    pathGuessed,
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
    applied: getApplied(step),
  };
}

const APPLIED_LABELS: Record<EditApplied, string | null> = {
  yes: null, // the normal case needs no words
  no: "Not applied",
  unknown: "Not recorded whether it was applied",
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** One line about an edit, like "Lines 20–24 · 1 added, 1 removed". */
export function getEditSummary(diff: EditDiff): string {
  const { start, end, added, removed, applied } = diff;
  return [
    start === end ? `Line ${start}` : `Lines ${start}–${end}`,
    // Without the old lines, "added" would also count lines the edit only repeats.
    removed === null
      ? `${plural(added, "new line")}, removed lines not recorded`
      : `${added} added, ${removed} removed`,
    APPLIED_LABELS[applied],
  ]
    .filter((part) => part !== null)
    .join(" · ");
}
