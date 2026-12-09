import { useId } from "react";
import { AppShell, Anchor, Group, useMantineTheme } from "@mantine/core";
import { NavLink, Route, Routes } from "react-router";
import ComparePage from "./ComparePage";
import Home from "./Home";
import { LoginControl } from "./LoginControl";
import { LoginPage } from "./LoginPage";
import { useCompactGraphPage, useMotion } from "./hooks";
import { NAV_LINK_PROPS } from "./navLink";
import { NotFound } from "./NotFound";
import RunLibrary from "./RunLibrary";
import RunPage from "./RunPage";
import { RunSidebar, RunSidebarToggle, useRunSidebar } from "./RunSidebar";
import { comparePath, ROUTES } from "./routes";
import { APP_NAME, COMPARISON, RUNS } from "./text";
import { SIDEBAR, WEIGHT } from "./theme";
import classes from "./App.module.css";

export default function App() {
  const theme = useMantineTheme();
  const motion = useMotion();
  const sidebar = useRunSidebar();
  const sidebarId = useId();
  // On the compact graph page the navbar is smaller and scrolls away (#56).
  const compactGraphPage = useCompactGraphPage();
  return (
    <AppShell
      header={{
        height: compactGraphPage
          ? theme.other.compactHeaderHeight
          : theme.other.headerHeight,
      }}
      navbar={
        sidebar.shown
          ? {
              width: SIDEBAR.width,
              // On the compact graph page the sidebar covers the page, as on a phone,
              // also on a phone held sideways (#56).
              breakpoint: compactGraphPage
                ? SIDEBAR.overlayBreakpoint
                : SIDEBAR.breakpoint,
              collapsed: {
                mobile: !sidebar.mobileOpen,
                desktop: !sidebar.desktopOpen,
              },
            }
          : undefined
      }
      transitionDuration={motion.duration}
      transitionTimingFunction={motion.timingFunction}
      padding={{ base: "md", sm: "lg" }}
    >
      <AppShell.Header
        px={{ base: "md", sm: "lg" }}
        className={compactGraphPage ? classes.compactHeader : undefined}
      >
        <Group h="100%" gap="md" wrap="nowrap">
          {sidebar.shown && (
            <RunSidebarToggle sidebar={sidebar} controls={sidebarId} />
          )}
          {/* `end`, so a run page (/runs/<id>) doesn't mark the run library's link. */}
          {/* The compact graph page's navbar scrolls with the page, so it must fit a 320 px
              screen with the sidebar's toggle (§1 reflow): its links sit closer (#56). */}
          <Group
            component="nav"
            aria-label="Main"
            gap={compactGraphPage ? "md" : "lg"}
            wrap="nowrap"
          >
            <Anchor
              component={NavLink}
              to={ROUTES.home}
              end
              fw={WEIGHT.strong}
              {...NAV_LINK_PROPS}
            >
              {APP_NAME}
            </Anchor>
            <Anchor
              component={NavLink}
              to={ROUTES.runs}
              end
              {...NAV_LINK_PROPS}
            >
              {RUNS}
            </Anchor>
            {/* Not `end`: it is marked on every comparison too. */}
            <Anchor component={NavLink} to={comparePath()} {...NAV_LINK_PROPS}>
              {COMPARISON}
            </Anchor>
          </Group>
          {/* A Group, like the nav, so the link's padding counts toward its height. */}
          <Group ml="auto">
            <LoginControl />
          </Group>
        </Group>
      </AppShell.Header>

      {/* Closed, the sidebar is only moved off screen, so inert keeps its runs out of the
          Tab order. */}
      {sidebar.shown && (
        <AppShell.Navbar
          id={sidebarId}
          aria-label={RUNS}
          px="sm"
          py="xs"
          inert={!sidebar.open}
          className={compactGraphPage ? classes.compactSidebar : undefined}
        >
          <RunSidebar />
        </AppShell.Navbar>
      )}

      {/* A column, so the run page can fill the screen's height. */}
      <AppShell.Main className={classes.main}>
        <Routes>
          <Route index element={<Home />} />
          <Route path={ROUTES.runs} element={<RunLibrary />} />
          {/* A page with the run sidebar is listed in RunSidebar.tsx. */}
          <Route path={ROUTES.run} element={<RunPage route="run" />} />
          <Route path={ROUTES.graph} element={<RunPage route="graph" />} />
          <Route path={ROUTES.compare} element={<ComparePage view="steps" />} />
          <Route
            path={ROUTES.comparePhases}
            element={<ComparePage view="phases" />}
          />
          <Route path={ROUTES.login} element={<LoginPage />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </AppShell.Main>
    </AppShell>
  );
}
