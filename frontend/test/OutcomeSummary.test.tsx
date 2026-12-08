// @vitest-environment jsdom
// C3: the outcome summary, matching edits and the reference fix in the Evaluation section,
// with hand-made outcomes shaped like nebius rows 1001, 1000 and 0.
import { MantineProvider } from "@mantine/core";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getRunOutcome, type RunOutcome } from "../src/api";
import { useLoad } from "../src/hooks";
import { useLoginState } from "../src/loginStore";
import { RunEvaluation } from "../src/RunEvaluation";

vi.mock("../src/loginStore", () => ({ useLoginState: vi.fn() }));
const request = vi.fn<typeof fetch>();
const present = { status: "present", chars: 200 } as const;
const DETAILS_KEY = "mosaic-evaluation-open";
const rangeslider = "pygame_menu/widgets/widget/rangeslider.py";
const testId =
  "test/test_widget_rangeslider.py::RangeSliderWidgetTest::test_invalid_range";
const headline1001 = `${rangeslider} was changed about 800 lines away from where the reference fix changes it`;
// Positions 15 to 34 (Steps 16–35) rejected, position 35 (Step 36) with no output.
const rejected1001 = [
  ...Array.from({ length: 20 }, (_, i) => ({
    position: 15 + i,
    result: "rejected" as const,
  })),
  { position: 35, result: "outcome_unknown" as const },
];

const row1001: RunOutcome = {
  run_id: 7,
  source: "nebius",
  judgement: { solved: false, basis: "hidden_tests", score: null },
  exit_status: "submitted (exit_context)",
  artifacts: { eval_log: present, final_patch: present },
  evaluation: {
    parsed: true,
    complete: true,
    counts_from_summary: true,
    counts: { failed: 1, passed: 7, errors: 0, skipped: 0 },
    tests: [
      { id: testId, status: "FAILED", log_line: 76 },
      {
        id: "test/test_widget_rangeslider.py::test_other",
        status: "PASSED",
        log_line: 70,
      },
    ],
  },
  patch: {
    files: [
      {
        path: rangeslider,
        scratch: false,
        hunks: [
          {
            index: 0,
            old_start: 7,
            new_start: 7,
            text: " Slider bar\n-old doc\n+new doc\n",
            matching_edits: [
              {
                position: 12,
                match: "exact",
                reason: "all 1 added line appears in this edit",
              },
              {
                position: 5,
                match: "other_applied",
                reason:
                  "an applied edit to this file; none of its new lines are in this hunk",
              },
            ],
            rejected_attempts: rejected1001,
          },
        ],
      },
      {
        path: "reproduce.py",
        scratch: true,
        hunks: [
          {
            index: 0,
            old_start: 0,
            new_start: 1,
            text: "+print(1)\n",
            matching_edits: null,
            rejected_attempts: null,
          },
        ],
      },
    ],
  },
  reference: {
    found: true,
    files: [
      {
        path: "pygame_menu/version.py",
        scratch: false,
        ignored: true,
        hunks: [
          { index: 0, old_start: 30, new_start: 30, text: "-4.1.0\n+4.1.1\n" },
        ],
      },
      {
        path: rangeslider,
        scratch: false,
        ignored: false,
        hunks: [
          {
            index: 0,
            old_start: 816,
            new_start: 816,
            text: " ctx\n-        assert 0 <= d <= 1\n",
          },
        ],
      },
    ],
    target_tests: [testId],
    kept_tests_count: 7,
    target_results: { passed: [], failed: [testId], not_reported: [] },
    kept_failed: [],
  },
  reference_comparison: {
    files: [
      {
        path: rangeslider,
        in_final_patch: true,
        in_reference: true,
        overlaps: false,
        distance_lines: 803,
      },
    ],
  },
  summary: {
    category: "other_region",
    headline: headline1001,
    start_step: 12,
    start_reason: "Step 13 wrote the change that reached the final patch",
    evidence: [
      {
        text: `Target test failed in the hidden tests: ${testId}`,
        steps: [],
        hunk: null,
        test: testId,
      },
      {
        text: `The final patch's hunk 1 in ${rangeslider} matches the edit at Step 13`,
        steps: [12],
        hunk: { path: rangeslider, index: 0 },
        test: null,
      },
      {
        text: "Failure flag: 20 edits in a row were rejected",
        steps: Array.from({ length: 20 }, (_, i) => 15 + i),
        hunk: null,
        test: null,
      },
      {
        text: "The run was cut off because its history got too long",
        steps: [],
        hunk: null,
        test: null,
      },
      {
        text: "The final patch also adds reproduce.py",
        steps: [],
        hunk: null,
        test: null,
      },
    ],
  },
};

