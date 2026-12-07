import { createStore, useStoreSelector, type Store } from "./store";

// The AEN under the pointer, on the timeline or the graph (#13, #15). Kept out of the run
// page's state, so a move of the pointer re-renders only what shows it: the timeline's
// name and marker and the graph's hover ring, and not the whole page with its cards and
// flags (§4 browser performance: the timeline lagged on a laptop).
export type HoverStore = Store<number | null>;

export function createHoverStore(): HoverStore {
  return createStore<number | null>(null);
}

// The hovered AEN, for a component that shows it; it re-renders when it changes.
export function useHovered(store: HoverStore): number | null {
  return useStoreSelector(store, (hovered) => hovered);
}
