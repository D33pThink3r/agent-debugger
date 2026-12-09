// The files as they were at a step (#16), each labelled by how much the log tells about it.
// The log never holds a whole file: only the views SWE-agent printed (often 100 lines of a
// longer file) and the edits made since. So each file gets an honest label:
// - recorded: the lines are exactly what an output printed, and nothing changed the file since
// - reconstructed: a printed view with the applied edits after it replayed on top
// - unknown: something may have changed the file in a way the log doesn't show
// Pure functions on a run's steps, so they can be tested without a browser.

import type { Step } from "./api";
import {
  getApplied,
  getOriginalView,
  parseEditCommand,
  parseFileViews,
  type EditCommand,
  type EditOrigin,
  type FileView,
} from "./editDiff";

// The same three words as an edit's old lines in Full content (§2 consistency).
export type FileOrigin = EditOrigin;

// Why a file is unknown: an edit whose result wasn't recorded, or a shell command that may
// have changed it (decision 2 in "File-state decisions", docs/design-principles.md).
export type UnknownReason = "edit-result" | "command";

// What one step tells about one file. path null means every file seen so far.
export type FileEvent =
  | { type: "view"; path: string; view: FileView; changed: boolean }
  | { type: "edit"; path: string; edit: EditCommand }
  | { type: "unknown"; path: string | null; reason: UnknownReason }
  | { type: "use"; path: string };

export interface FileState {
  path: string; // as the outputs show it, often absolute: /repo/src/widget.py
  origin: FileOrigin;
  total: number | null; // how many lines the whole file has; null when unknown
  lines: Map<number, string>; // the known lines by number (from 1); empty when unknown
  shownAt: number; // the index of the last step whose output printed the file
  changedAt: number | null; // the last step after shownAt that changed it, or may have
  unknownReason: UnknownReason | null;
  lastUsedAt: number; // the last step that showed, edited or named the file
}

// A function call that makes a file: its view shows the new file, not the old one.
const CREATE = /^create\s/;

// Shell commands that may change files without printing them. Conservative on purpose: a
// file marked unknown that didn't change only costs a label, while a changed file shown as
// recorded would be a false claim. Commands the log can't see into, such as a Python script
// that writes a file, are not caught.
// - change every file seen so far: git commands that rewrite the working tree, and patch
const CHANGES_ALL =
  /\bgit\s+(?:reset|stash|apply|am|merge|pull|rebase|cherry-pick)\b|\bpatch\b/;
// - change the files the command names (or, for a git checkout without one, every file)
const GIT_CHECKOUT = /\bgit\s+(?:checkout|restore)\b/;
const CHANGES_NAMED =
  /\bsed\s[^|;&]*-i|\bperl\s[^|;&]*-i|\b(?:mv|cp|rm|touch|truncate|tee)\s/;
