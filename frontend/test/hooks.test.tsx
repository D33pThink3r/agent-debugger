// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { DEFAULT_THEME, MantineProvider } from "@mantine/core";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation, useNavigate } from "react-router";
import {
  phoneQuery,
  STEP_WRITE_DELAY,
  useCompactGraph,
  useStepParam,
} from "../src/hooks";
import { resolver, theme, TOUCH_QUERIES } from "../src/theme";
import { stubMatchMedia } from "./matchMedia";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// The hook, with the address and a way to follow a link, on a run of 5 AENs.
function renderAt(address: string) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[address]}>{children}</MemoryRouter>
  );
  return renderHook(
    () => ({
      step: useStepParam(5),
      location: useLocation(),
      navigate: useNavigate(),
    }),
    { wrapper },
  );
}

describe("useStepParam", () => {
  it("opens on the step in the address", () => {
    const { result } = renderAt("/runs/1?step=3");
    expect(result.current.step[0]).toBe(3);
  });

  it("opens on the task when the step is missing or not one of the run's", () => {
    expect(renderAt("/runs/1").result.current.step[0]).toBe(0);
    expect(renderAt("/runs/1?step=9").result.current.step[0]).toBe(0);
    expect(renderAt("/runs/1?step=x").result.current.step[0]).toBe(0);
  });

  it("writes the centre into the address once it rests", () => {
    const { result } = renderAt("/runs/1/graph?step=1");
    act(() => result.current.step[1](2));
    act(() => result.current.step[1](4));
    expect(result.current.step[0]).toBe(4);
    expect(result.current.location.search).toBe("?step=1");
    act(() => vi.advanceTimersByTime(STEP_WRITE_DELAY));
    expect(result.current.location.search).toBe("?step=4");
    expect(result.current.location.pathname).toBe("/runs/1/graph");
  });

  it("writes the task as step 0", () => {
    const { result } = renderAt("/runs/1?step=2");
    act(() => result.current.step[1](0));
    act(() => vi.advanceTimersByTime(STEP_WRITE_DELAY));
    expect(result.current.location.search).toBe("?step=0");
  });

  it("follows a link to the address's own step before a move is written", () => {
    const { result } = renderAt("/runs/1?step=3");
    act(() => result.current.step[1](4));
    act(() => {
      void result.current.navigate("/runs/1?step=3");
    });
    expect(result.current.step[0]).toBe(3);
    act(() => vi.advanceTimersByTime(STEP_WRITE_DELAY));
    expect(result.current.location.search).toBe("?step=3");
  });

  it("follows a link to another step while the page is open", () => {
    const { result } = renderAt("/runs/1?step=1");
    act(() => {
      void result.current.navigate("/runs/1?step=3");
    });
    expect(result.current.step[0]).toBe(3);
  });
});

// Stubs matchMedia so that only the queries in `matching` match.
function setMedia(matching: string[]) {
  stubMatchMedia((query) => matching.includes(query));
}

// The breakpoint the app's theme leaves at Mantine's default (createTheme doesn't set it).
const NARROW = phoneQuery(DEFAULT_THEME);

function renderCompactGraph() {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MantineProvider theme={theme} cssVariablesResolver={resolver}>
      {children}
    </MantineProvider>
  );
  return renderHook(() => useCompactGraph(), { wrapper }).result;
}

describe("useCompactGraph", () => {
  it("is not compact on a wide window with a mouse", () => {
    setMedia([]);
    expect(renderCompactGraph().current).toEqual({
      compact: false,
      upright: false,
    });
  });

  it("is compact, not upright, on a narrow window with a mouse", () => {
    setMedia([NARROW]);
    expect(renderCompactGraph().current).toEqual({
      compact: true,
      upright: false,
    });
  });

  it("is compact, not upright, on a phone held sideways", () => {
    setMedia([TOUCH_QUERIES.sideways]);
    expect(renderCompactGraph().current).toEqual({
      compact: true,
      upright: false,
    });
  });

  it("is compact and upright on a phone held upright", () => {
    setMedia([NARROW, TOUCH_QUERIES.portrait]);
    expect(renderCompactGraph().current).toEqual({
      compact: true,
      upright: true,
    });
  });
});
