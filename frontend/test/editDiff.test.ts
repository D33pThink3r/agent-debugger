import { describe, expect, it } from "vitest";
import type { Step } from "../src/api";
import {
  diffLines,
  getEditDiff,
  getEditSummary,
  type DiffLine,
} from "../src/editDiff";

// The text that is marked as changed in each line, or null when the line has no word marks.
function marked(lines: DiffLine[]) {
  return lines.map((line) => [
    line.sign,
    line.segments
      ? line.segments.filter((s) => s.changed).map((s) => s.text)
      : null,
  ]);
}

// A step that shows the whole file, then an edit that replaces it, like a nebius run.
function editSteps(oldLines: string[], newLines: string[]): Step[] {
  const view = [
    `[File: /repo/file.py (${oldLines.length} lines total)]`,
    ...oldLines.map((line, i) => `${i + 1}:${line}`),
  ].join("\n");
  return [
    {
      position: 1,
      kind: "command",
      text: "",
      command: "open file.py",
      output: view,
      result: "success",
    },
    {
      position: 2,
      kind: "edit",
      text: "",
      command: [`edit 1:${oldLines.length}`, ...newLines, "end_of_edit"].join(
        "\n",
      ),
      output: "",
      result: "success",
    },
  ];
}

// From a stored nebius run: an edit to /lexicon/reproduce.py, lines 1–15.
const NEBIUS_OLD = [
  "from lexicon.providers.memset import Provider",
  "from lexicon.config import Config",
  "",
  "# Create a config with the required parameters",
  "config = Config({",
  '    "provider_name": "memset",',
  '    "domain": "example.com",',
  '    "auth_token": "YOUR_AUTH_TOKEN"',
  '}, "")',
  "",
  "# Initialize the provider",
  "provider = Provider(config)",
  "",
  "# Call the authenticate method",
  "provider.authenticate()",
];
const NEBIUS_NEW = [
  "from lexicon.providers.memset import Provider",
  "from lexicon.config import ConfigResolver",
  "from lexicon.config.sources import EnvironmentConfigSource, ArgParseConfigSource",
  "import argparse",
  "",
  "# Create a config resolver with the required parameters",
  "config_resolver = ConfigResolver()",
  "config_resolver.add_config_source(EnvironmentConfigSource())",
  "config_resolver.add_config_source(ArgParseConfigSource(argparse.Namespace()))",
  "",
  "# Initialize the provider",
  "provider = Provider(config_resolver)",
  "",
  "# Call the authenticate method",
  "provider.authenticate()",
];

describe("word marks in a rewritten line", () => {
  it("marks only the changed word of a one-word edit", () => {
    expect(
      diffLines(["    return total + 1"], ["    return count + 1"]),
    ).toStrictEqual([
      {
        sign: "-",
        text: "    return total + 1",
        segments: [
          { text: "    return ", changed: false },
          { text: "total", changed: true },
          { text: " + 1", changed: false },
        ],
      },
      {
        sign: "+",
        text: "    return count + 1",
        segments: [
          { text: "    return ", changed: false },
          { text: "count", changed: true },
          { text: " + 1", changed: false },
        ],
      },
    ]);
  });

  it("marks only the changed name in a real nebius edit line", () => {
    expect(
      diffLines(
        ["provider = Provider(config)"],
        ["provider = Provider(config_resolver)"],
      ),
    ).toStrictEqual([
      {
        sign: "-",
        text: "provider = Provider(config)",
        segments: [
          { text: "provider = Provider(", changed: false },
          { text: "config", changed: true },
          { text: ")", changed: false },
        ],
      },
      {
        sign: "+",
        text: "provider = Provider(config_resolver)",
        segments: [
          { text: "provider = Provider(", changed: false },
          { text: "config_resolver", changed: true },
          { text: ")", changed: false },
        ],
      },
    ]);
  });

  it("marks the paired lines of a whole real nebius edit and leaves the rest plain", () => {
    expect(marked(diffLines(NEBIUS_OLD, NEBIUS_NEW))).toStrictEqual([
      [" ", null],
      ["-", ["Config"]],
      ["+", ["ConfigResolver"]],
      ["+", null], // beyond the shorter block
      ["+", null],
      [" ", null],
      ["-", []], // the new line only inserts a word
      ["+", ["resolver "]], // right under the line it rewrites
      ["-", null], // little in common with its pair: a rewrite, so grouped
      ["-", null],
      ["-", null],
      ["-", null], // beyond the shorter block
      ["-", null],
      ["+", null],
      ["+", null],
      ["+", null],
      [" ", null],
      [" ", null],
      ["-", ["config"]],
      ["+", ["config_resolver"]],
      [" ", null],
      [" ", null],
      [" ", null],
    ]);
  });

  it("keeps the whole line text next to its segments", () => {
    for (const line of diffLines(NEBIUS_OLD, NEBIUS_NEW)) {
      if (line.segments)
        expect(line.segments.map((s) => s.text).join("")).toBe(line.text);
    }
  });

  it.each([
    ["I ran.", "I walked.", ["ran"], ["walked"]],
    ["total = 0", "count = 0", ["total"], ["count"]],
    [
      "hello world!",
      "hello world, my name is Demir!",
      [],
      [", my name is Demir"],
    ],
  ])(
    "counts words, not letters, so a short line edit is marked: %s → %s",
    (oldLine, newLine, removed, added) => {
      expect(marked(diffLines([oldLine], [newLine]))).toStrictEqual([
        ["-", removed],
        ["+", added],
      ]);
    },
  );
});