// - a redirect into a file: > or >>, but not 2>&1
const REDIRECT = /(?:^|[^\d&>])>>?\s*([^\s;&|>]+)/g;
// One quote at either end of a token is not part of the path.
const QUOTES = /^['"]|['"]$/g;

/** The seen file a token names: the same path, or a path that ends with "/" and it. */
function matchPath(raw: string, seen: Iterable<string>): string | undefined {
  const token = raw.replace(QUOTES, "").replace(/^\.\//, "").split("::")[0];
  if (!token.includes(".")) return undefined; // a flag or a folder, not a file
  for (const path of seen)
    if (path === token || path.endsWith("/" + token)) return path;
  return undefined;
}

/** Every seen file a command names, in the order it names them. */
function namedPaths(command: string, seen: Iterable<string>): string[] {
  const paths = command
    .split(/\s+/)
    .map((token) => matchPath(token, seen))
    .filter((path) => path !== undefined);
  return [...new Set(paths)];
}

/** The unknown and use events of a shell command. */
function commandEvents(command: string, seen: Set<string>): FileEvent[] {
  if (CHANGES_ALL.test(command))
    return [{ type: "unknown", path: null, reason: "command" }];

  const named = namedPaths(command, seen);
  const changed = new Set<string>();
  if (GIT_CHECKOUT.test(command)) {
    if (named.length === 0)
      return [{ type: "unknown", path: null, reason: "command" }];
    named.forEach((path) => changed.add(path));
  }
  if (CHANGES_NAMED.test(command)) named.forEach((path) => changed.add(path));
  for (const match of command.matchAll(REDIRECT)) {
    const path = matchPath(match[1], seen);
    if (path !== undefined) changed.add(path);
  }

  return named
    .concat([...changed].filter((path) => !named.includes(path)))
    .map((path) =>
      changed.has(path)
        ? { type: "unknown", path, reason: "command" }
        : { type: "use", path },
    );
}

/** The events of an edit on the file it works on. */
function editEvents(
  step: Step,
  edit: EditCommand,
  views: FileView[],
  path: string,
): FileEvent[] {
  const applied = getApplied(step);
  if (applied === "unknown")
    return [{ type: "unknown", path, reason: "edit-result" }];
  if (applied === "no") {
    // A rejected edit prints the file as if it had been applied: only the original code
    // after it shows the real file.
    const original = getOriginalView(step);
    return original
      ? [{ type: "view", path: original.path, view: original, changed: false }]
      : [{ type: "use", path }];
  }
  // An applied edit usually prints the changed file; without that, it is replayed.
  if (views.length === 0) return [{ type: "edit", path, edit }];
  return views.map((view) => ({
    type: "view",
    path: view.path,
    view,
    changed: view.path === path,
  }));
}

/**
 * What each step tells about the files, in step order. Parsed once per run, so moving to
 * another step only folds the events (§4 INP).
 */
export function getFileEvents(steps: Step[]): FileEvent[][] {
  const seen = new Set<string>();
  let openFile: string | null = null; // the file an edit without its own view works on

  return steps.map((step) => {
    const views = parseFileViews(step.output ?? "");
    const command = step.command ?? "";
    const edit = step.kind === "edit" ? parseEditCommand(command) : null;
    let events: FileEvent[];

    if (edit !== null) {
      const path = views[0]?.path ?? openFile;
      events = path === null ? [] : editEvents(step, edit, views, path);
    } else {
      const created = step.kind === "function_call" && CREATE.test(command);
      events = views.map((view) => ({
        type: "view",
        path: view.path,
        view,
        changed: created,
      }));
      if (step.kind === "command") events.push(...commandEvents(command, seen));
    }

    for (const event of events) if (event.path !== null) seen.add(event.path);
    openFile = views.at(-1)?.path ?? openFile;
    return events;
  });
}

/** The lines after an edit: the range replaced, and the lines below it renumbered. */
export function replayEdit(
  lines: Map<number, string>,
  total: number,
  edit: EditCommand,
): { lines: Map<number, string>; total: number } {
  const { start, newLines } = edit;
  // SWE-agent stops a range at the file's end.
  const end = Math.min(edit.end, total);
  const removed = Math.max(0, end - start + 1);
  const shift = newLines.length - removed;

  const result = new Map<number, string>();
  for (const [n, text] of lines) {
    if (n < start) result.set(n, text);
    else if (n > end) result.set(n + shift, text);
  }
  newLines.forEach((text, k) => result.set(start + k, text));
  return { lines: result, total: total + shift };
}

function makeUnknown(
  file: FileState,
  index: number,
  reason: UnknownReason,
): void {
  file.origin = "unknown";
  file.total = null;
  file.lines = new Map();
  file.changedAt = index;
  file.unknownReason = reason;
}

function applyEvent(
  files: Map<string, FileState>,
  event: FileEvent,
  index: number,
): void {
  if (event.path === null) {
    // Only an unknown event names no file.
    if (event.type === "unknown")
      for (const file of files.values()) makeUnknown(file, index, event.reason);
    return;
  }
  const file = files.get(event.path);

  if (event.type === "view") {
    const { view } = event;
    // Two views of an unchanged file add up; after any change only the new one is true.
    const adds =
      file !== undefined &&
      !event.changed &&
      file.origin === "recorded" &&
      file.total === view.total;
    files.set(event.path, {
      path: event.path,
      origin: "recorded",
      total: view.total,
      lines: adds
        ? new Map([...file.lines, ...view.lines])
        : new Map(view.lines),
      shownAt: index,
      changedAt: null,
      unknownReason: null,
      lastUsedAt: index,
    });
    return;
  }
  // A file the outputs never printed has no state to change.
  if (file === undefined) return;
  file.lastUsedAt = index;

  if (event.type === "unknown") makeUnknown(file, index, event.reason);
  else if (event.type === "edit" && file.total !== null) {
    Object.assign(file, replayEdit(file.lines, file.total, event.edit));
    file.origin = "reconstructed";
    file.changedAt = index;
  }
}

/**
 * Every file seen up to and including step `index`, as it was after that step. The file
 * the step itself works on comes first, then the most recently used.
 */
export function getFilesAt(events: FileEvent[][], index: number): FileState[] {
  const files = new Map<string, FileState>();
  // Each fold starts fresh, so no state is shared between two calls.
  events.slice(0, index + 1).forEach((stepEvents, i) => {
    for (const event of stepEvents) applyEvent(files, event, i);
  });

  const ownPaths = (events[index] ?? []).flatMap((event) =>
    event.path === null ? [] : [event.path],
  );
  const rank = (file: FileState) => {
    const own = ownPaths.indexOf(file.path);
    return own === -1 ? ownPaths.length : own;
  };
  return [...files.values()].sort(
    (a, b) => rank(a) - rank(b) || b.lastUsedAt - a.lastUsedAt,
  );
}
