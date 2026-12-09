import { describe, expect, it } from "vitest";
import type { Step } from "../src/api";
import {
  getFileEvents,
  getFilesAt,
  getLineRows,
  getOwnPaths,
  hasFileViews,
  replayEdit,
  type FileState,
} from "../src/fileState";

const PATH = "/repo/app.py";

// A step's output that prints lines `from` onwards of a file, as SWE-agent's open does.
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

function filesAt(steps: Step[], index = steps.length - 1) {
  return getFilesAt(getFileEvents(steps), index);
}

// The known lines of a file, sorted, or null for an unknown file.
function lineList(file: FileState) {
  if (file.origin === "unknown") return null;
  return [...file.lines].sort(([a], [b]) => a - b);
}

// The label of each file after a shell command, for files /repo/app.py and others.
function originsAfter(command: string, paths = [PATH]) {
  const steps = [
    ...paths.map((path) => open(["x"], 1, 1, path)),
    shell(command),
  ];
  return Object.fromEntries(
    filesAt(steps).map((file) => [file.path, file.origin]),
  );
}

describe("getFilesAt: labels", () => {
  it("has no files before any step shows one", () => {
    expect(filesAt([open(["a"])], -1)).toEqual([]);
    expect(filesAt([shell("ls"), open(["a"])], 0)).toEqual([]);
  });

  it("labels a printed view recorded, with its lines and the step that printed it", () => {
    const [file] = filesAt([open(["a", "b"])]);
    expect(file).toMatchObject({ path: PATH, origin: "recorded", total: 2 });
    expect(file.origin === "recorded" && file.shownAt).toEqual([0]);
    expect(lineList(file)).toEqual([
      [1, "a"],
      [2, "b"],
    ]);
  });

  it("joins two views of a file nothing changed, and remembers both steps", () => {
    const [file] = filesAt([open(["a"], 4), open(["c", "d"], 4, 3)]);
    expect(file).toMatchObject({ origin: "recorded", shownAt: [0, 1] });
    expect(lineList(file)).toEqual([
      [1, "a"],
      [3, "c"],
      [4, "d"],
    ]);
  });

  it("doesn't join two views with a shell command between them", () => {
    // The script could have changed line 1 without changing the line count.
    const steps = [open(["a"], 2), shell("python fix.py"), open(["b"], 2, 2)];
    const [file] = filesAt(steps);
    expect(file).toMatchObject({ origin: "recorded", shownAt: [2] });
    expect(lineList(file)).toEqual([[2, "b"]]);
  });

  it("keeps only the view an applied edit printed", () => {
    const [file] = filesAt([
      open(["a", "b", "c"]),
      edit("2:2", ["B"], { output: view(["a", "B"], 3) + "\nFile updated." }),
    ]);
    expect(file).toMatchObject({ origin: "recorded", shownAt: [1] });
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
      shownAt: [0],
      editedAt: 1,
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
      reason: "no-output",
      changedAt: 1,
    });
  });

  it("never joins the view of an edit whose command can't be read", () => {
    const unreadable = (output: string) =>
      step({ kind: "edit", command: "str_replace app.py a b", output });
    const printed = filesAt([open(["a"], 2), unreadable(view(["b"], 2, 2))]);
    expect(printed[0]).toMatchObject({ origin: "recorded", shownAt: [1] });
    expect(lineList(printed[0])).toEqual([[2, "b"]]);

    const silent = filesAt([open(["a"]), unreadable("File updated.")]);
    expect(silent[0]).toMatchObject({
      origin: "unknown",
      reason: "unreadable-edit",
      changedAt: 1,
    });
  });

  it("keeps a later edit to an unknown file, so the panel can name it", () => {
    const [file] = filesAt([
      open(["a"]),
      shell("sed -i 's/a/b/' app.py"),
      edit("1:1", ["c"]),
    ]);
    expect(file).toMatchObject({
      origin: "unknown",
      changedAt: 1,
      editedAt: 2,
    });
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

  it("is known again once an output prints the file", () => {
    const steps = [open(["a"]), shell("sed -i 's/a/b/' app.py"), open(["b"])];
    expect(filesAt(steps, 1)[0].origin).toBe("unknown");
    expect(filesAt(steps, 2)[0].origin).toBe("recorded");
  });
});

