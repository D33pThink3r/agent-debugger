import { useSyncExternalStore } from "react";

// A value that changes often, kept out of React's state: a component reads only the part it
// shows, through useStoreSelector, and re-renders only when that part changes (§4 browser
// performance). The hovered AEN (hoverStore.ts) and the graph's spotlight (RunGraph.tsx).
export interface Store<T> {
  get: () => T;
  set: (next: T) => void;
  subscribe: (listener: () => void) => () => void;
}

// `same` says when a new value is no change, so setting it again notifies nobody.
export function createStore<T>(
  initial: T,
  same: (a: T, b: T) => boolean = Object.is,
): Store<T> {
  let current = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    set(next) {
      if (same(next, current)) return;
      current = next;
      listeners.forEach((listener) => listener());
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

// The part of the store's value a component shows. `select` should return a primitive,
// such as a boolean, so the component re-renders only when the answer changes.
export function useStoreSelector<T, Selected>(
  store: Store<T>,
  select: (value: T) => Selected,
): Selected {
  return useSyncExternalStore(store.subscribe, () => select(store.get()));
}