describe("joining marks", () => {
  it("joins marks that only punctuation separates, from a real nebius edit", () => {
    expect(
      diffLines(
        ["config_resolver.add_config_source(EnvironmentConfigSource())"],
        ["config_resolver.with_env()"],
      ),
    ).toStrictEqual([
      {
        sign: "-",
        text: "config_resolver.add_config_source(EnvironmentConfigSource())",
        segments: [
          { text: "config_resolver.", changed: false },
          {
            text: "add_config_source(EnvironmentConfigSource())",
            changed: true,
          },
        ],
      },
      {
        sign: "+",
        text: "config_resolver.with_env()",
        segments: [
          { text: "config_resolver.", changed: false },
          { text: "with_env", changed: true },
          { text: "()", changed: false },
        ],
      },
    ]);
  });

  it("keeps marks apart when a space or a word separates them", () => {
    expect(
      marked(diffLines(["f(total, count) + x"], ["f(sum, size) + x"])),
    ).toStrictEqual([
      ["-", ["total", "count"]],
      ["+", ["sum", "size"]],
    ]);
  });

  it("doesn't join punctuation at the start or end of a line", () => {
    expect(marked(diffLines(["(total)"], ["(count)"]))).toStrictEqual([
      ["-", ["total"]],
      ["+", ["count"]],
    ]);
  });
});

describe("whitespace changes", () => {
  it("marks a change of indentation as changed whitespace", () => {
    expect(diffLines(["  x = 1"], ["    x = 1"])).toStrictEqual([
      {
        sign: "-",
        text: "  x = 1",
        segments: [
          { text: "  ", changed: true },
          { text: "x = 1", changed: false },
        ],
      },
      {
        sign: "+",
        text: "    x = 1",
        segments: [
          { text: "    ", changed: true },
          { text: "x = 1", changed: false },
        ],
      },
    ]);
  });

  it("marks a tab replaced by spaces", () => {
    expect(marked(diffLines(["\tx = 1"], ["    x = 1"]))).toStrictEqual([
      ["-", ["\t"]],
      ["+", ["    "]],
    ]);
  });
});

describe("lines that stay as they are", () => {
  it("leaves a pure addition plain", () => {
    expect(diffLines(["a = 1"], ["a = 1", "b = 2"])).toStrictEqual([
      { sign: " ", text: "a = 1" },
      { sign: "+", text: "b = 2" },
    ]);
  });

  it("leaves a pure deletion plain", () => {
    expect(diffLines(["a = 1", "b = 2"], ["a = 1"])).toStrictEqual([
      { sign: " ", text: "a = 1" },
      { sign: "-", text: "b = 2" },
    ]);
  });

  it("leaves a full rewrite plain", () => {
    expect(diffLines(["x = 1"], ["print(y)"])).toStrictEqual([
      { sign: "-", text: "x = 1" },
      { sign: "+", text: "print(y)" },
    ]);
  });

  it("leaves a pair with under half its words unchanged plain", () => {
    expect(
      diffLines(["config = Config({"], ["config_resolver = ConfigResolver()"]),
    ).toStrictEqual([
      { sign: "-", text: "config = Config({" },
      { sign: "+", text: "config_resolver = ConfigResolver()" },
    ]);
  });

  it("leaves added lines beyond the shorter block plain", () => {
    expect(
      diffLines(["return total"], ["return count", "x = 1", "y = 2"]),
    ).toStrictEqual([
      {
        sign: "-",
        text: "return total",
        segments: [
          { text: "return ", changed: false },
          { text: "total", changed: true },
        ],
      },
      {
        sign: "+",
        text: "return count",
        segments: [
          { text: "return ", changed: false },
          { text: "count", changed: true },
        ],
      },
      { sign: "+", text: "x = 1" },
      { sign: "+", text: "y = 2" },
    ]);
  });

  it("leaves removed lines beyond the shorter block plain", () => {
    expect(
      marked(diffLines(["return total", "x = 1", "y = 2"], ["return count"])),
    ).toStrictEqual([
      ["-", ["total"]],
      ["+", ["count"]],
      ["-", null],
      ["-", null],
    ]);
  });
});

describe("the order of paired lines", () => {
  it("puts each word-marked pair together, old line first", () => {
    expect(
      marked(diffLines(["a = total", "b = total"], ["a = count", "b = count"])),
    ).toStrictEqual([
      ["-", ["total"]],
      ["+", ["count"]],
      ["-", ["total"]],
      ["+", ["count"]],
    ]);
  });

  it("keeps rewrites grouped, removed lines first, around a word-marked pair", () => {
    expect(
      diffLines(
        ["x = 1", "y = 2", "return total", "import os"],
        ["print(a)", "run()", "return count", "def f():"],
      ).map((line) => `${line.sign} ${line.text}`),
    ).toStrictEqual([
      "- x = 1",
      "- y = 2",
      "+ print(a)",
      "+ run()",
      "- return total",
      "+ return count",
      "- import os",
      "+ def f():",
    ]);
  });

  it("adds leftover lines to the group of rewrites just before them", () => {
    expect(
      diffLines(
        ["return total", "x = 1", "y = 2"],
        ["return count", "print(a)"],
      ).map((line) => `${line.sign} ${line.text}`),
    ).toStrictEqual([
      "- return total",
      "+ return count",
      "- x = 1",
      "- y = 2",
      "+ print(a)",
    ]);
  });
});

describe("the card summary", () => {
  it("counts the lines of a real nebius edit as before", () => {
    const diff = getEditDiff(editSteps(NEBIUS_OLD, NEBIUS_NEW), 1);
    expect(diff && getEditSummary(diff)).toBe(
      "Lines 1–15 · 8 added, 8 removed",
    );
  });

  it("counts a one-word edit as one added and one removed line", () => {
    const diff = getEditDiff(
      editSteps(["    return total + 1"], ["    return count + 1"]),
      1,
    );
    expect(diff && getEditSummary(diff)).toBe("Line 1 · 1 added, 1 removed");
  });
});
