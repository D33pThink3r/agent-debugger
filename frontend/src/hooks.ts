// Hooks that more than one component shares.
import { useCallback, useEffect, useState, type DependencyList } from "react";
import {
  useMantineTheme,
  type MantineBreakpoint,
  type MantineTheme,
} from "@mantine/core";
import {
  useLocalStorage,
  useMediaQuery,
  useReducedMotion,
} from "@mantine/hooks";
import { useLocation, useNavigationType, useSearchParams } from "react-router";
import { matchRunRoute, readStep, STEP_PARAM, writeStep } from "./routes";
import { TOUCH_QUERIES } from "./theme";

// How long the centre AEN rests before the address follows it, in ms. Browsers ignore
// history updates past about 200 in 10 s, which a drag along a long timeline or a held
// arrow key would reach.
export const STEP_WRITE_DELAY = 300;

// Marks the history entries useStepParam writes itself.
const CENTRE_WRITE = { centreWrite: true } as const;

function isCentreWrite(state: unknown): boolean {
  return typeof state === "object" && state !== null && "centreWrite" in state;
}

// The centre AEN, kept in the address as ?step=N (readStep), so the run screen, the graph
// page, a reload and a shared link all open on the same step. The address is replaced, not
// pushed, so Back doesn't walk through every step. Any other navigation moves the centre to
// its step, also one to the step the address still holds while a move waits to be written.
export function useStepParam(total: number) {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigationType = useNavigationType();
  const addressStep = readStep(params.get(STEP_PARAM), total);
  const [centre, setCentre] = useState(addressStep);
  const [seenKey, setSeenKey] = useState(location.key);
  if (location.key !== seenKey) {
    setSeenKey(location.key);
    // Back can restore an entry we wrote earlier. Its saved step is authoritative.
    if (navigationType !== "REPLACE" || !isCentreWrite(location.state)) {
      setCentre(addressStep);
    }
  }

  const writeAddress = useCallback(
    (step: number) => {
      setParams((current) => writeStep(current, step), {
        replace: true,
        state: CENTRE_WRITE,
      });
    },
    [setParams],
  );

  useEffect(() => {
    if (centre === addressStep) return;
    const timer = window.setTimeout(
      () => writeAddress(centre),
      STEP_WRITE_DELAY,
    );
    return () => window.clearTimeout(timer);
  }, [centre, addressStep, writeAddress]);

  // Direct jumps are discrete clicks, so their address can be copied or reloaded at once.
  const jumpToStep = useCallback(
    (step: number) => {
      setCentre(step);
      if (step !== addressStep) writeAddress(step);
    },
    [addressStep, writeAddress],
  );

  return [centre, setCentre, jumpToStep] as const;
}

// The panels that remember whether they are open, each under its own localStorage key, all
// in one place so no two share a key.
const REMEMBERED_PANELS = {
  runSidebar: "mosaic-run-sidebar-open", // on a wider screen
  graphCard: "mosaic-graph-card-open", // the card beside the graph
  graphMap: "mosaic-graph-map-open", // the graph's map (#51)
  flags: "mosaic-flags-open", // the run's flags (#51)
  evaluation: "mosaic-evaluation-open", // the run's evaluation details (#55)
  files: "mosaic-files-open", // the files at the selected step (#16)
} as const;

// A panel's open or closed state, kept between visits. Read before the first paint, so a
// closed panel doesn't flash open. The toggle stays the same function, so what it is passed
// to doesn't re-render for it. defaultOpen is the state before the first choice.
export function useRememberedOpen(
  panel: keyof typeof REMEMBERED_PANELS,
  defaultOpen = true,
) {
  const [open, setOpen] = useLocalStorage({
    key: REMEMBERED_PANELS[panel],
    defaultValue: defaultOpen,
    getInitialValueInEffect: false,
  });
  const toggle = useCallback(() => setOpen((current) => !current), [setOpen]);
  return { open, toggle };
}

// The motion duration (in ms) and easing curve for things that move (theme.ts): the popups
// and the run library's filter. No motion when the user asks for it (§1 motion).
export function useMotion() {
  const theme = useMantineTheme();
  const reduceMotion = useReducedMotion();
  return {
    duration: reduceMotion ? 0 : theme.other.motionDuration,
    timingFunction: theme.other.easing,
  };
}

