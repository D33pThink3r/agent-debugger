import { generatePath } from "react-router";

export const ROUTES = {
  home: "/",
  runs: "/runs",
  run: "/runs/:runId",
  // The poster's QR code opens it as /login#key=<the demo login key>.
  login: "/login",
} as const;

export function runPath(id: number): string {
  return generatePath(ROUTES.run, { runId: String(id) });
}

// A run id as people write it: digits without a leading zero. Number() alone would also
// read "0x10" or "1e1" as a run.
const RUN_ID = /^[1-9]\d*$/;

export function parseRunId(param: string | undefined): number | null {
  return param !== undefined && RUN_ID.test(param) ? Number(param) : null;
}
