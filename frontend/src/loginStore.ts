import { useSyncExternalStore } from "react";
import {
  getLoggedIn,
  logIn as sendLogIn,
  logOut as sendLogOut,
  whenNotLoggedIn,
} from "./api";

// Whether this browser is logged in: "checking" until the backend has answered once. The
// frontend can't read the login session cookie itself (it is HttpOnly), so it asks GET /auth/me.
export type LoginState = "checking" | "logged-in" | "logged-out";

// One state for the whole app, so the navbar, the login page and the import popup always
// agree. The same pattern as datasetRunsStore.ts.
let state: LoginState = "checking";
const listeners = new Set<() => void>();
// How often the state has been set. checkLogin drops its answer if the state was set while
// it waited, such as by a login: that answer is newer.
let changes = 0;

function setState(next: LoginState) {
  state = next;
  changes++;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useLoginState(): LoginState {
  return useSyncExternalStore(subscribe, () => state);
}

// Ask the backend whether this browser is logged in. A backend that can't be reached counts
// as logged out: the pages that need it show their own error.
export async function checkLogin(): Promise<void> {
  const changesBefore = changes;
  let answer: LoginState;
  try {
    answer = (await getLoggedIn()) ? "logged-in" : "logged-out";
  } catch {
    answer = "logged-out";
  }
  if (changes === changesBefore) setState(answer);
}

// Log in with the demo login key. Throws like api.logIn: a wrong key is isNotLoggedIn.
export async function logIn(key: string): Promise<void> {
  await sendLogIn(key);
  setState("logged-in");
}

export async function logOut(): Promise<void> {
  await sendLogOut();
  setState("logged-out");
}

// A change was answered 401: the login session ended (timed out, or logged out in another
// tab), so the navbar and the import popup offer "Log in" again.
whenNotLoggedIn(() => setState("logged-out"));
