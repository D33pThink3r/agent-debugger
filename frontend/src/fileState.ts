// The files as they were at a step (#16), each labelled by how much the log tells about it.
// The log never holds a whole file: only the views SWE-agent printed (often 100 lines of a
// longer file) and the edits made since. So each file gets an honest label:
// - recorded: the lines are exactly what outputs printed, and nothing changed the file since
// - reconstructed: a printed view with the applied edits after it replayed on top
// - unknown: something may have changed the file in a way the log doesn't show
// The rules are the "File-state decisions (#16)" in docs/design-principles.md.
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

// Why a file is unknown: an edit with no recorded output (GLOSSARY.md), so whether it was
// applied is unknown; an edit whose command can't be read, so it can't be replayed; or a
// shell command that may have changed it.
export type UnknownReason = "no-output" | "unreadable-edit" | "command";

interface FileBase {
  path: string; // as the outputs show it, often absolute: /repo/src/widget.py
  firstSeenAt: number; // the step that first showed the file: the panel's order
}

export interface KnownLines {
  total: number; // how many lines the whole file has
  lines: Map<number, string>; // the known lines by number, from 1
  shownAt: number[]; // the steps whose views the lines come from, in order
}

export interface RecordedFile extends FileBase, KnownLines {
  origin: "recorded";
}

export interface ReconstructedFile extends FileBase, KnownLines {
  origin: "reconstructed";
  editedAt: number; // the last edit replayed on the lines
}

export interface UnknownFile extends FileBase {
  origin: "unknown";
  reason: UnknownReason;
  changedAt: number; // the step that may have changed it
  editedAt: number | null; // a later edit, which can't make it known again
}

export type FileState = RecordedFile | ReconstructedFile | UnknownFile;

// What one step tells about the files.
export type FileEvent =
  | { type: "view"; path: string; view: FileView; changed: boolean }
  | { type: "edit"; path: string; edit: EditCommand }
  | { type: "unknown"; path: string; reason: UnknownReason }
  | { type: "use"; path: string } // a command that names the file and doesn't change it
  | { type: "unknown-all"; reason: UnknownReason }
  | { type: "shell" }; // any shell command: it could change files the log doesn't name

// A function call that makes a file: its view shows the new file, not the old one.
const CREATE = /^create\s/;

// Shell commands that may change files without printing them (decision 2). Conservative on
// purpose: a file marked unknown that didn't change only costs a label, while a changed file
// shown as recorded would be a false claim. A command counts by its first word, so
// `grep "mock.patch"` doesn't count as patch. A script that writes a file isn't caught.
const SIMPLE_COMMANDS = /;|&&|\|\||\||\n/; // where one command ends and the next begins
// Words that run another command: their options can take values (sudo -u bob, xargs -n 1),
// so the command they run is the first word below that the rules know.
const WRAPPERS = new Set(["sudo", "xargs", "env", "time", "nohup"]);
const CHANGES_NAMED = new Set(["mv", "cp", "rm", "touch", "truncate", "tee"]);
const IN_PLACE = new Set(["sed", "perl"]); // only with -i, -pi, -Ei or --in-place
// Formatters rewrite the files they name, or every file when given a folder or ".".
const FORMATTERS = new Set([
  "black",
  "isort",
  "autopep8",
  "yapf",
  "autoflake",
  "ruff",
  "dos2unix",
  "prettier",
]);
const KNOWN_PROGRAMS = new Set([
  ...CHANGES_NAMED,
  ...IN_PLACE,
  ...FORMATTERS,
  "git",
  "patch",
]);
const PYTHONS = new Set(["python", "python3"]); // python -m black runs black
// A variable set for one command: FOO=1 sed -i …
const ASSIGNMENT = /^\w+=/;
// A heredoc's body is text, not commands: from <<EOF to the line with EOF alone.
const HEREDOC =
  /<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n[ \t]*\2[ \t]*(?=\n|$)/g;
