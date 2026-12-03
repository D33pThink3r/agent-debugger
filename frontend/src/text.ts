// Words the app shows in more than one place.

import { ApiError } from "./api";

// The app's name, in the navbar and as the run page's title.
export const APP_NAME = "Agent Run Debugger";

// What to do when a backend request fails, after the sentence that says what failed.
export const BACKEND_DOWN_HINT =
  "Check that the backend is running, then try again.";

// The same, for a request that needs Hugging Face: a 502 means the backend works, but Hugging
// Face couldn't be reached or sent something the backend can't read.
export function failureHint(error: unknown): string {
  if (error instanceof ApiError && error.status === 502) {
    return "Hugging Face could not be reached or sent something unexpected. Try again in a moment.";
  }
  return BACKEND_DOWN_HINT;
}

// "1 error", "3 errors", "1,234 steps": the count with thousands separators and the word,
// with an "s" unless the count is 1.
export function plural(count: number, word: string): string {
  return `${count.toLocaleString("en-US")} ${word}${count === 1 ? "" : "s"}`;
}
