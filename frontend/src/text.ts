// Words the app shows in more than one place.

import {
  errorDetail,
  isHuggingFaceError,
  isInvalidRequest,
  isNotLoggedIn,
  type RunSource,
} from "./api";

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
// such as "2 uploaded runs" (inSentence). The import popup's dataset switch uses the same
// names, so a run is called what it was called when it was imported.
export const RUN_SOURCES: Record<
  RunSource,
  { label: string; inSentence: string }
> = {
  nebius: { label: "nebius", inSentence: "nebius" },
  "swe-chat": { label: "SWE-chat", inSentence: "SWE-chat" },
  file: { label: "Uploaded", inSentence: "uploaded" },
};

// The app's name, in the navbar.
export const APP_NAME = "Agent Run Debugger";

// The run library's name: its navbar link and page title, and the run sidebar's title and
// landmark, since both list the runs.
export const RUNS = "Runs";

// The same page inside a sentence or a link that leads to it ("Back to the run library"),
// on the homepage, the 404 page and the empty run sidebar.
export const RUN_LIBRARY = "run library";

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

// The list of imported runs, in the run library and the run sidebar: while it loads, and
// when it can't be loaded.
export const LOADING_RUNS = "Loading runs …";
export const RUNS_NOT_LOADED = `The runs could not be loaded. ${BACKEND_DOWN_HINT}`;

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
