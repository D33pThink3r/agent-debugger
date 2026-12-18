// Words the app shows in more than one place.

import {
  errorDetail,
  isHuggingFaceError,
  isInvalidRequest,
  isNotLoggedIn,
  type RunSource,
} from "./api";

// The mark of an AI concern (GLOSSARY: Concern), on the screen and in the names a screen
// reader hears, so both say the same words (§2 consistency).
export const AI_CONCERN = "AI concern";

// The mark of the AI analysis (#62, GLOSSARY: Analysis): its heading at the top of the Flags
// panel, and the name of its claims as a flag's source.
export const AI_ANALYSIS = "AI analysis";

// A merged flag's other sources (#62), as their list's name.
export const ALSO_FOUND_BY = "Also found by";

// The analysis's off-track phase, as a line of that phase's AI concern (#62).
export const OFF_TRACK_HERE = "The run went off track in this phase.";

// Counts in the reader's own format, for example "80,036".
export const NUMBER_FORMAT = new Intl.NumberFormat();

// Dates in the reader's own locale and time zone: a day, for example "1 Dec 2026" (when a
// SWE-chat session ran), or a day and a time, "1 Dec 2026, 14:03" (when a run was imported).
const DATE_STYLE = "medium";
export const DATE_FORMAT = new Intl.DateTimeFormat(undefined, {
  dateStyle: DATE_STYLE,
});
export const DATE_TIME_FORMAT = new Intl.DateTimeFormat(undefined, {
  dateStyle: DATE_STYLE,
  timeStyle: "short",
});

// An ISO 8601 date from the backend as a day, or null if there is none or it can't be read.
export function formatDate(value: string | null): string | null {
  if (value === null) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : DATE_FORMAT.format(date);
}

// A SWE-chat session's score, as the import popup and the run library show it: "score 95".
export function formatScore(score: number): string {
  return `score ${NUMBER_FORMAT.format(score)}`;
}

// Where a run came from: its name in a control or a column (label), and inside a sentence
// such as "2 run-file runs" (inSentence). The import popup's dataset switch uses the same
// names, so a run is called what it was called when it was imported.
export const RUN_SOURCES: Record<
  RunSource,
  { label: string; inSentence: string }
> = {
  nebius: { label: "nebius", inSentence: "nebius" },
  "swe-chat": { label: "SWE-chat", inSentence: "SWE-chat" },
  "claude-code": { label: "Claude Code", inSentence: "Claude Code" },
  file: { label: "Run file", inSentence: "run-file" },
};

// Under the upload's drop zone. Reading runs needs no login (design-principles.md, "Only
// changes need a login"), so whatever is uploaded becomes public, and a Claude Code
// transcript holds a person's own prompts, files and command output (§2 error prevention:
// say it before the upload, not after).
export const UPLOAD_PRIVACY_NOTE =
  "Anyone can read imported runs without logging in. Don't upload a transcript or run file that holds secrets or private code.";

// The app's name, in the navbar.
export const APP_NAME = "Agent Run Debugger";

// The run library's name: its navbar link and page title, and the run sidebar's title and
// landmark, since both list the runs.
export const RUNS = "Runs";

// The same page inside a sentence or a link that leads to it ("Back to the run library"),
// on the homepage, the 404 page and the empty run sidebar.
export const RUN_LIBRARY = "run library";

// The run sidebar's and the run library's buttons that start choosing runs to compare
// (#20), so both say the same.
export const COMPARE_RUNS = "Compare runs";

// The comparison page's name: its navbar link and its title (#20).
export const COMPARISON = "Comparison";

// The one verb for choosing runs to compare (#20): the dropdowns, the checkboxes and the
// hints all say "Choose".
export const CHOOSE = "Choose";

// A first run is picked, and its task has no other run to compare it with (#20).
export const NO_OTHER_RUN = "No other run of this task";

// Over the comparison's first divergence, and in both runs' full content on a row that
// differs (#20).
export const DIVERGE_HERE = "The runs diverge here";

// Between a run's details in a line: "Failed · 14 steps", "SWE-chat · score 72".
export const DETAIL_SEPARATOR = " · ";

// Why two runs can't be compared: the backend's words (DIFFERENT_TASKS_MESSAGE in
// backend/main.py), so the app says it the same way everywhere.
export const DIFFERENT_TASKS = "Only runs of the same task can be compared";

