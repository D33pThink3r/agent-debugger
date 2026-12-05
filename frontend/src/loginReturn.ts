// Coming back after logging in: a link to the login page carries the page it was opened on
// (useReturnState), and the login page goes back there afterwards (useReturnPath).
import { useLocation } from "react-router";
import { ROUTES } from "./routes";

// The state for a link to the login page: this page's address. None on the login page
// itself, so it never leads back to itself.
export function useReturnState(): { from: string } | undefined {
  const { pathname, search } = useLocation();
  return pathname === ROUTES.login ? undefined : { from: pathname + search };
}

// Where the link to the login page came from (its state.from). The run library otherwise,
// where runs are imported.
export function useReturnPath(): string {
  const state: unknown = useLocation().state;
  return typeof state === "object" &&
    state !== null &&
    "from" in state &&
    typeof state.from === "string"
    ? state.from
    : ROUTES.runs;
}
