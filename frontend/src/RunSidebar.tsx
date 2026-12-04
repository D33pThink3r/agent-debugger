import { useEffect, useRef, useState } from "react";
import {
  Anchor,
  Text,
  Tooltip,
  UnstyledButton,
  useMantineTheme,
} from "@mantine/core";
import { useLocalStorage, useMediaQuery } from "@mantine/hooks";
import {
  IconLayoutSidebarLeftCollapse,
  IconLayoutSidebarLeftExpand,
} from "@tabler/icons-react";
import { Link, matchPath, NavLink, useLocation } from "react-router";
import { listRuns, type RunSummary } from "./api";
import { ErrorMessage } from "./ErrorMessage";
import { useLoad, useMotion } from "./hooks";
import { parseRunId, ROUTES, runPath } from "./routes";
import { RunResultLabel } from "./RunTableParts";
import { StatusLine } from "./StatusLine";
import {
  LOADING_RUNS,
  plural,
  RUN_LIBRARY,
  RUNS,
  RUNS_NOT_LOADED,
} from "./text";
import { NAV_ICON, SIDEBAR, TOOLTIP_DELAY, WEIGHT } from "./theme";
import classes from "./RunSidebar.module.css";

// Whether this address shows the run sidebar: a run page with a valid id, and later the
// comparison (#20). Not the run library, which lists the runs itself, and not "Page not
// found".
function hasRunSidebar(pathname: string): boolean {
  const match = matchPath(ROUTES.run, pathname);
  return match !== null && parseRunId(match.params.runId) !== null;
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
  const [desktopOpen, setDesktopOpen] = useLocalStorage({
    key: "mosaic-run-sidebar-open",
    defaultValue: true,
    getInitialValueInEffect: false,
  });
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.key]);

  return {
    shown: hasRunSidebar(location.pathname),
    isPhone,
    desktopOpen,
    mobileOpen,
    // Open at this screen size.
    open: isPhone ? mobileOpen : desktopOpen,
    toggle: () =>
      isPhone
        ? setMobileOpen((open) => !open)
        : setDesktopOpen((open) => !open),
  };
}

export type RunSidebarState = ReturnType<typeof useRunSidebar>;

// The sidebar's toggle, at the far left of the navbar, where it stays whether the sidebar
// is open or closed, as in a chat app. It is a button with aria-expanded, so Enter and Space
// open and close the sidebar (§1 keyboard). Its icon isn't universal, so its words are its
// accessible name and show in a tooltip on hover and focus (§2 icons). Not on a phone, where
// a tap would leave the tooltip over the open sidebar's title.
export function RunSidebarToggle({
  sidebar,
  controls,
}: {
  sidebar: RunSidebarState;
  controls: string;
}) {
  const motion = useMotion();
  const label = sidebar.open ? "Hide runs" : "Show runs";
  const Icon = sidebar.open
    ? IconLayoutSidebarLeftCollapse
    : IconLayoutSidebarLeftExpand;
  return (
    <Tooltip
      label={label}
      position="bottom-start"
      transitionProps={motion}
      openDelay={TOOLTIP_DELAY}
      disabled={sidebar.isPhone}
    >
      <UnstyledButton
        className={classes.toggle}
        onClick={sidebar.toggle}
        aria-label={label}
        aria-expanded={sidebar.open}
        aria-controls={controls}
        w={SIDEBAR.toggle}
        h={SIDEBAR.toggle}
      >
        <Icon {...NAV_ICON} aria-hidden />
      </UnstyledButton>
    </Tooltip>
  );
}

// One run in the list: its name, then its result (icon and word, §1) and step count. Runs of
// the same task share a name, so the second line tells them apart. The task's title shows
// on hover. A plain link, not a Mantine one, so it takes Mantine's focus class for the app's
// coral focus ring instead of the browser's blue one (§1 visible focus).
function RunItem({ run }: { run: RunSummary }) {
  return (
    <NavLink
      to={runPath(run.id)}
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
                <RunItem run={run} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