// The run library's import button, and the popup it opens.
export const IMPORT_RUNS = "Import runs";

// The login page's name and button, and the navbar's link to it; the navbar's logout button.
export const LOG_IN = "Log in";
export const LOG_OUT = "Log out";

// A login key the backend refused, under the key's field: what is wrong, and how to fix it.
export const WRONG_LOGIN_KEY =
  "That login key isn't right. Check it for typos, or scan the QR code on the poster again.";

// What to do when a change was refused because the login ended (it timed out, or this
// browser logged out in another tab), after the sentence that says what failed.
export const LOGIN_ENDED_HINT =
  "Your login has ended: log in again, then try again.";

// What to do when a backend request fails, after the sentence that says what failed.
export const BACKEND_DOWN_HINT =
  "Check that the backend is running, then try again.";

// Asking the AI where to look in a step's output (#65, Where to look decisions 8 and 11).
export const WHERE_TO_LOOK = {
  button: "Where should I look?",
  label: `AI${DETAIL_SEPARATOR}Where to look`,
  logIn: "Log in to ask where to look",
  running: "Asking the AI where to look …",
  rateLimited:
    "The AI has had too many questions this minute. Try again in a minute.",
  notConfigured: "The AI isn't set up on this server.",
  notLoaded: `The answer could not be loaded. ${BACKEND_DOWN_HINT}`,
  goToLine: (line: number) => `Go to line ${line}`,
  lookHere: "Look here",
} as const;

// The list of imported runs, in the run library and the run sidebar: while it loads, and
// when it can't be loaded.
export const LOADING_RUNS = "Loading runs …";
export const RUNS_NOT_LOADED = `The runs could not be loaded. ${BACKEND_DOWN_HINT}`;

// One run, on its run page.
export const LOADING_RUN = "Loading run …";
export const RUN_NOT_LOADED = `The run could not be loaded. ${BACKEND_DOWN_HINT}`;

// Before a run's first phase search (#64): the graph page's panel, and the question on the
// graph page and behind the run screen's "Graph" button.
export const NO_PHASES_YET = "This run has no phases yet";
export const FIND_PHASES_COST =
  "The AI model reads all its steps to find them, which takes a minute or more.";
// The question, spread into ConfirmPopup or ConfirmFirst: "Show steps" is the safe choice,
// first and focused.
export const FIND_PHASES_QUESTION = {
  title: "Find phases?",
  children: `${NO_PHASES_YET}. ${FIND_PHASES_COST}`,
  confirmLabel: "Find phases",
  cancelLabel: "Show steps",
} as const;

// The backend's reason as a sentence: with a full stop, but never two.
function asSentence(text: string): string {
  return text.endsWith(".") ? text : `${text}.`;
}

// The same hint, for a request that needs Hugging Face: the backend works, but Hugging Face
// couldn't be reached or sent something the backend can't read. When the backend says why,
// its words are shown as they are: they also say what to do, "Try again in a moment" when
// Hugging Face can't be reached, and nothing to wait for when the token is missing (§2 error
// messages: how to fix it; HUGGING_FACE_DOWN_MESSAGE in backend/main.py). A request the
// backend refused gets its reason too, such as a SWE-chat session whose transcript is too
// large. Without the backend's words, the general hint.
export function failureHint(error: unknown): string {
  if (isNotLoggedIn(error)) return LOGIN_ENDED_HINT;
  const detail = errorDetail(error);
  if (
    detail !== null &&
    (isHuggingFaceError(error) || isInvalidRequest(error))
  ) {
    return asSentence(detail);
  }
  if (isHuggingFaceError(error)) {
    return "Hugging Face could not be reached or sent something unexpected. Try again in a moment.";
  }
  return BACKEND_DOWN_HINT;
}

// "1 error", "3 errors", "1,234 steps": the count with thousands separators and the word,
// with an "s" unless the count is 1.
export function plural(count: number, word: string): string {
  return `${count.toLocaleString("en-US")} ${word}${count === 1 ? "" : "s"}`;
}

// Items in a list a reader can follow: "a", "a and b", "a, b and c".
export function joinList(items: string[]): string {
  if (items.length === 0) return "";
  if (items.length === 1) return items[0];
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

// The words inside a sentence: "Step 9" becomes "step 9", "Only in Run B" "only in Run B".
export function lowerFirst(text: string): string {
  return text.slice(0, 1).toLowerCase() + text.slice(1);
}