const selectStep = vi.fn<(index: number) => void>();
function Panel() {
  const { state, reload } = useLoad(() => getRunOutcome(7), []);
  return (
    <RunEvaluation state={state} reload={reload} onSelectStep={selectStep} />
  );
}
function open({ details = true } = {}) {
  if (details) localStorage.setItem(DETAILS_KEY, "true");
  return render(
    <MantineProvider env="test">
      <MemoryRouter>
        <Panel />
      </MemoryRouter>
    </MantineProvider>,
  );
}
function serve(outcome: RunOutcome) {
  request.mockResolvedValueOnce(Response.json(outcome));
}
// The details, by the toggle's aria-controls.
function details() {
  const toggle = screen.getByRole("button", { name: /Show evaluation/ });
  return document.getElementById(toggle.getAttribute("aria-controls")!)!;
}

beforeEach(() => {
  window.matchMedia = vi.fn().mockReturnValue({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  vi.stubGlobal("fetch", request.mockReset());
  vi.mocked(useLoginState).mockReturnValue("logged-in");
  selectStep.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it("shows row 1001's headline on the compact line, with the details closed", async () => {
  serve(row1001);
  open({ details: false });
  const [onLine, inDetails] = await screen.findAllByText(headline1001);
  expect(details().hidden).toBe(true);
  expect(details().contains(onLine)).toBe(false);
  // The full text again in the details, shown only on a phone, where the line clamps it.
  expect(details().contains(inDetails)).toBe(true);
  // Start here is the flag row's button (B2), not repeated on this line.
  expect(screen.queryByText(/Start here/)).toBeNull();
});

it("selects row 1001's cited steps, opens its hunk and its test's log line", async () => {
  serve(row1001);
  open();
  const evidence = await screen.findByRole("list", { name: "Evidence" });
  const lines = within(evidence).getAllByRole("listitem");
  expect(lines).toHaveLength(5);
  // Step 13 is AEN 13 (position 12 + 1); a range selects its first step.
  fireEvent.click(within(lines[1]).getByRole("button", { name: "Step 13" }));
  expect(selectStep).toHaveBeenLastCalledWith(13);
  fireEvent.click(
    within(lines[2]).getByRole("button", { name: "Steps 16–35" }),
  );
  expect(selectStep).toHaveBeenLastCalledWith(16);
  expect(within(lines[3]).queryByRole("button")).toBeNull();

  fireEvent.click(
    within(lines[1]).getByRole("button", { name: "Show hunk 1" }),
  );
  const hunkSummary = screen
    .getByText("Hunk 1 · Old line 7, new line 7")
    .closest("summary")!;
  expect(hunkSummary.closest("details")!.open).toBe(true);
  expect(document.activeElement).toBe(hunkSummary);

  const log = "a\nb\nFAILED " + testId + "\nc\nd";
  request.mockResolvedValueOnce(
    Response.json({
      name: "eval_log",
      total_chars: log.length,
      offset: 0,
      text: log,
      partial: false,
      truncated_at_source: false,
    }),
  );
  fireEvent.click(
    within(lines[0]).getByRole("button", { name: "Show log line" }),
  );
  const testSummary = screen.getByText(testId, { selector: "summary *" });
  expect(testSummary.closest("details")!.open).toBe(true);
  expect(document.activeElement).toBe(testSummary.closest("summary"));
});

it("shows row 1001's matching edit, other edits and rejected attempts on its hunk", async () => {
  serve(row1001);
  open();
  expect(
    await screen.findByText("· Matching edit: Step 13", {
      selector: "summary *",
    }),
  ).toBeTruthy();
  const hunk = screen
    .getByText("Hunk 1 · Old line 7, new line 7")
    .closest("details")!;
  const matching = within(hunk).getByRole("group", { name: "Matching edit:" });
  fireEvent.click(within(matching).getByRole("button", { name: "Step 13" }));
  expect(selectStep).toHaveBeenLastCalledWith(13);
  expect(within(matching).getByText(/all 1 added line appears/)).toBeTruthy();

  const others = within(hunk).getByRole("list", {
    name: "Other edits to this file",
  });
  expect(within(others).getByRole("button", { name: "Step 6" })).toBeTruthy();
  expect(within(others).getByText(/none of its new lines/)).toBeTruthy();

  const rejected = within(hunk).getByRole("group", {
    name: "Rejected attempts:",
  });
  expect(
    within(rejected)
      .getAllByRole("button")
      .map((button) => button.textContent),
  ).toEqual(["Steps 16–35"]);
  // An edit with no output isn't a rejected one, so it has its own row.
  const noOutput = within(hunk).getByRole("group", {
    name: "No output recorded:",
  });
  expect(
    within(noOutput)
      .getAllByRole("button")
      .map((button) => button.textContent),
  ).toEqual(["Step 36"]);
  expect(within(hunk).queryByText(/outcome unknown/)).toBeNull();
  fireEvent.click(within(noOutput).getByRole("button", { name: "Step 36" }));
  expect(selectStep).toHaveBeenLastCalledWith(36);
  fireEvent.click(
    within(rejected).getByRole("button", { name: "Steps 16–35" }),
  );
  expect(selectStep).toHaveBeenLastCalledWith(16);

  // A scratch file's hunk has no matching edits to show.
  const scratch = screen
    .getByText("Hunk 1 · New file, line 1")
    .closest("details")!;
  expect(within(scratch).queryByText(/matching edit/i)).toBeNull();
});

it("says No matching edit recorded for a hunk without one", async () => {
  const [product, scratch] = row1001.patch!.files!;
  serve({
    ...row1001,
    patch: {
      files: [
        {
          ...product,
          hunks: [
            { ...product.hunks[0], matching_edits: [], rejected_attempts: [] },
          ],
        },
        scratch,
      ],
    },
  });
  open();
  expect(
    await screen.findByText("· No matching edit recorded", {
      selector: "summary *",
    }),
  ).toBeTruthy();
  expect(
    screen.getByText("No matching edit recorded", { selector: "p" }),
  ).toBeTruthy();
  expect(screen.queryByText("Rejected attempts:")).toBeNull();
  expect(screen.queryByText("No output recorded:")).toBeNull();
});

it("shows only the No output recorded row when no edit was rejected", async () => {
  const [product, scratch] = row1001.patch!.files!;
  serve({
    ...row1001,
    patch: {
      files: [
        {
          ...product,
          hunks: [
            {
              ...product.hunks[0],
              rejected_attempts: [{ position: 35, result: "outcome_unknown" }],
            },
          ],
        },
        scratch,
      ],
    },
  });
  open();
  const noOutput = await screen.findByRole("group", {
    name: "No output recorded:",
  });
  expect(
    within(noOutput).getByRole("button", { name: "Step 36" }),
  ).toBeTruthy();
  expect(screen.queryByText("Rejected attempts:")).toBeNull();
});

it("compares row 1001 with its reference fix on the Reference fix tab", async () => {
  serve(row1001);
  open();
  const tab = await screen.findByRole("tab", { name: "Reference fix" });
  expect(screen.getByRole("tab", { name: "Final patch" })).toBeTruthy();
  fireEvent.click(tab);
  const panel = screen.getByRole("tabpanel", { name: "Reference fix" });
  expect(within(panel).getByText("About 800 lines apart")).toBeTruthy();
  expect(within(panel).getByText(rangeslider)).toBeTruthy();
  expect(
    within(panel).getByText("Hunk 1 · Old line 816, new line 816"),
  ).toBeTruthy();
  // The version bump is noise: listed apart, after the compared files.
  const ignoredHeading = within(panel).getByText(
    "Also changed by the reference (not compared)",
  );
  expect(
    ignoredHeading.compareDocumentPosition(
      within(panel).getByText("pygame_menu/version.py"),
    ) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  // The reference's hunks carry no matching edits and take no hunk ids.
  expect(within(panel).queryByText(/Matching edit/)).toBeNull();
  expect(panel.querySelector("details[id]")).toBeNull();

  // An evidence hunk brings the final patch back.
  fireEvent.click(screen.getByRole("button", { name: "Show hunk 1" }));
  expect(
    screen
      .getByRole("tab", { name: "Final patch" })
      .getAttribute("aria-selected"),
  ).toBe("true");
});

it("lists row 1001's target tests by result", async () => {
  serve(row1001);
  open();
  const failedList = await screen.findByRole("list", { name: "Failed" });
  expect(within(failedList).getByText(testId)).toBeTruthy();
  expect(
    screen.getByText("No kept test failed in the log (7 kept tests)"),
  ).toBeTruthy();
  expect(screen.queryByText("Tests that broke")).toBeNull();
});

const lexiconTest =
  "tests/test_output.py::test_output_function_outputs_json_as_text";
// Row 0: the final patch changes memset.py; the reference fix changes cli.py.
const row0: RunOutcome = {
  ...row1001,
  exit_status: "submitted",
  evaluation: {
    parsed: true,
    complete: true,
    counts_from_summary: true,
    counts: { failed: 5, passed: 0, errors: 0, skipped: 0 },
    tests: [{ id: lexiconTest, status: "FAILED", log_line: 40 }],
  },
  patch: {
    files: [
      {
        path: "lexicon/providers/memset.py",
        scratch: false,
        hunks: [
          {
            index: 0,
            old_start: 20,
            new_start: 20,
            text: "-a\n+b\n",
            matching_edits: [],
            rejected_attempts: [],
          },
        ],
      },
    ],
  },
  reference: {
    found: true,
    files: [
      {
        path: "lexicon/cli.py",
        scratch: false,
        ignored: false,
        hunks: [{ index: 0, old_start: 14, new_start: 14, text: "-x\n+y\n" }],
      },
    ],
    target_tests: [lexiconTest, "tests/test_output.py::test_other"],
    kept_tests_count: 3,
    target_results: {
      passed: [],
      failed: [lexiconTest],
      not_reported: ["tests/test_output.py::test_other"],
    },
    kept_failed: ["tests/test_kept.py::test_broke"],
  },
  reference_comparison: {
    files: [
      {
        path: "lexicon/providers/memset.py",
        in_final_patch: true,
        in_reference: false,
        overlaps: false,
        distance_lines: null,
      },
      {
        path: "lexicon/cli.py",
        in_final_patch: false,
        in_reference: true,
        overlaps: false,
        distance_lines: null,
      },
    ],
  },
  summary: {
    category: "other_files",
    headline:
      "The final patch changes lexicon/providers/memset.py; the reference fix changes lexicon/cli.py",
    start_step: null,
    start_reason: null,
    evidence: [],
  },
};

it("places row 0's memset.py and cli.py and names its unreported and broken tests", async () => {
  serve(row0);
  open();
  fireEvent.click(await screen.findByRole("tab", { name: "Reference fix" }));
  const panel = screen.getByRole("tabpanel", { name: "Reference fix" });
  const memset = within(panel).getByText("lexicon/providers/memset.py");
  expect(memset.nextElementSibling?.textContent).toBe(
    "Only in the final patch",
  );
  const cli = within(panel).getByText("lexicon/cli.py");
  expect(cli.nextElementSibling?.textContent).toBe("Only in the reference fix");
  expect(
    within(
      screen.getByRole("list", { name: "Not reported or skipped" }),
    ).getByText("tests/test_output.py::test_other"),
  ).toBeTruthy();
  expect(
    within(screen.getByRole("list", { name: "Tests that broke" })).getByText(
      "tests/test_kept.py::test_broke",
    ),
  ).toBeTruthy();
});

it("says Same region for row 1000 and shows no headline for a solved run", async () => {
  serve({
    ...row1001,
    judgement: { solved: true, basis: "hidden_tests", score: null },
    exit_status: "submitted",
    reference: {
      ...row1001.reference!,
      target_results: { passed: [testId], failed: [], not_reported: [] },
    },
    reference_comparison: {
      files: [
        {
          path: rangeslider,
          in_final_patch: true,
          in_reference: true,
          overlaps: true,
          distance_lines: 0,
        },
      ],
    },
    summary: {
      category: "solved",
      headline: "Solved: all hidden tests passed",
      start_step: null,
      start_reason: null,
      evidence: [],
    },
  });
  open();
  expect(await screen.findByText("Solved")).toBeTruthy();
  expect(screen.queryByText("Solved: all hidden tests passed")).toBeNull();
  expect(screen.queryByRole("list", { name: "Evidence" })).toBeNull();
  expect(
    within(screen.getByRole("list", { name: "Passed" })).getByText(testId),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole("tab", { name: "Reference fix" }));
  expect(screen.getByText("Same region")).toBeTruthy();
});

it("shows evidence without a headline when no rule is certain", async () => {
  serve({
    ...row1001,
    summary: { ...row1001.summary!, category: null, headline: null },
  });
  open({ details: false });
  await screen.findByText("1 failed, 7 passed");
  expect(screen.queryByText(headline1001)).toBeNull();
  expect(
    within(
      screen.getByRole("list", { name: "Evidence", hidden: true }),
    ).getAllByRole("listitem", { hidden: true }),
  ).toHaveLength(5);
});

it("gives a SWE-chat session no reference tab and no error", async () => {
  serve({
    run_id: 7,
    source: "swe-chat",
    judgement: { solved: false, basis: "ai_score", score: 64 },
    exit_status: null,
    artifacts: {
      eval_log: { status: "missing", chars: null },
      final_patch: { status: "missing", chars: null },
    },
    evaluation: null,
    patch: null,
    reference: null,
    reference_comparison: null,
    summary: {
      category: null,
      headline: null,
      start_step: null,
      start_reason: null,
      evidence: [
        {
          text: "Failure flag: 3 errors in a row",
          steps: [3, 4, 5],
          hunk: null,
          test: null,
        },
      ],
    },
  });
  open();
  expect(await screen.findByText(/AI score/)).toBeTruthy();
  expect(screen.queryByRole("tab")).toBeNull();
  expect(screen.queryByText(/Reference fix/)).toBeNull();
  expect(screen.getByRole("heading", { name: "Final patch" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Steps 4–6" }));
  expect(selectStep).toHaveBeenLastCalledWith(4);
  expect(screen.queryByText(/Couldn’t load/)).toBeNull();
});

it.each([
  [null, "Reference fix unavailable"],
  [
    {
      found: false,
      files: [],
      target_tests: [],
      kept_tests_count: 0,
      target_results: { passed: [], failed: [], not_reported: [] },
      kept_failed: [],
    },
    "No reference fix for this task",
  ],
])("names a missing reference fix (%#)", async (reference, words) => {
  serve({
    ...row1001,
    reference,
    reference_comparison: null,
    summary: { ...row1001.summary!, category: null, headline: null },
  });
  open();
  fireEvent.click(await screen.findByRole("tab", { name: "Reference fix" }));
  expect(screen.getByText(words)).toBeTruthy();
  expect(screen.queryByText("Target tests")).toBeNull();
});

it("says the kept tests are unknown, never that none broke", async () => {
  serve({
    ...row1001,
    reference: { ...row1001.reference!, kept_tests_count: null },
  });
  open();
  expect(
    await screen.findByText(
      "The kept tests are unknown, so it isn’t known whether any broke",
    ),
  ).toBeTruthy();
  expect(screen.queryByText(/No kept test failed/)).toBeNull();
});

it("says the kept tests are unknown also without target tests", async () => {
  serve({
    ...row1001,
    reference: {
      ...row1001.reference!,
      target_tests: [],
      target_results: { passed: [], failed: [], not_reported: [] },
      kept_tests_count: null,
    },
    summary: { ...row1001.summary!, evidence: [] },
  });
  open();
  expect(
    await screen.findByText(
      "The kept tests are unknown, so it isn’t known whether any broke",
    ),
  ).toBeTruthy();
  expect(screen.queryByText("Target tests")).toBeNull();
});

it("offers no Show hunk on an older import whose final patch isn't shown", async () => {
  serve({
    ...row1001,
    artifacts: {
      eval_log: { status: "not_fetched", chars: null },
      final_patch: present,
    },
  });
  open();
  expect(await screen.findByRole("list", { name: "Evidence" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Show hunk/ })).toBeNull();
  expect(screen.queryByRole("button", { name: "Show log line" })).toBeNull();
  // Steps can still be selected: they are on the run page, not in the details.
  expect(screen.getByRole("button", { name: "Step 13" })).toBeTruthy();
});

it("says No exact matching edit in an opened hunk with only other edits", async () => {
  const [product, scratch] = row1001.patch!.files!;
  serve({
    ...row1001,
    patch: {
      files: [
        {
          ...product,
          hunks: [
            {
              ...product.hunks[0],
              matching_edits: [
                {
                  position: 8,
                  match: "partial",
                  reason: "1 of 2 added lines appears",
                },
              ],
            },
          ],
        },
        scratch,
      ],
    },
  });
  open();
  const note = await screen.findByText("· No exact matching edit", {
    selector: "summary *",
  });
  const hunk = note.closest("details")!;
  const body = within(hunk).getByText("No exact matching edit", {
    selector: "p",
  });
  expect(
    body.compareDocumentPosition(
      within(hunk).getByText("Other edits to this file"),
    ) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

it("puts the kept tests under their own heading", async () => {
  serve({
    ...row1001,
    reference: {
      ...row1001.reference!,
      kept_failed: ["tests/test_k.py::test_kept"],
    },
  });
  open();
  const kept = await screen.findByRole("heading", { name: "Kept tests" });
  expect(
    kept.compareDocumentPosition(
      screen.getByRole("list", { name: "Tests that broke" }),
    ) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

it("says a found reference fix with no files changes none", async () => {
  serve({
    ...row1001,
    reference: { ...row1001.reference!, files: [] },
    reference_comparison: null,
  });
  open();
  fireEvent.click(await screen.findByRole("tab", { name: "Reference fix" }));
  expect(screen.getByText("The reference fix changes no files")).toBeTruthy();
  expect(screen.queryByText(/only files that aren’t compared/)).toBeNull();
});

it("keeps an Evidence heading without lines to phones only", async () => {
  serve({ ...row1001, summary: { ...row1001.summary!, evidence: [] } });
  open();
  const heading = await screen.findByRole("heading", { name: "Evidence" });
  // The phone-only class (display: none from sm; CSS modules aren't applied in jsdom).
  expect(heading.parentElement!.className).toMatch(/fullHeadline/);
  expect(screen.queryByRole("list", { name: "Evidence" })).toBeNull();
});

it("gives a path listed twice in the final patch its hunk ids once", async () => {
  const [product] = row1001.patch!.files!;
  serve({ ...row1001, patch: { files: [product, { ...product }] } });
  open();
  await screen.findAllByText("Hunk 1 · Old line 7, new line 7");
  const ids = [...document.querySelectorAll("details[id]")].map((d) => d.id);
  expect(new Set(ids).size).toBe(ids.length);
});
