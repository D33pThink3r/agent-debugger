import { useLocation } from "react-router";
import { ROUTES } from "./routes";

// The state for a link to the login page, so logging in returns to this page. None on the
// login page itself.
export function useReturnState(): { from: string } | undefined {
  const { pathname, search } = useLocation();
  return pathname === ROUTES.login ? undefined : { from: pathname + search };
}

// The page the login link came from, or the run library.
export function useReturnPath(): string {
  const state: unknown = useLocation().state;
  return typeof state === "object" &&
    state !== null &&
    "from" in state &&
    typeof state.from === "string"
    ? state.from
    : ROUTES.runs;
}
