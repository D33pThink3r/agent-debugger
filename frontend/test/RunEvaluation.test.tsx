// @vitest-environment jsdom
import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getRunOutcome, type RunOutcome } from "../src/api";
import { useLoad } from "../src/hooks";
import { useReturnPath } from "../src/loginReturn";
import { useLoginState } from "../src/loginStore";
import { RunEvaluation } from "../src/RunEvaluation";
import { NUMBER_FORMAT } from "../src/text";

vi.mock("../src/loginStore", () => ({ useLoginState: vi.fn() }));
const request = vi.fn<typeof fetch>();
const present = { status: "present", chars: 200 } as const;
const missing = { status: "missing", chars: null } as const;
const legacy = { status: "not_fetched", chars: null } as const;
// The page sizes ArtifactText asks for: the largest the backend serves to find a test's
// log line, and a smaller one for the raw viewer.
const LINE_PAGE = 200000;
const VIEW_PAGE = 20000;
const testId =
  "test/test_widget_rangeslider.py::RangeSliderWidgetTest::test_invalid_range";
const product = {
  path: "pygame_menu/widgets/widget/rangeslider.py",
  scratch: false,
  hunks: [
    { index: 0, old_start: 7, new_start: 7, text: " context\n-old\n+new\n" },
  ],
};
const evaluation = {
  parsed: true,
  complete: true,
  counts_from_summary: true,
  counts: { failed: 1, passed: 7, errors: 0, skipped: 0 },
  tests: [{ id: testId, status: "FAILED", log_line: 76 }],
} satisfies RunOutcome["evaluation"];
const failed: RunOutcome = {
  run_id: 7,
  source: "nebius",
  judgement: { solved: false, basis: "hidden_tests", score: null },
  exit_status: "submitted (exit_context)",
  evaluation,
  artifacts: { eval_log: present, final_patch: present },
  patch: {
    files: [
      product,
      {
        path: "reproduce.py",
        scratch: true,
        hunks: [{ index: 0, old_start: 0, new_start: 1, text: "+print(1)\n" }],
      },
    ],
  },
};