const IN_PLACE_FLAG = /^-[a-zA-Z]*i|^--in-place/;
// git commands that rewrite the working tree; checkout and restore only the files they name
const GIT_CHANGES_ALL = new Set([
  "reset",
  "apply",
  "am",
  "merge",
  "pull",
  "rebase",
  "cherry-pick",
  "revert",
]);
const GIT_READS_STASH = new Set(["list", "show"]);
// A redirect into a file: >, >>, 1>, &>, but not a copy of a stream such as 2>&1.
const REDIRECT = /(?:\d|&)?>>?(?!&)\s*([^\s;&|<>()]+)/g;
// A glob: the files it matches aren't in the log.
const GLOB = /[*?[]/;

/** A token as a path: without quotes, brackets, "./", "../" and a pytest "::test" part. */
function cleanToken(raw: string): string {
  return raw
    .replace(/^[('"]+|[)'"]+$/g, "")
    .replace(/^(?:\.\.?\/)+/, "")
    .split("::")[0];
}

/** Every seen file a token names: the same path, or a path that ends with "/" and it. */
function matchPaths(raw: string, seen: Iterable<string>): string[] {
  const token = cleanToken(raw);
  if (token === "" || token.startsWith("-")) return []; // a flag, not a file
  return [...seen].filter(
    (path) => path === token || path.endsWith("/" + token),
  );
}

/** What one simple command (no ; && || |) does to the seen files. */
function simpleCommandEvents(text: string, seen: Set<string>): FileEvent[] {
  const all: FileEvent[] = [{ type: "unknown-all", reason: "command" }];
  let words = text.trim().split(/\s+/).filter(Boolean);
  while (words.length > 0 && ASSIGNMENT.test(words[0])) words = words.slice(1);
  let viaXargs = false;
  if (words.length > 0 && WRAPPERS.has(cleanToken(words[0]))) {
    const at = words.findIndex((word) => KNOWN_PROGRAMS.has(cleanToken(word)));
    viaXargs = words
      .slice(0, at === -1 ? undefined : at)
      .some((word) => cleanToken(word) === "xargs");
    // A wrapped command the rules don't know only counts for its redirects.
    words = at === -1 ? [""] : words.slice(at);
  }
  if (words.length === 0) return [];
  let program = cleanToken(words[0]);
  let args = words.slice(1);
  if (PYTHONS.has(program) && args.length > 1 && args[0] === "-m") {
    program = args[1];
    args = args.slice(2);
  }
  const named = [...new Set(args.flatMap((arg) => matchPaths(arg, seen)))];

  if (program === "patch" || (FORMATTERS.has(program) && named.length === 0))
    return all;
  const [sub, next] = args;
  const gitCheckout =
    program === "git" && (sub === "checkout" || sub === "restore");
  if (program === "git") {
    if (GIT_CHANGES_ALL.has(sub)) return all;
    if (sub === "stash" && !GIT_READS_STASH.has(next)) return all;
    if (gitCheckout && named.length === 0) return all;
  }

  const changes =
    CHANGES_NAMED.has(program) ||
    FORMATTERS.has(program) ||
    (IN_PLACE.has(program) && args.some((arg) => IN_PLACE_FLAG.test(arg))) ||
    gitCheckout;
  // The files come from a glob or from the previous command, so any file may change.
  if (changes && (viaXargs || args.some((arg) => GLOB.test(arg)))) return all;

  const changed = new Set(changes ? named : []);
  for (const match of text.matchAll(REDIRECT))
    matchPaths(match[1], seen).forEach((path) => changed.add(path));

  return [
    ...[...changed].map((path): FileEvent => ({
      type: "unknown",
      path,
      reason: "command",
    })),
    ...named
      .filter((path) => !changed.has(path))
      .map((path): FileEvent => ({ type: "use", path })),
  ];
}

/** The events of a shell command: what each of its simple commands does, then "shell". */
function commandEvents(command: string, seen: Set<string>): FileEvent[] {
  // Only a heredoc's first line is a command: its redirect (> file) still counts.
  const withoutBodies = command.replace(HEREDOC, (heredoc) =>
    heredoc.slice(0, heredoc.indexOf("\n")),
  );
  return [
    ...withoutBodies
      .split(SIMPLE_COMMANDS)
      .flatMap((text) => simpleCommandEvents(text, seen)),
    { type: "shell" },
  ];
}

/** The events of an edit on the file it works on; edit is null when its command can't be read. */
function editEvents(
  step: Step,
  edit: EditCommand | null,
  views: FileView[],
  path: string,
): FileEvent[] {
  const applied = getApplied(step);
  if (applied === "unknown")
    return [{ type: "unknown", path, reason: "no-output" }];
  if (applied === "no") {
    // A rejected edit prints the file as if it had been applied: only the original code
    // after it shows the real file.
    const original = getOriginalView(step);
    return original
      ? [{ type: "view", path: original.path, view: original, changed: false }]
      : [{ type: "use", path }];
  }
  // An applied edit usually prints the changed file; without that, it is replayed, and an
  // edit that can't be read can't be replayed.
  if (views.length === 0)
    return edit === null
      ? [{ type: "unknown", path, reason: "unreadable-edit" }]
      : [{ type: "edit", path, edit }];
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
    let events: FileEvent[];

    // Every edit step counts as an edit, even one whose command can't be read: its view
    // must never join an older one (decision 1).
    if (step.kind === "edit") {
      // An edit with no file open and none printed changes a file the log never names.
      const path = views[0]?.path ?? openFile;
      const edit = parseEditCommand(command);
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

    for (const event of events) if ("path" in event) seen.add(event.path);
    openFile = views.at(-1)?.path ?? openFile;
    return events;
  });
}

/** Whether any step printed a file: SWE-chat sessions, for one, never do. */
export function hasFileViews(events: FileEvent[][]): boolean {
  return events.some((step) => step.some((event) => event.type === "view"));
}

/** The files step `index` itself shows, edits or names, in order. */
export function getOwnPaths(events: FileEvent[][], index: number): string[] {
  const paths = (events[index] ?? []).flatMap((event) =>
    "path" in event ? [event.path] : [],
  );
  return [...new Set(paths)];
}

/** The lines after an edit: the range replaced, and the lines below it renumbered. */
export function replayEdit(
  lines: Map<number, string>,
  total: number,
  edit: EditCommand,
): { lines: Map<number, string>; total: number } {
  // SWE-agent keeps a range inside the file: at most one line past its end.
  const start = Math.min(edit.start, total + 1);
  const end = Math.min(edit.end, total);
  const removed = Math.max(0, end - start + 1);
  const shift = edit.newLines.length - removed;

  const result = new Map<number, string>();
  for (const [n, text] of lines) {
    if (n < start) result.set(n, text);
    else if (n > end) result.set(n + shift, text);
  }
  edit.newLines.forEach((text, k) => result.set(start + k, text));
  return { lines: result, total: total + shift };
}

interface Fold {
  files: Map<string, FileState>;
  lastShellAt: number; // the last step that ran a shell command, or -1
}

function makeUnknown(
  file: FileState,
  index: number,
  reason: UnknownReason,
): UnknownFile {
  return {
    path: file.path,
    firstSeenAt: file.firstSeenAt,
    origin: "unknown",
    reason,
    changedAt: index,
    editedAt: null,
  };
}

function addView(
  fold: Fold,
  event: Extract<FileEvent, { type: "view" }>,
  index: number,
) {
  const { path, view } = event;
  const before = fold.files.get(path);
  // Two views add up only if nothing could have changed the file between them: no edit,
  // and no shell command, which could run a script that writes it (decision 1).
  const joinsViews =
    before?.origin === "recorded" &&
    !event.changed &&
    before.total === view.total &&
    fold.lastShellAt < before.shownAt[before.shownAt.length - 1];
  const shownAt = joinsViews
    ? [...new Set([...before.shownAt, index])]
    : [index];
  fold.files.set(path, {
    path,
    firstSeenAt: before?.firstSeenAt ?? index,
    origin: "recorded",
    total: view.total,
    lines: joinsViews
      ? new Map([...before.lines, ...view.lines])
      : new Map(view.lines),
    shownAt,
  });
}

function applyEvent(fold: Fold, event: FileEvent, index: number): void {
  const { files } = fold;
  switch (event.type) {
    case "view":
      addView(fold, event, index);
      return;
    case "shell":
      fold.lastShellAt = index;
      return;
    case "unknown-all":
      for (const file of files.values())
        files.set(file.path, makeUnknown(file, index, event.reason));
      return;
    case "use":
      return;
  }
  // A file the outputs never printed has no state to change.
  const file = files.get(event.path);
  if (file === undefined) return;
  if (event.type === "unknown") {
    files.set(file.path, makeUnknown(file, index, event.reason));
  } else if (file.origin === "unknown") {
    files.set(file.path, { ...file, editedAt: index });
  } else {
    files.set(file.path, {
      ...file,
      ...replayEdit(file.lines, file.total, event.edit),
      origin: "reconstructed",
      editedAt: index,
    });
  }
}

/**
 * Every file seen up to and including step `index`, as it was after that step, in the
 * order the run first showed them, so no row moves while stepping (decision 3).
 */
export function getFilesAt(events: FileEvent[][], index: number): FileState[] {
  const fold: Fold = { files: new Map(), lastShellAt: -1 };
  // Each fold starts fresh, so no state is shared between two calls.
  events.slice(0, index + 1).forEach((stepEvents, i) => {
    for (const event of stepEvents) applyEvent(fold, event, i);
  });
  return [...fold.files.values()].sort((a, b) => a.firstSeenAt - b.firstSeenAt);
}

// A row of the panel's lines: a known line, or a run of lines the log never printed.
export type LineRow =
  | { type: "line"; number: number; text: string }
  | { type: "gap"; start: number; end: number };

/** A file's known lines in order, with a gap row for every run of lines never printed. */
export function getLineRows(file: KnownLines): LineRow[] {
  const rows: LineRow[] = [];
  let next = 1;
  for (const n of [...file.lines.keys()].sort((a, b) => a - b)) {
    if (n > next) rows.push({ type: "gap", start: next, end: n - 1 });
    rows.push({ type: "line", number: n, text: file.lines.get(n) ?? "" });
    next = n + 1;
  }
  if (next <= file.total)
    rows.push({ type: "gap", start: next, end: file.total });
  return rows;
}
