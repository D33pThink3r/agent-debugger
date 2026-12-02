// Words the app shows in more than one place.

// The app's name, in the navbar and as the run page's title.
export const APP_NAME = "Agent Run Debugger";

// What to do when a backend request fails, after the sentence that says what failed.
export const BACKEND_DOWN_HINT =
  "Check that the backend is running, then try again.";

// "1 error", "3 errors": the count and the word, with an "s" unless the count is 1.
export function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}
