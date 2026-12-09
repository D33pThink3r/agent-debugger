import { useEffect, useRef, useState } from "react";
import { Anchor, Text } from "@mantine/core";
import { Link, useLocation } from "react-router";
import type { RunSummary } from "./api";
import {
  arrangeForPicking,
  COMPARED_COUNT,
  describeSelection,
  RUN_SIDES,
  type PickableRun,
  type RunSide,
} from "./comparison";
import { ErrorMessage } from "./ErrorMessage";
import { useCompactGraphPage, usePhone, useRememberedOpen } from "./hooks";
import { PANEL_ICONS, PanelToggle } from "./PanelToggle";
import { hasMissingRun, useRunList } from "./runList";
import {
  compareViewPath,
  getPageRuns,
  matchCompareView,
  matchRunRoute,
  ROUTES,
  runRoutePath,
} from "./routes";
import { CompareRunsButton, RunLines, RunMark } from "./RunTableParts";
import { StatusLine } from "./StatusLine";
import { LOADING_RUNS, RUN_LIBRARY, RUNS, RUNS_NOT_LOADED } from "./text";
import { outOfReach, SIDEBAR, WEIGHT } from "./theme";
import classes from "./RunSidebar.module.css";

// The run sidebar's state, for App's AppShell. A wider screen keeps the choice between
// visits, read before the first paint so a closed sidebar doesn't flash open. On a phone
// the open sidebar covers the page, so it starts closed and closes again on every new page,
// such as a run chosen in it. The compact graph page (#56) treats a phone held sideways,
// wider than the breakpoint, as a phone too: the graph keeps the whole width, and the
// sidebar can't be left open beside it after its toggle has scrolled away with the navbar.
export function useRunSidebar() {
  const location = useLocation();
  const compactGraphPage = useCompactGraphPage();
  const isPhone = usePhone(SIDEBAR.breakpoint) || compactGraphPage;
  const desktop = useRememberedOpen("runSidebar");
  const [mobileOpen, setMobileOpen] = useState(false);
  const runList = useRunList();
  const page = getPageRuns(location.pathname);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.key]);

  return {
    // A page that shows runs has the sidebar: a run page and the comparison (#20), also
    // while its runs are being chosen. Not the run library, which lists the runs itself,
    // and not "Page not found", for a broken id or a run that doesn't exist.
    shown: page !== null && !hasMissingRun(runList, page.runs),
    isPhone,
    desktopOpen: desktop.open,
    mobileOpen,
    // Open at this screen size.
    open: isPhone ? mobileOpen : desktop.open,
    toggle: () => (isPhone ? setMobileOpen((open) => !open) : desktop.toggle()),
  };
}

export type RunSidebarState = ReturnType<typeof useRunSidebar>;

// The sidebar's toggle, at the far left of the navbar, where it stays whether the sidebar
// is open or closed, as in a chat app. No tooltip on a phone, where a tap would leave it
// over the open sidebar's title.
export function RunSidebarToggle({
  sidebar,
  controls,
}: {
  sidebar: RunSidebarState;
  controls: string;
}) {
  return (
    <PanelToggle
      open={sidebar.open}
      onToggle={sidebar.toggle}
      controls={controls}
      label={{ hide: "Hide runs", show: "Show runs" }}
      icon={PANEL_ICONS.left}
      size={SIDEBAR.toggle}
      tooltipPosition="bottom-start"
      noTooltip={sidebar.isPhone}
    />
  );
}

// How the list marks a run the page shows (aria-current): "page" on its run page, "true" for
// each run of a comparison.
type RunCurrent = "page" | "true";

// One run in the list (RunLines). The task's title shows on hover. A plain link, not a
// Mantine one, so it takes Mantine's focus class for the app's coral focus ring instead of
// the browser's blue one (§1 visible focus). An open run is marked (`current`), and a
// compared run also has its name, "Run A" or "Run B" (`sides`; both for a run compared
// with itself).
function RunItem({
  run,
  to,
  current,
  sides,
}: {
  run: RunSummary;
  to: string;
  current?: RunCurrent;
  sides: RunSide[];
}) {
  return (
    <Link
      to={to}
      aria-current={current}
      className={`${classes.item} mantine-focus-auto`}
      title={run.task_title ?? undefined}
    >
      <RunLines run={run}>
        {sides.map((side) => (
          <RunMark key={side} side={side} />
        ))}
      </RunLines>
    </Link>
  );
}

