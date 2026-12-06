import { useEffect, useRef, useState } from "react";
import { Anchor, Text, useMantineTheme } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import {
  IconLayoutSidebarLeftCollapse,
  IconLayoutSidebarLeftExpand,
} from "@tabler/icons-react";
import { Link, NavLink, useLocation } from "react-router";
import { listRuns, type RunSummary } from "./api";
import { ErrorMessage } from "./ErrorMessage";
import { useLoad, useRememberedOpen } from "./hooks";
import { PanelToggle } from "./PanelToggle";
import { matchRunRoute, ROUTES, runRoutePath, type RunRoute } from "./routes";
import { RunResultLabel } from "./RunTableParts";
import { StatusLine } from "./StatusLine";
import {
  LOADING_RUNS,
  plural,
  RUN_LIBRARY,
  RUNS,
  RUNS_NOT_LOADED,
} from "./text";
import { SIDEBAR, WEIGHT } from "./theme";
import classes from "./RunSidebar.module.css";

// Whether this address shows the run sidebar: the run screen and the graph page with a
// valid id, and later the comparison (#20). Not the run library, which lists the runs
// itself, and not "Page not found".
function hasRunSidebar(pathname: string): boolean {
  return matchRunRoute(pathname) !== null;
}

// The run sidebar's state, for App's AppShell. A wider screen keeps the choice between
// visits, read before the first paint so a closed sidebar doesn't flash open. On a phone
// the open sidebar covers the page, so it starts closed and closes again on every new page,
// such as a run chosen in it.
export function useRunSidebar() {
  const theme = useMantineTheme();
  const location = useLocation();
  const isPhone = useMediaQuery(
    `(max-width: ${theme.breakpoints[SIDEBAR.breakpoint]})`,
    undefined,
    { getInitialValueInEffect: false },
  );
  const desktop = useRememberedOpen("mosaic-run-sidebar-open");
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.key]);

  return {
    shown: hasRunSidebar(location.pathname),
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
      icon={{
        hide: IconLayoutSidebarLeftCollapse,
        show: IconLayoutSidebarLeftExpand,
      }}
      size={SIDEBAR.toggle}
      tooltipPosition="bottom-start"
      noTooltip={sidebar.isPhone}
    />
  );
}

// One run in the list: its name, then its result (icon and word, §1) and step count. Runs of
// the same task share a name, so the second line tells them apart. The task's title shows
// on hover. A plain link, not a Mantine one, so it takes Mantine's focus class for the app's
// coral focus ring instead of the browser's blue one (§1 visible focus). On the graph page
// it opens the run's graph, so choosing a run there stays on the graph.
function RunItem({ run, route }: { run: RunSummary; route: RunRoute }) {
  return (
    <NavLink
      to={runRoutePath(route, run.id)}
      className={`${classes.item} mantine-focus-auto`}
      title={run.task_title ?? undefined}
    >
      <Text ff="monospace" size="sm" truncate="end">
        {run.instance_id}
      </Text>
      <RunResultLabel solved={run.solved} quiet>
        {` · ${plural(run.step_count, "step")}`}
      </RunResultLabel>
    </NavLink>
  );
}

// The sidebar's contents: the runs, newest first. App puts them in its AppShell.Navbar,
// which stays mounted while you switch runs, so the list doesn't load again.
export function RunSidebar() {
  const { state, reload } = useLoad(listRuns, []);
  const listRef = useRef<HTMLUListElement>(null);
  const route = matchRunRoute(useLocation().pathname) ?? "run";

  // The open run, if it is far down the list, is scrolled into view once the list arrives.
  useEffect(() => {
    listRef.current
      ?.querySelector('[aria-current="page"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [state.status]);

  return (
    <>
      <Text
        fw={WEIGHT.medium}
        size="sm"
        c="dimmed"
        py="xs"
        className={classes.inset}
      >
        {RUNS}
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
            {state.data.map((run) => (
              <li key={run.id}>
                <RunItem run={run} route={route} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
