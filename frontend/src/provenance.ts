// The provenance graph (#15): which file each AEN works on, and which earlier step's
// change to that file it builds on. Pure functions, so the graph only draws the result.
//
// Keep in sync with backend/files.py, a copy of the file rules below (getShownFile,
// getNamedFile, getAccess and the open file in getProvenance) that the outcome's matching
// edits use. provenance.test.ts and backend/tests/test_files.py check the same cases.

import { isTask, type Aen } from "./aens";
import type { Step } from "./api";
import { parseFileViews } from "./editDiff";

// What an AEN does to its file: changes it (an applied edit, a created file), or uses it
// (opens, scrolls, runs or tries to edit it).
export type FileAccess = "change" | "use";

export interface AenFile {
  path: string;
  access: FileAccess;
}

// A link from the step that last changed a file to a later AEN that works on that file.
export interface FileLink {
  from: number; // AEN index
  to: number; // AEN index
}

// One row of the graph: a file, or "run" for the task and the steps that touch no file.
export interface Lane {
  key: string; // the file's path, or "" for the run's lane (no path is empty)
  label: string; // what the graph shows: the run, or the shortest unique end of the path
  path: string | null;
}

export interface Provenance {
  files: (AenFile | null)[]; // one per AEN
  lanes: Lane[]; // the run's lane first, then files in the order they were first touched
  laneOf: number[]; // each AEN's index in lanes
  links: FileLink[];
}

// The step's first file view header names the file it worked on: SWE-agent prints the open
// file after open, scroll, create and edit.
function getShownFile(step: Step): string | null {
  return parseFileViews(step.output ?? "")[0]?.path ?? null;
}

// A command such as `python reproduce.py` or `pytest tests/test_x.py::test_y` names a file
// by a path relative to the working directory. It matches a file already seen whose path
// ends with that name.
function getNamedFile(command: string, seenFiles: string[]): string | null {
  for (const raw of command.split(/\s+/)) {
    // pytest names a test as path::test, so the file is the part before "::".
    const token = raw
      .replace(/^['"]|['"]$/g, "")
      .replace(/^\.\//, "")
      .split("::")[0];
    if (!token.includes(".")) continue; // a file name, not a flag or a directory
    const match = seenFiles.find((path) => path.endsWith(`/${token}`));
    if (match) return match;
  }
  return null;
}

// A rejected edit (its result is Error) didn't change the file, so it only uses it.
function getAccess(step: Step): FileAccess {
  if (step.kind === "edit") return step.result === "error" ? "use" : "change";
  if (step.kind === "function_call" && /^create\s/.test(step.command ?? "")) {
    return "change";
  }
  return "use";
}

// Each file's label: its name, or more of its path where two files share a name.
function getLaneLabels(paths: string[]): string[] {
  const parts = paths.map((path) => path.split("/").filter(Boolean));
  return parts.map((segments) => {
    for (let take = 1; take < segments.length; take++) {
      const end = segments.slice(-take).join("/");
      const clash = parts.some(
        (other) => other !== segments && other.slice(-take).join("/") === end,
      );
      if (!clash) return end;
    }
    return segments.join("/");
  });
}

export function getProvenance(aens: Aen[]): Provenance {
  const files: (AenFile | null)[] = [];
  // Every file seen so far, in the order the run first touched them.
  const seenFiles: string[] = [];
  // The file SWE-agent has open, which an edit without a file view works on.
  let openFile: string | null = null;
  const lastChange = new Map<string, number>();
  const links: FileLink[] = [];

  aens.forEach((aen, index) => {
    if (isTask(aen) || aen.kind === "message") {
      files.push(null);
      return;
    }
    const shownFile = getShownFile(aen);
    let path = shownFile;
    if (path === null && aen.kind === "edit") path = openFile;
    if (path === null && aen.kind === "command") {
      path = getNamedFile(aen.command ?? "", seenFiles);
    }
    if (shownFile !== null) openFile = shownFile;
    if (path === null) {
      files.push(null);
      return;
    }
    if (!seenFiles.includes(path)) seenFiles.push(path);

    const access = getAccess(aen);
    files.push({ path, access });
    const from = lastChange.get(path);
    if (from !== undefined) links.push({ from, to: index });
    if (access === "change") lastChange.set(path, index);
  });

  const labels = getLaneLabels(seenFiles);
  const lanes: Lane[] = [
    { key: "", label: "Run", path: null },
    ...seenFiles.map((path, i) => ({ key: path, label: labels[i], path })),
  ];
  const laneOf = files.map((file) =>
    file === null ? 0 : seenFiles.indexOf(file.path) + 1,
  );
  return { files, lanes, laneOf, links };
}