// The sidebar's contents: "Compare runs", then the runs, newest first. App puts them in its
// AppShell.Navbar, which stays mounted while you switch runs, so the list doesn't load again.
export function RunSidebar() {
  const { state, runs, reload } = useRunList();
  const listRef = useRef<HTMLUListElement>(null);
  const location = useLocation();
  // On the graph page a run's link opens its graph, so choosing a run there stays on the
  // graph (#46).
  const route = matchRunRoute(location.pathname) ?? "run";
  // On a comparison's phases view a pick opens the new pair's phases, so it stays there too.
  const compareView = matchCompareView(location.pathname);
  // The runs the page shows: one on a run page; on a comparison, the runs chosen so far,
  // A and B.
  const page = getPageRuns(location.pathname);
  const openRuns = page?.runs ?? [];
  const comparing = page?.comparison ?? false;
  // "Compare runs" starts a comparison with the open run (Run A on a comparison): the next
  // run chosen in the list is the second, like "New chat" in a chat app's sidebar (#20).
  // On a comparison whose runs are still being chosen, it starts pressed, so the list
  // chooses them as the page's dropdowns do: Run A first, then Run B.
  const choosing = comparing && openRuns.length < COMPARED_COUNT;
  const [picking, setPicking] = useState(choosing);

  useEffect(() => {
    setPicking(choosing);
  }, [location.key, choosing]);

  // The open run, if it is far down the list, is scrolled into view once the list arrives.
  useEffect(() => {
    listRef.current
      ?.querySelector("[aria-current]")
      ?.scrollIntoView({ block: "nearest" });
  }, [state.status]);

  // While picking, the open run (Run A on a comparison) comes first, then the other runs
  // of its task, which open a comparison with it; the rest are faded and out of reach, so
  // a pick never fails (arrangeForPicking, §2 error prevention). The list starts at its
  // top, so the open run's task is in view.
  const runA: number | undefined = openRuns[0];
  const items = arrangeForPicking(runs, picking ? (runA ?? null) : null);
  const canPick = ({ run, pickable }: PickableRun<RunSummary>) =>
    picking && pickable && !openRuns.includes(run.id);

  useEffect(() => {
    if (picking) listRef.current?.parentElement?.scrollTo({ top: 0 });
  }, [picking]);

  // How the list marks a run the page shows, and on a comparison its sides.
  function getCurrent(run: RunSummary): RunCurrent | undefined {
    if (!openRuns.includes(run.id)) return undefined;
    return comparing ? "true" : "page";
  }
  function getSides(run: RunSummary): RunSide[] {
    return comparing
      ? RUN_SIDES.filter((side) => openRuns[side] === run.id)
      : [];
  }
  // Where a run's link goes: while picking, the comparison with it as the next run chosen;
  // otherwise its run page (its graph, on the graph page).
  function getLink(item: PickableRun<RunSummary>): string {
    const { id } = item.run;
    if (!canPick(item)) return runRoutePath(route, id);
    return runA === undefined
      ? compareViewPath(compareView, id)
      : compareViewPath(compareView, runA, id);
  }

  return (
    <>
      {/* The list's title below says what to do while it is pressed. */}
      <CompareRunsButton
        pressed={picking}
        onToggle={() => setPicking(!picking)}
        fullWidth
        justify="flex-start"
      />

      {/* While picking, the list's title says what to do, in its place, so the list
          doesn't move; screen readers hear the change (§1 live updates). */}
      <Text
        fw={WEIGHT.medium}
        size="sm"
        c="dimmed"
        py="xs"
        truncate="end"
        aria-live="polite"
        className={classes.inset}
      >
        {picking ? describeSelection(items, runA ?? null) : RUNS}
      </Text>

      <div className={classes.body}>
        {state.status === "loading" && (
          <div className={classes.inset}>
            <StatusLine size="sm">{LOADING_RUNS}</StatusLine>
          </div>
        )}

        {state.status === "error" && (
          <div className={classes.inset}>
            <ErrorMessage size="sm" onRetry={reload}>
              {RUNS_NOT_LOADED}
            </ErrorMessage>
          </div>
        )}

        {state.status === "ready" && state.data.length === 0 && (
          <div className={classes.inset}>
            <StatusLine size="sm">No runs yet</StatusLine>
            <Anchor component={Link} to={ROUTES.runs} size="sm">
              Import runs in the {RUN_LIBRARY}
            </Anchor>
          </div>
        )}

        {state.status === "ready" && state.data.length > 0 && (
          <ul ref={listRef} className={classes.list}>
            {items.map((item) => (
              <li key={item.run.id} {...outOfReach(picking && !item.pickable)}>
                <RunItem
                  run={item.run}
                  to={getLink(item)}
                  current={getCurrent(item.run)}
                  sides={getSides(item.run)}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
