import { useId } from "react";
import { AppShell, Anchor, Group, useMantineTheme } from "@mantine/core";
import { NavLink, Route, Routes } from "react-router";
import Home from "./Home";
import { LoginControl } from "./LoginControl";
import { LoginPage } from "./LoginPage";
import { useMotion } from "./hooks";
import { NAV_LINK_PROPS } from "./navLink";
import { NotFound } from "./NotFound";
import RunLibrary from "./RunLibrary";
import RunPage from "./RunPage";
import { RunSidebar, RunSidebarToggle, useRunSidebar } from "./RunSidebar";
import { ROUTES } from "./routes";
import { APP_NAME, RUNS } from "./text";
import { SIDEBAR, WEIGHT } from "./theme";
import classes from "./App.module.css";

export default function App() {
  const theme = useMantineTheme();
  const motion = useMotion();
  const sidebar = useRunSidebar();
  const sidebarId = useId();
  return (
    // The run sidebar (#14) comes in from the left edge under the navbar and moves the page
    // over; closed, it takes no room. On a phone it covers the page (Mantine's navbar).
    <AppShell
      header={{ height: theme.other.headerHeight }}
      navbar={
        sidebar.shown
          ? {
              width: SIDEBAR.width,
              breakpoint: SIDEBAR.breakpoint,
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
      <AppShell.Header px={{ base: "md", sm: "lg" }}>
        <Group h="100%" gap="md" wrap="nowrap">
          {sidebar.shown && (
            <RunSidebarToggle sidebar={sidebar} controls={sidebarId} />
          )}
          {/* The app name leads back to the start page, as on most sites. NavLink marks
              the link of the open page with aria-current="page", and navLink underlines
              it; the other link is underlined only on hover. Both use `end`, so only
              their own page marks them: a run page (/runs/<id>) is not the run library. */}
          <Group component="nav" aria-label="Main" gap="lg" wrap="nowrap">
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
          </Group>
          {/* At the navbar's right end, where sites usually put logging in and out. */}
          {/* A Group, like the links' nav, so the link's padding counts and it is as
              tall as they are (§1 targets). */}
          <Group ml="auto">
            <LoginControl />
          </Group>
        </Group>
      </AppShell.Header>

      {/* Closed, the sidebar is only moved off screen, so it is made inert: its runs leave
          the Tab order and screen readers don't read them (§1 keyboard). Its edge padding
          lines its text up with the toggle above it (24 px from the left). */}
      {sidebar.shown && (
        <AppShell.Navbar
          id={sidebarId}
          aria-label={RUNS}
          px="sm"
          py="xs"
          inert={!sidebar.open}
        >
          <RunSidebar />
        </AppShell.Navbar>
      )}

      {/* A column, so the run page can fill the screen's height (#13). */}
      <AppShell.Main className={classes.main}>
        <Routes>
          <Route index element={<Home />} />
          <Route path={ROUTES.runs} element={<RunLibrary />} />
          {/* A page with the run sidebar is listed in RunSidebar.tsx. */}
          <Route path={ROUTES.run} element={<RunPage />} />
          <Route path={ROUTES.login} element={<LoginPage />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </AppShell.Main>
    </AppShell>
  );
}
