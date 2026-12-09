import type { AenKind } from "./aens";
import type { PairMatch, PhaseKind, StepResult } from "./api";

// The homepage's one fixed sample run (#44), shared by its hero picture and its feature
// drawings, so they all show the same run. It is not a real run, and the page says it is a
// sample.

// The file the sample run works on.
export const SAMPLE_FILE = "reproduce.py";

// Every step, in order (step 1 first): its result, its kind and one line of what it did.
// The story: the agent reproduces a parser bug, fixes the parser, then breaks its own
// script at step 14 (line 4), sees it fail at step 15 and repairs it at step 16.
// prettier-ignore
const STEPS: { result: StepResult; kind: AenKind; line: string }[] = [
  { result: "success", kind: "command", line: "ls" },
  { result: "success", kind: "function_call", line: "open parse.py" },
  { result: "unknown", kind: "message", line: "The parser reads each row as a string." },
  { result: "success", kind: "edit", line: `create ${SAMPLE_FILE}` },
  { result: "success", kind: "edit", line: "edit 1:6" },
  { result: "error", kind: "command", line: `python ${SAMPLE_FILE}` },
  { result: "success", kind: "function_call", line: "search_file parse_row" },
  { result: "success", kind: "function_call", line: "goto 42" },
  { result: "unknown", kind: "message", line: "parse_row indexes a string, not a dict." },
  { result: "success", kind: "edit", line: "edit 42:44" },
  { result: "error", kind: "command", line: "pytest tests/test_parse.py" },
  { result: "success", kind: "edit", line: "edit 45:45" },
  { result: "success", kind: "message", line: "The parser is fixed; now the script." },
  { result: "success", kind: "edit", line: "edit 4:4" },
  { result: "error", kind: "command", line: `python ${SAMPLE_FILE}` },
  { result: "success", kind: "edit", line: "edit 4:4" },
  { result: "success", kind: "command", line: `python ${SAMPLE_FILE}` },
  { result: "unknown", kind: "message", line: "The script runs without an error now." },
  { result: "success", kind: "function_call", line: "open tests/test_parse.py" },
  { result: "success", kind: "edit", line: "edit 12:18" },
  { result: "success", kind: "command", line: "pytest tests/test_parse.py" },
  { result: "success", kind: "command", line: "pytest" },
  { result: "success", kind: "command", line: `rm ${SAMPLE_FILE}` },
  { result: "success", kind: "function_call", line: "submit" },
];

export const SAMPLE_STEP_COUNT = STEPS.length;

// Each AEN's result, as the timeline's strip shows them: the task (null), then the steps.
export const SAMPLE_RESULTS: (StepResult | null)[] = [
  null,
  ...STEPS.map((step) => step.result),
];

// The step the pictures centre on: the sample's last error, the one a reader would look for.
export const FAILING_STEP =
  STEPS.map((step) => step.result).lastIndexOf("error") + 1;

export interface SampleStep {
  number: number;
  result: StepResult;
  kind: AenKind;
  line: string;
}

// A step of the sample, by its number (from 1).
export function getSampleStep(number: number): SampleStep {
  const step = STEPS[number - 1];
  if (!step) throw new RangeError(`The sample run has no step ${number}`);
  return { number, ...step };
}

// The AI's answer for the sample's full test run (#65, "Where should I look?"): a step with
// long output, so the card asks the AI which line to read rather than showing it.
export const HINT_SAMPLE = {
  step: 22,
  why: "The agent ran the whole test suite to check that the parser fix broke no other test.",
  look: "Line 9 shows all 48 tests passed, so the fix holds.",
} as const;

// The failing step's output and exit code, as the run recorded them: its traceback points at
// line 4, the line the edit before it changed.
export const FAILING_OUTPUT = {
  text: [
    "Traceback (most recent call last):",
    `  File "${SAMPLE_FILE}", line 4, in <module>`,
    "TypeError: string indices must be integers",
  ].join("\n"),
  exitCode: 1,
};

// A phase in the comparison drawing: its kind, its steps and the file it works on.
export interface SamplePhase {
  kind: PhaseKind;
  first: number;
  last: number;
  file: string;
}

// The comparison drawing (#63): the sample run's first three phases as Run A, beside a failed
// run of the same task as Run B, in the rows the phase comparison gives them. Both explore
// parse.py and reproduce the bug; then Run A changes the parser while Run B changes cli.py, so
// the third row is the first divergence.
export const COMPARED_PHASE_ROWS: {
  a: SamplePhase;
  b: SamplePhase;
  match: PairMatch;
}[] = [
  {
    a: { kind: "explore", first: 1, last: 3, file: "parse.py" },
    b: { kind: "explore", first: 1, last: 4, file: "parse.py" },
    match: "same",
  },
  {
    a: { kind: "reproduce", first: 4, last: 6, file: SAMPLE_FILE },
    b: { kind: "reproduce", first: 5, last: 7, file: SAMPLE_FILE },
    match: "same",
  },
  {
    a: { kind: "change", first: 7, last: 12, file: "parse.py" },
    b: { kind: "change", first: 8, last: 15, file: "cli.py" },
    match: "different",
  },
];