describe("getFilesAt: shell commands", () => {
  it.each([
    "sed -i 's/a/b/' app.py",
    "sed -Ei 's/a/b/' app.py",
    "sed -ri 's/a/b/' app.py",
    "sed --in-place 's/a/b/' app.py",
    "perl -pi -e 's/a/b/' app.py",
    "sed -i 's/a/b/' app.py; echo done",
    "cd /repo && sed -i 's/a/b/' ./app.py",
    "sed -i 's/a/b/' ../app.py",
    "rm app.py",
    "echo x > app.py",
    "echo x >> app.py",
    "echo x 1> app.py",
    "echo x &> app.py",
    "git checkout app.py",
    "FOO=1 sed -i 's/a/b/' app.py",
    "sudo -u bob rm app.py",
    "env FOO=1 rm app.py",
    "time rm app.py",
    "black app.py",
    "ruff check --fix app.py",
    "python -m isort app.py",
    "dos2unix app.py",
  ])("marks the named file unknown after `%s`", (command) => {
    expect(originsAfter(command)).toEqual({ [PATH]: "unknown" });
  });

  it("still counts a heredoc's redirect", () => {
    expect(originsAfter("cat <<EOF > app.py\nprint(1)\nEOF")).toEqual({
      [PATH]: "unknown",
    });
  });

  it("matches a file without a dot in its name", () => {
    expect(originsAfter("rm Makefile", ["/repo/Makefile"])).toEqual({
      "/repo/Makefile": "unknown",
    });
  });

  it("marks every seen file with the name, in any folder", () => {
    const paths = ["/repo/a/__init__.py", "/repo/b/__init__.py"];
    expect(originsAfter("sed -i 's/x/y/' __init__.py", paths)).toEqual({
      "/repo/a/__init__.py": "unknown",
      "/repo/b/__init__.py": "unknown",
    });
  });

  it.each([
    "git stash",
    "git reset --hard",
    "git checkout .",
    "patch -p1 < fix.diff",
    "sed -i 's/a/b/' *.py",
    "find . -name '*.py' | xargs sed -i 's/a/b/'",
    "find . -name '*.py' | xargs -n 1 sed -i 's/a/b/'",
    "black .",
    "python3 -m black src",
  ])("marks every file unknown after `%s`", (command) => {
    const paths = [PATH, "/repo/b.py"];
    expect(originsAfter(command, paths)).toEqual({
      [PATH]: "unknown",
      "/repo/b.py": "unknown",
    });
  });

  it.each([
    "cat patch.py",
    'grep -rn "mock.patch" .',
    "pytest -k patch",
    "git stash list",
    "git stash show",
    "grep 'rm ' app.py",
    "python app.py 2>&1",
    "python app.py > out.txt",
    "ls -la",
    "sudo -u bob python app.py",
    "cat <<EOF > notes.txt\nrm app.py\ngit reset --hard\nEOF",
  ])("keeps files recorded after the read-only `%s`", (command) => {
    expect(originsAfter(command)).toEqual({ [PATH]: "recorded" });
  });
});

describe("getFilesAt: order", () => {
  it("lists files in the order the run first showed them, whatever the step", () => {
    const steps = [
      open(["a"], 1, 1, "/repo/a.py"),
      open(["b"], 1, 1, "/repo/b.py"),
      shell("python b.py"),
      open(["a2"], 1, 1, "/repo/a.py"),
    ];
    expect(filesAt(steps).map((f) => f.path)).toEqual([
      "/repo/a.py",
      "/repo/b.py",
    ]);
  });
});

describe("getOwnPaths and hasFileViews", () => {
  it("names the files a step shows, edits or names", () => {
    const events = getFileEvents([
      open(["a"], 1, 1, "/repo/a.py"),
      shell("python a.py"),
      shell("ls"),
    ]);
    expect(getOwnPaths(events, 0)).toEqual(["/repo/a.py"]);
    expect(getOwnPaths(events, 1)).toEqual(["/repo/a.py"]);
    expect(getOwnPaths(events, 2)).toEqual([]);
  });

  it("tells whether a run prints file views at all", () => {
    expect(hasFileViews(getFileEvents([open(["a"])]))).toBe(true);
    // A SWE-chat session reads files without SWE-agent's headers.
    const chat = step({ command: "Read app.py", output: "     1→import os" });
    expect(hasFileViews(getFileEvents([chat]))).toBe(false);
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

  it("appends an edit that starts past the end right after the last line", () => {
    const result = replayEdit(new Map([[1, "a"]]), 1, {
      start: 10,
      end: 10,
      newLines: ["b"],
    });
    expect([...result.lines]).toEqual([
      [1, "a"],
      [2, "b"],
    ]);
    expect(result.total).toBe(2);
  });
});

describe("getLineRows", () => {
  it("puts a gap row wherever lines were never printed, at the end too", () => {
    const rows = getLineRows({
      total: 6,
      lines: new Map([
        [2, "b"],
        [3, "c"],
        [5, ""],
      ]),
      shownAt: [0],
    });
    expect(rows).toEqual([
      { type: "gap", start: 1, end: 1 },
      { type: "line", number: 2, text: "b" },
      { type: "line", number: 3, text: "c" },
      { type: "gap", start: 4, end: 4 },
      { type: "line", number: 5, text: "" },
      { type: "gap", start: 6, end: 6 },
    ]);
  });
});
