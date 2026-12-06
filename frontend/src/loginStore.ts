import { useSyncExternalStore } from "react";
import {
  getLoggedIn,
  logIn as sendLogIn,
  logOut as sendLogOut,
  whenNotLoggedIn,
} from "./api";

// The session cookie is HttpOnly, so the frontend asks GET /auth/me.
export type LoginState = "checking" | "logged-in" | "logged-out";

let state: LoginState = "checking";
const listeners = new Set<() => void>();
// checkLogin drops its answer if the state was set while it waited, such as by a login.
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

// A backend that can't be reached counts as logged out: the pages that need it show their
// own error.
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

// Throws like api.logIn: a wrong key is isNotLoggedIn.
export async function logIn(key: string): Promise<void> {
  await sendLogIn(key);
  setState("logged-in");
}

export async function logOut(): Promise<void> {
  await sendLogOut();
  setState("logged-out");
}

// A 401: the session timed out, or logged out in another tab.
whenNotLoggedIn(() => setState("logged-out"));
