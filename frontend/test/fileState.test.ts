import { describe, expect, it } from "vitest";
import type { Step } from "../src/api";
import {
  getFileEvents,
  getFilesAt,
  replayEdit,
  type FileState,
} from "../src/fileState";

const PATH = "/repo/app.py";

// A step that prints lines `from` onwards of a file, as SWE-agent's open and scroll do.
function view(lines: string[], total = lines.length, from = 1, path = PATH) {
  return [
    `[File: ${path} (${total} lines total)]`,
    ...lines.map((line, i) => `${from + i}:${line}`),
  ].join("\n");
}

function step(partial: Partial<Step>): Step {
  return {
    position: 0,
    kind: "function_call",
    text: "",
    command: null,
    output: null,
    result: "success",
    ...partial,
  };
}

const open = (lines: string[], total?: number, from?: number, path?: string) =>
  step({
    command: `open ${path ?? PATH}`,
    output: view(lines, total, from, path),
  });

const edit = (range: string, newLines: string[], partial: Partial<Step> = {}) =>
  step({
    kind: "edit",
    command: [`edit ${range}`, ...newLines, "end_of_edit"].join("\n"),
    output: "File updated.",
    ...partial,
  });

const shell = (command: string) =>
  step({ kind: "command", command, output: "" });

// The files after step `index`, with their lines as plain arrays for easy comparison.
function filesAt(steps: Step[], index = steps.length - 1) {
  return getFilesAt(getFileEvents(steps), index);
}

function lineList(file: FileState) {
  return [...file.lines].sort(([a], [b]) => a - b);
}

describe("getFilesAt", () => {
  it("has no files before any step shows one", () => {
    expect(filesAt([open(["a"])], -1)).toEqual([]);
    expect(filesAt([shell("ls"), open(["a"])], 0)).toEqual([]);
  });

  it("labels a printed view recorded, with its lines and the step that printed it", () => {
    const [file] = filesAt([open(["a", "b"])]);
    expect(file).toMatchObject({
      path: PATH,
      origin: "recorded",
      total: 2,
      shownAt: 0,
    });
    expect(lineList(file)).toEqual([
      [1, "a"],
      [2, "b"],
    ]);
  });

  it("adds up two views of a file nothing changed", () => {
    const [file] = filesAt([open(["a"], 4), open(["c", "d"], 4, 3)]);
    expect(file.origin).toBe("recorded");
    expect(lineList(file)).toEqual([
      [1, "a"],
      [3, "c"],
      [4, "d"],
    ]);
  });

  it("keeps only the view an applied edit printed", () => {
    const [file] = filesAt([
      open(["a", "b", "c"]),
      edit("2:2", ["B"], { output: view(["a", "B"], 3) + "\nFile updated." }),
    ]);
    expect(file).toMatchObject({
      origin: "recorded",
      shownAt: 1,
      changedAt: null,
    });
    expect(lineList(file)).toEqual([
      [1, "a"],
      [2, "B"],
    ]);
  });

  it("replays an applied edit that printed no view, renumbering the lines below it", () => {
    const [file] = filesAt([
      open(["a", "b", "c", "d"]),
      edit("2:3", ["x", "y", "z"]),
    ]);
    expect(file).toMatchObject({
      origin: "reconstructed",
      total: 5,
      shownAt: 0,
      changedAt: 1,
    });
    expect(lineList(file)).toEqual([
      [1, "a"],
      [2, "x"],
      [3, "y"],
      [4, "z"],
      [5, "d"],
    ]);
  });

  it("marks a file unknown when an edit's result wasn't recorded", () => {
    const [file] = filesAt([
      open(["a"]),
      edit("1:1", ["b"], { result: "unknown" }),
    ]);
    expect(file).toMatchObject({
      origin: "unknown",
      unknownReason: "edit-result",
      total: null,
    });
    expect(file.lines.size).toBe(0);
  });

  it("shows the original code of a rejected edit, not the edit it rejected", () => {
    const output = [
      view(["broken"], 1),
      "This is the original code before your edit",
      view(["fine"], 1),
    ].join("\n");
    const [file] = filesAt([
      open(["fine"]),
      edit("1:1", ["broken"], { result: "error", output }),
    ]);
    expect(file.origin).toBe("recorded");
    expect(lineList(file)).toEqual([[1, "fine"]]);
  });

  it("marks a file unknown after a shell command changes it, until it is shown again", () => {
    const steps = [open(["a"]), shell("sed -i 's/a/b/' app.py"), open(["b"])];
    expect(filesAt(steps, 1)[0]).toMatchObject({
      origin: "unknown",
      unknownReason: "command",
    });
    expect(filesAt(steps, 2)[0]).toMatchObject({ origin: "recorded" });
  });

  it("marks every file unknown after a command that rewrites the working tree", () => {
    const steps = [
      open(["a"]),
      open(["b"], 1, 1, "/repo/b.py"),
      shell("git stash"),
    ];
    expect(filesAt(steps).map((file) => file.origin)).toEqual([
      "unknown",
      "unknown",
    ]);
  });

  it("marks only the redirect's target unknown", () => {
    const steps = [
      open(["a"]),
      open(["b"], 1, 1, "/repo/out.py"),
      shell("python app.py 2>&1 > out.py"),
    ];
    const byPath = Object.fromEntries(
      filesAt(steps).map((f) => [f.path, f.origin]),
    );
    expect(byPath).toEqual({ [PATH]: "recorded", "/repo/out.py": "unknown" });
  });

  it("puts the selected step's file first, then the most recently used", () => {
    const steps = [
      open(["a"], 1, 1, "/repo/a.py"),
      open(["b"], 1, 1, "/repo/b.py"),
      open(["c"], 1, 1, "/repo/c.py"),
      shell("python b.py"),
    ];
    expect(filesAt(steps).map((f) => f.path)).toEqual([
      "/repo/b.py",
      "/repo/c.py",
      "/repo/a.py",
    ]);
  });
});

describe("replayEdit", () => {
  it("removes lines and moves the lines below up", () => {
    const lines = new Map([
      [1, "a"],
      [2, "b"],
      [3, "c"],
    ]);
    const result = replayEdit(lines, 3, { start: 2, end: 2, newLines: [] });
    expect([...result.lines]).toEqual([
      [1, "a"],
      [2, "c"],
    ]);
    expect(result.total).toBe(2);
  });

  it("stops a range at the file's end", () => {
    const result = replayEdit(new Map([[1, "a"]]), 1, {
      start: 1,
      end: 9,
      newLines: ["b"],
    });
    expect([...result.lines]).toEqual([[1, "b"]]);
    expect(result.total).toBe(1);
  });
});
