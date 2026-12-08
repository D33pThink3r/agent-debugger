import { vi } from "vitest";

// jsdom has no matchMedia, and Mantine (its colour scheme) and the app's hooks (useMediaQuery)
// read it. A query matches when `matches` says so. It is stubbed with vi.stubGlobal, so
// vi.unstubAllGlobals puts the original back.
export function stubMatchMedia(matches: (query: string) => boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: matches(query),
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}
