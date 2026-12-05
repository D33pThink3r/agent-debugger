import { generatePath } from "react-router";

// The app's page addresses, for routes and links.
export const ROUTES = {
  // The start page: the homepage (#44).
  home: "/",
  // The run library: the table of imported runs.
  runs: "/runs",
  // The run page: one run, by its id (runPath gives a run's address).
  run: "/runs/:runId",
  // The login page. The poster's QR code opens it as /login#key=<the demo login key>.
  login: "/login",
} as const;

// The address of one run's run page.
export function runPath(id: number): string {
  return generatePath(ROUTES.run, { runId: String(id) });
}

// A run id as people write it: digits without a leading zero. Number() alone would also
// read "0x10" or "1e1" as a run.
const RUN_ID = /^[1-9]\d*$/;

// The run id in a run page's address, or null if it can't be a run's id.
export function parseRunId(param: string | undefined): number | null {
  return param !== undefined && RUN_ID.test(param) ? Number(param) : null;
}
