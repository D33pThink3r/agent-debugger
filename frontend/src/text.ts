// Words the app shows in more than one place.

import { isHuggingFaceError } from "./api";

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

// What to do when a backend request fails, after the sentence that says what failed.
export const BACKEND_DOWN_HINT =
  "Check that the backend is running, then try again.";

// The list of imported runs, in the run library and the run sidebar: while it loads, and
// when it can't be loaded.
export const LOADING_RUNS = "Loading runs …";
export const RUNS_NOT_LOADED = `The runs could not be loaded. ${BACKEND_DOWN_HINT}`;

// The same hint, for a request that needs Hugging Face: the backend works, but Hugging Face
// couldn't be reached or sent something the backend can't read.
export function failureHint(error: unknown): string {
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