function Panel() {
  const { state, reload } = useLoad(() => getRunOutcome(7), []);
  return <RunEvaluation state={state} reload={reload} />;
}
function ReturnPath() {
  return <output>{useReturnPath()}</output>;
}
// The details are closed until a reviewer opens them, and the choice is kept. The checks
// below read the details, so they start with them open, as if opened on an earlier visit.
const DETAILS_KEY = "mosaic-evaluation-open";
function open({ details = true } = {}) {
  if (details) localStorage.setItem(DETAILS_KEY, "true");
  return render(
    <MantineProvider env="test">
      <MemoryRouter initialEntries={["/runs/7?step=4"]}>
        <Routes>
          <Route path="/runs/7" element={<Panel />} />
          <Route path="/login" element={<ReturnPath />} />
        </Routes>
      </MemoryRouter>
    </MantineProvider>,
  );
}
beforeEach(() => {
  window.matchMedia = vi.fn().mockReturnValue({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  vi.stubGlobal("fetch", request.mockReset());
  vi.mocked(useLoginState).mockReturnValue("logged-in");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function serve(outcome: RunOutcome) {
  request.mockResolvedValueOnce(Response.json(outcome));
}

// The details' toggle, by its state. Both its words stay in the button, one of them
// invisible by CSS, which jsdom doesn't apply, so its name here holds both.
function detailsToggle(expanded: boolean) {
  return screen.getByRole("button", { name: /Show evaluation/, expanded });
}

// Whether an element is out of view in a folded panel (foldedProps).
function isFolded(element: HTMLElement) {
  return element.closest("[hidden]") !== null;
}

it("shows the compact line with the details closed by default", async () => {
  serve(failed);
  open({ details: false });
  const counts = await screen.findByText("1 failed, 7 passed");
  expect(isFolded(counts)).toBe(false);
  expect(isFolded(screen.getByText("Failed"))).toBe(false);
  // The basis on the line, a paragraph: the details' heading has the same words.
  expect(isFolded(screen.getByText("Hidden tests", { selector: "p" }))).toBe(
    false,
  );
  const toggle = detailsToggle(false);
  const details = document.getElementById(
    toggle.getAttribute("aria-controls")!,
  )!;
  expect(details.hidden).toBe(true);
  expect(details.contains(screen.getByText(/^Stop reason:/))).toBe(true);
  expect(screen.queryByRole("heading", { name: "Final patch" })).toBeNull();
  expect(screen.queryByText(/log incomplete|listed tests/)).toBeNull();
});

it("opens the details with the button and the keyboard, and keeps the choice", async () => {
  serve(failed);
  const { unmount } = open({ details: false });
  await screen.findByText("1 failed, 7 passed");
  const toggle = detailsToggle(false);
  // A native button, so Enter and Space work it; jsdom doesn't turn them into a click on
  // its own, so the click a key press makes (detail 0) stands in for it.
  toggle.focus();
  expect(document.activeElement).toBe(toggle);
  fireEvent.click(toggle, { detail: 0 });
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  expect(screen.getByRole("heading", { name: "Final patch" })).toBeTruthy();
  expect(detailsToggle(true)).toBe(toggle);
  expect(localStorage.getItem(DETAILS_KEY)).toBe("true");

  unmount();
  serve(failed);
  open({ details: false });
  expect(
    await screen.findByRole("heading", { name: "Final patch" }),
  ).toBeTruthy();
  fireEvent.click(detailsToggle(true));
  expect(screen.queryByRole("heading", { name: "Final patch" })).toBeNull();
  expect(localStorage.getItem(DETAILS_KEY)).toBe("false");
});

it("lets a test id break only after its separators", async () => {
  serve(failed);
  open();
  const id = await screen.findByText(testId);
  expect(id.innerHTML).toBe(
    "test/<wbr>test_widget_rangeslider.<wbr>py::<wbr>RangeSliderWidgetTest::<wbr>test_invalid_range",
  );
  expect(id.closest("summary")).toBeTruthy();
});

// The separators are found without a lookbehind, which Safari before 16.4 can't parse.
it.each([
  [
    "tests/test_views.py::ViewTest::test_get",
    "tests/|test_views.|py::|ViewTest::|test_get",
  ],
  ["test_x.py::test_y[a:b]", "test_x.|py::|test_y[a:b]"],
  ["pkg.mod/", "pkg.|mod/|"],
])("breaks %s only after ::, / and .", async (id, parts) => {
  serve({
    ...failed,
    evaluation: {
      ...evaluation,
      tests: [{ id, status: "FAILED", log_line: 1 }],
    },
  });
  open();
  const label = await screen.findByText(id);
  expect(label.innerHTML).toBe(parts.split("|").join("<wbr>"));
});

it("labels a new file's hunk by its new line only", async () => {
  serve(failed);
  open();
  expect(
    (await screen.findByText("Hunk 1 · New file, line 1")).closest("summary"),
  ).toBeTruthy();
  expect(screen.queryByText(/Old line 0/)).toBeNull();
});

it("offers the raw log when the counts report failures no listed test names", async () => {
  serve({
    ...failed,
    evaluation: {
      ...evaluation,
      counts: { failed: 2, passed: 118, errors: 0, skipped: 0 },
      tests: [],
    },
  });
  serveArtifact("eval_log", "Ran 120 tests\nFAILED (failures=2)", VIEW_PAGE);
  open();
  expect(await screen.findByText("2 failed, 118 passed")).toBeTruthy();
  fireEvent.click(screen.getByText("Open raw evaluation log"));
  expect((await screen.findByText(/Ran 120 tests/)).textContent).toBe(
    "Ran 120 tests\nFAILED (failures=2)",
  );
});

it("offers no raw log when every failure is listed or nothing failed", async () => {
  serve({
    ...failed,
    evaluation: {
      ...evaluation,
      counts: { ...evaluation.counts, passed: 8, failed: 0 },
      tests: [],
    },
  });
  const { unmount } = open();
  expect(await screen.findByText("8 passed")).toBeTruthy();
  expect(screen.queryByText("Open raw evaluation log")).toBeNull();
  unmount();
  serve(failed);
  open();
  expect(await screen.findByText(testId)).toBeTruthy();
  expect(screen.queryByText("Open raw evaluation log")).toBeNull();
});

it("names the hidden tests in the details only when they have something to show", async () => {
  serve(failed);
  const { unmount } = open();
  expect(
    await screen.findByRole("heading", { level: 3, name: "Hidden tests" }),
  ).toBeTruthy();
  unmount();
  serve({
    ...failed,
    evaluation: {
      ...evaluation,
      counts: { ...evaluation.counts, passed: 8, failed: 0 },
      tests: [],
    },
  });
  open();
  expect(await screen.findByText("8 passed")).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Hidden tests" })).toBeNull();
  expect(
    screen.getByRole("heading", { level: 3, name: "Final patch" }),
  ).toBeTruthy();
});

it("says no tests were reported when every count is zero", async () => {
  serve({
    ...failed,
    evaluation: {
      ...evaluation,
      counts: { failed: 0, passed: 0, errors: 0, skipped: 0 },
      tests: [],
    },
  });
  open();
  expect(await screen.findByText("No tests reported")).toBeTruthy();
});

function serveArtifact(
  name: "eval_log" | "final_patch",
  text: string,
  page = LINE_PAGE,
) {
  const chars = Array.from(text);
  request.mockImplementation(async (input) => {
    const url = new URL(String(input));
    expect(url.pathname).toBe("/api/runs/7/artifacts/" + name);
    const offset = Number(url.searchParams.get("offset"));
    const limit = Number(url.searchParams.get("limit"));
    expect(limit).toBe(page);
    const slice = chars.slice(offset, offset + limit).join("");
    return Response.json({
      name,
      offset,
      total_chars: chars.length,
      text: slice,
      partial: slice !== text,
      truncated_at_source: false,
    });
  });
}

it("opens row 1001's recorded line across a page boundary and groups its two hunks by file", async () => {
  const lines = [
    "before one",
    "before two",
    "FAILED " + testId + " - AssertionError",
    "after one",
    "after two",
  ];
  const prefix = "setup\n".repeat(72);
  // Put the failure inside the first page's last five characters. The emoji
  // occupies one character on the server and two UTF-16 code units in JS.
  const padding = "😀".repeat(
    LINE_PAGE - prefix.length - lines[0].length - lines[1].length - 8,
  );
  const log = prefix + padding + "\n" + lines.join("\n") + "\noutside";
  serve(failed);
  serveArtifact("eval_log", log);
  open();
  expect(await screen.findByText("Failed")).toBeTruthy();
  expect(
    screen.getByText(/Submitted automatically after the run got too long/),
  ).toBeTruthy();
  expect(screen.getByText("1 failed, 7 passed")).toBeTruthy();
  expect(request).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText(testId));
  expect(
    (await screen.findByText(/before one before two FAILED/)).textContent,
  ).toBe(lines.join("\n"));
  expect(screen.getByText(product.path)).toBeTruthy();
  expect(
    screen
      .getByText("Also added (scratch files)")
      .compareDocumentPosition(screen.getByText("reproduce.py")) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  const summary = screen
    .getByText("Hunk 1 · Old line 7, new line 7")
    .closest("summary")!;
  expect(summary).toBeTruthy();
  summary.focus();
  expect(document.activeElement).toBe(summary);
  fireEvent.click(summary);
  expect(summary.closest("details")?.open).toBe(true);
  expect(screen.getByText(/context -old/).textContent).toBe(
    product.hunks[0].text,
  );
});

it("reuses scanned log offsets when opening a later failing test", async () => {
  // More than one page of setup lines, so the second test resumes from a later page.
  const setup = "setup\n".repeat(40000);
  serve({
    ...failed,
    evaluation: {
      ...evaluation,
      tests: [
        { id: "test_first", status: "FAILED", log_line: 40001 },
        { id: "test_second", status: "ERROR", log_line: 40007 },
      ],
    },
  });
  serveArtifact(
    "eval_log",
    setup + "FAILED test_first\na\nb\nc\nd\ne\nERROR test_second\nf\ng",
  );
  open();
  fireEvent.click(await screen.findByText("test_first"));
  expect(await screen.findByText(/FAILED test_first a b/)).toBeTruthy();
  const previousRequests = request.mock.calls.length;
  fireEvent.click(screen.getByText("test_second"));
  expect((await screen.findByText(/ERROR test_second f g/)).textContent).toBe(
    "d\ne\nERROR test_second\nf\ng",
  );
  // The index counts pages of the size it was built with, so the second test starts at
  // the page its line is on.
  expect(request.mock.calls.length - previousRequests).toBe(1);
  expect(
    new URL(String(request.mock.lastCall![0])).searchParams.get("offset"),
  ).toBe(String(LINE_PAGE));
});

it("shows the eight passes and sole file of row 1000", async () => {
  serve({
    ...failed,
    exit_status: "submitted",
    judgement: { ...failed.judgement, solved: true },
    evaluation: {
      ...evaluation,
      counts: { ...evaluation.counts, passed: 8, failed: 0 },
      tests: [],
    },
    patch: {
      files: [
        {
          ...product,
          hunks: [{ ...product.hunks[0], old_start: 816, new_start: 816 }],
        },
      ],
    },
  });
  open();
  expect(await screen.findByText("8 passed")).toBeTruthy();
  expect(screen.getByText("Solved")).toBeTruthy();
  expect(screen.getByText(product.path)).toBeTruthy();
  expect(screen.getAllByText(/^Hunk /)).toHaveLength(1);
  expect(screen.queryByText(/scratch files/)).toBeNull();
});

it.each([
  [64, "AI score: 64"],
  // In the reader's own number format, as the run library's scores.
  [0.6667, `AI score: ${NUMBER_FORMAT.format(0.6667)}`],
  [null, "Unscored"],
] as const)("shows the SWE-chat judgement for %s", async (score, label) => {
  serve({
    ...failed,
    source: "swe-chat",
    judgement: { solved: false, basis: "ai_score", score },
    evaluation: null,
    patch: null,
    artifacts: { eval_log: missing, final_patch: missing },
  });
  open();
  expect(await screen.findByText(label)).toBeTruthy();
  expect(screen.queryByText("Hidden tests")).toBeNull();
  expect(screen.queryByText("Evaluation log unavailable")).toBeNull();
});

it("retries an outcome failure and distinguishes missing evidence and an empty patch", async () => {
  request.mockResolvedValueOnce(new Response(null, { status: 503 }));
  serve({
    ...failed,
    exit_status: "custom exit",
    evaluation: null,
    patch: { files: [] },
    artifacts: {
      eval_log: missing,
      final_patch: { status: "empty", chars: 0 },
    },
  });
  open();
  expect(screen.getByText(/Loading evaluation/)).toBeTruthy();
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  expect(await screen.findByText("The final patch is empty")).toBeTruthy();
  expect(screen.getByText("Evaluation log unavailable")).toBeTruthy();
  expect(screen.getByText(/custom exit/)).toBeTruthy();
});

const older = {
  ...failed,
  evaluation: null,
  patch: null,
  artifacts: { eval_log: legacy, final_patch: legacy },
};
it("refreshes a legacy import and reloads its shared outcome", async () => {
  serve(older);
  request.mockResolvedValueOnce(new Response(null, { status: 502 }));
  serve(failed);
  serve(failed);
  open();
  fireEvent.click(
    await screen.findByRole("button", { name: "Load evaluation" }),
  );
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  expect(await screen.findByText("1 failed, 7 passed")).toBeTruthy();
  expect(
    request.mock.calls.map(([url, options]) => [
      new URL(String(url)).pathname,
      options?.method ?? "GET",
    ]),
  ).toEqual([
    ["/api/runs/7/outcome", "GET"],
    ["/api/runs/7/refresh-outcome", "POST"],
    ["/api/runs/7/refresh-outcome", "POST"],
    ["/api/runs/7/outcome", "GET"],
  ]);
});
// The compact line, which keeps the focus while its controls give way to a status line.
function evaluationLine() {
  return screen.getByRole("heading", { name: "Evaluation" }).parentElement!;
}

it("keeps the focus on the line after Load evaluation and its Try again", async () => {
  serve(older);
  request.mockResolvedValueOnce(new Response(null, { status: 502 }));
  serve(failed);
  serve(failed);
  open();
  const load = await screen.findByRole("button", { name: "Load evaluation" });
  load.focus();
  fireEvent.click(load);
  expect(document.activeElement).toBe(evaluationLine());
  const retry = await screen.findByRole("button", { name: "Try again" });
  retry.focus();
  fireEvent.click(retry);
  expect(document.activeElement).toBe(evaluationLine());
  expect(await screen.findByText("1 failed, 7 passed")).toBeTruthy();
  expect(document.activeElement).toBe(evaluationLine());
});

it("keeps the focus on the line after Try again on the outcome", async () => {
  request.mockResolvedValueOnce(new Response(null, { status: 503 }));
  serve(failed);
  open();
  const retry = await screen.findByRole("button", { name: "Try again" });
  retry.focus();
  fireEvent.click(retry);
  expect(document.activeElement).toBe(evaluationLine());
  expect(await screen.findByText("1 failed, 7 passed")).toBeTruthy();
  expect(document.activeElement).toBe(evaluationLine());
});

it("leaves the focus where it was when Load evaluation is clicked without it", async () => {
  serve(older);
  serve(failed);
  serve(failed);
  open();
  const load = await screen.findByRole("button", { name: "Load evaluation" });
  fireEvent.click(load);
  expect(document.activeElement).toBe(document.body);
  expect(await screen.findByText("1 failed, 7 passed")).toBeTruthy();
});

it("returns logged-out reviewers to the selected step after login", async () => {
  vi.mocked(useLoginState).mockReturnValue("logged-out");
  serve(older);
  open();
  fireEvent.click(
    await screen.findByRole("link", { name: "Log in to load the evaluation" }),
  );
  expect(screen.getByText("/runs/7?step=4")).toBeTruthy();
  expect(request).toHaveBeenCalledTimes(1);
});

it.each([
  [
    "an incomplete log",
    { complete: false },
    "· log incomplete",
    "The log is incomplete; results may be missing",
  ],
  [
    "counts from the listed tests",
    { counts_from_summary: false },
    "· counted from listed tests",
    "Counts from listed tests only",
  ],
])(
  "notes %s next to the counts on the compact line",
  async (_, change, note, sentence) => {
    serve({ ...failed, evaluation: { ...evaluation, ...change } });
    open({ details: false });
    const counts = await screen.findByText("1 failed, 7 passed");
    const caveat = screen.getByText(note);
    expect(counts.contains(caveat)).toBe(true);
    expect(isFolded(caveat)).toBe(false);
    expect(isFolded(screen.getByText(sentence))).toBe(true);
  },
);

it("qualifies incomplete counts and a source-truncated patch while keeping its files", async () => {
  serve({
    ...failed,
    evaluation: { ...evaluation, complete: false, counts_from_summary: false },
    artifacts: {
      ...failed.artifacts,
      final_patch: { ...present, status: "truncated" },
    },
  });
  open();
  expect(await screen.findByText("Counts from listed tests only")).toBeTruthy();
  expect(
    screen.getByText("The log is incomplete; results may be missing"),
  ).toBeTruthy();
  expect(screen.getByText("The final patch was cut short")).toBeTruthy();
  expect(screen.getByText(product.path)).toBeTruthy();
});

it.each(["eval_log", "final_patch"] as const)(
  "opens unparsed %s as paged plain text and retries a failed read",
  async (name) => {
    serve({
      ...failed,
      evaluation: {
        ...evaluation,
        parsed: false,
        counts: null,
        counts_from_summary: false,
        tests: [],
      },
      patch: { unparsed: true, files: null },
    });
    request.mockResolvedValueOnce(new Response(null, { status: 502 }));
    const tail = "<b>recorded</b>";
    serveArtifact(name, "x".repeat(VIEW_PAGE) + tail, VIEW_PAGE);
    open();
    expect(
      await screen.findByText("Couldn’t read the test results"),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByText(
        name === "eval_log"
          ? "Open raw evaluation log"
          : "Open raw final patch",
      ),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Page 1 of 2")).toBeTruthy();
    expect(screen.getByText(/^x+$/).textContent).toHaveLength(VIEW_PAGE);
    const next = screen.getByRole("button", { name: "Next page" });
    next.focus();
    fireEvent.click(next);
    expect(await screen.findByText(tail)).toBeTruthy();
    expect(screen.getByText("Page 2 of 2")).toBeTruthy();
    expect(document.activeElement).toBe(next);
    expect(
      request.mock.calls
        .map(([url]) => new URL(String(url)))
        .filter((url) => url.pathname.endsWith("/" + name))
        .map((url) => url.searchParams.get("offset")),
    ).toEqual(["0", "0", String(VIEW_PAGE)]);
    expect(screen.queryByText("The final patch was cut short")).toBeNull();
  },
);

const unparsed = {
  ...failed,
  evaluation: {
    ...evaluation,
    parsed: false,
    counts: null,
    counts_from_summary: false,
    tests: [],
  },
  patch: { unparsed: true, files: null },
} satisfies RunOutcome;

it("moves the focus to the raw log's summary after its Try again", async () => {
  serve(unparsed);
  request.mockResolvedValueOnce(new Response(null, { status: 502 }));
  serveArtifact("eval_log", "recorded", VIEW_PAGE);
  open();
  const summary = (await screen.findByText("Open raw evaluation log")).closest(
    "summary",
  )!;
  fireEvent.click(summary);
  const retry = await screen.findByRole("button", { name: "Try again" });
  retry.focus();
  fireEvent.click(retry);
  expect(document.activeElement).toBe(summary);
  expect(await screen.findByText("recorded")).toBeTruthy();
  expect(document.activeElement).toBe(summary);
});

it("keeps a raw page and its pager in place while the next page loads", async () => {
  serveArtifact("eval_log", "x".repeat(VIEW_PAGE) + "tail", VIEW_PAGE);
  // The second page waits until the checks below have run. Read before serve(), which
  // getMockImplementation would return while it is pending.
  const served = request.getMockImplementation()!;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  request.mockImplementation(async (input, init) => {
    if (new URL(String(input)).searchParams.get("offset") !== "0") await gate;
    return served(input, init);
  });
  serve(unparsed);
  open();
  fireEvent.click(await screen.findByText("Open raw evaluation log"));
  expect(await screen.findByText("Page 1 of 2")).toBeTruthy();
  const next = screen.getByRole("button", { name: "Next page" });
  fireEvent.click(next);
  expect(await screen.findByText("Loading page …")).toBeTruthy();
  const page = screen.getByText(/^x+$/);
  expect(page.textContent).toHaveLength(VIEW_PAGE);
  expect(screen.queryByText(/Loading recorded text/)).toBeNull();
  expect(
    page.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  release();
  expect(await screen.findByText("tail")).toBeTruthy();
  expect(screen.getByText("Page 2 of 2")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Next page" })).toBe(next);
});

it("says the final patch has only scratch files", async () => {
  serve({ ...failed, patch: { files: [failed.patch!.files![1]] } });
  open();
  const heading = await screen.findByRole("heading", { name: "Final patch" });
  const note = screen.getByText("Only scratch files");
  expect(
    heading.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(
    note.compareDocumentPosition(
      screen.getByText("Also added (scratch files)"),
    ) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(screen.getByText("reproduce.py")).toBeTruthy();
});

it("reports an empty evaluation log and a missing patch", async () => {
  serve({
    ...failed,
    exit_status: "   ",
    evaluation: null,
    patch: null,
    artifacts: {
      eval_log: { status: "empty", chars: 0 },
      final_patch: missing,
    },
  });
  open();
  expect(await screen.findByText("The evaluation log is empty")).toBeTruthy();
  expect(screen.getByText("Not reported")).toBeTruthy();
  expect(screen.getByText("Stop reason: Not reported")).toBeTruthy();
});
