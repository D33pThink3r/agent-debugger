// Words the app shows in more than one place.

// The app's name, in the navbar and as the run page's title.
export const APP_NAME = "Agent Run Debugger";

// "1 error", "3 errors": the count and the word, with an "s" unless the count is 1.
export function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}