// The query for a screen below a breakpoint, sm by default. Exported so the tests stub the
// same string that usePhone asks for.
export function phoneQuery(
  theme: MantineTheme,
  breakpoint: MantineBreakpoint = "sm",
): string {
  return `(max-width: ${theme.breakpoints[breakpoint]})`;
}

// Whether the screen is below a breakpoint, sm by default: a phone. Read on the first render,
// so a phone doesn't mount the wide layout and then drop it (§4 CLS).
export function usePhone(breakpoint: MantineBreakpoint = "sm"): boolean {
  const theme = useMantineTheme();
  return useMediaQuery(phoneQuery(theme, breakpoint), undefined, {
    getInitialValueInEffect: false,
  });
}

// What every popup (the import popup and the full content) gives its Modal:
// - isPhone: below Mantine's sm breakpoint, where the popup fills the screen.
// - closeButtonSize: 44 px on a phone, where the close button is the only way out of the
//   full-screen popup (§1 targets).
// - motion: its transition (useMotion).
export function usePopupSettings() {
  const isPhone = usePhone();
  return {
    isPhone,
    closeButtonSize: isPhone ? "xl" : "md",
    motion: useMotion(),
  } as const;
}

// The compact graph page of #47, read on the first render so a phone doesn't mount the
// wide layout and then drop it (§4 CLS).
// - compact: a narrow window, or a phone held sideways, whose short side is under
//   COMPACT_SHORT_SIDE px (theme.ts). A tablet, with a touch screen but a wider short side,
//   keeps the desktop layout.
// - upright: a touch screen held upright, where the graph is too short to read and the page
//   asks the user to turn it.
export function useCompactGraph() {
  const options = { getInitialValueInEffect: false };
  const narrow = usePhone();
  const sideways = useMediaQuery(TOUCH_QUERIES.sideways, undefined, options);
  const portrait = useMediaQuery(TOUCH_QUERIES.portrait, undefined, options);
  const compact = narrow || sideways;
  return { compact, upright: compact && portrait } as const;
}

// Whether the open page is the compact graph page, for the app's navbar, which is smaller
// there and scrolls away with the page (#56).
export function useCompactGraphPage(): boolean {
  const { pathname } = useLocation();
  const { compact } = useCompactGraph();
  return compact && matchRunRoute(pathname) === "graph";
}

// The newest request's status, and the data of the last request that worked. The data stays
// while the next request loads or after it failed, so a page can keep showing it.
export type LoadState<T> =
  | { status: "loading"; data: T | null }
  | { status: "error"; error: unknown; data: T | null }
  | { status: "ready"; data: T };

// Loads data with `load` when the component mounts and whenever `deps` change. A change of
// deps keeps the status as it is (a list that loads again stays "ready" until the new one
// replaces it). reload() shows "loading" at once and loads again, even with the same deps:
// "Try again".
// pending is true until the request for the current deps has answered, so a page can tell
// that the status and data it shows are still about the deps from before. It is worked out
// while rendering, so it is already true in the first render after the deps change.
export function useLoad<T>(load: () => Promise<T>, deps: DependencyList) {
  const [state, setState] = useState<LoadState<T>>({
    status: "loading",
    data: null,
  });
  const [reloadKey, setReloadKey] = useState(0);
  const requested = [...deps, reloadKey];
  // The deps (and reload) of the request whose answer `state` holds; null before the first.
  const [answered, setAnswered] = useState<DependencyList | null>(null);
  const pending = answered === null || !sameDeps(answered, requested);

  useEffect(() => {
    // A response that arrives after a newer request, or after the component is gone, is
    // dropped.
    let ignore = false;
    load().then(
      (data) => {
        if (ignore) return;
        setState({ status: "ready", data });
        setAnswered(requested);
      },
      (error: unknown) => {
        if (ignore) return;
        setState((current) => ({
          status: "error",
          error,
          data: current.data,
        }));
        setAnswered(requested);
      },
    );
    return () => {
      ignore = true;
    };
    // load is a new function on every render; deps say when it would load something else.
  }, requested);

  function reload() {
    setState((current) => ({ status: "loading", data: current.data }));
    setReloadKey((n) => n + 1);
  }

  return { state, pending, reload };
}

// The same values in the same order, compared as React compares deps.
function sameDeps(a: DependencyList, b: DependencyList): boolean {
  return a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
}
