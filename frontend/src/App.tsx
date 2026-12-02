import {
  AppShell,
  Anchor,
  Group,
  Stack,
  Text,
  Title,
  useMantineTheme,
} from "@mantine/core";
import { Link, NavLink, Route, Routes } from "react-router";
import AenList from "./AenList";
import RunLibrary from "./RunLibrary";
import { ROUTES } from "./routes";
import { APP_NAME } from "./text";
import { WEIGHT } from "./theme";
import classes from "./App.module.css";

function RunPage() {
  return (
    <>
      <Title order={1}>{APP_NAME}</Title>
      <AenList />
    </>
  );
}

function NotFound() {
  return (
    <Stack gap="md" align="flex-start">
      <Title order={1}>Page not found</Title>
      <Text>
        This address doesn't exist. Go to the{" "}
        <Anchor component={Link} to={ROUTES.run} underline="always">
          run page
        </Anchor>
        .
      </Text>
    </Stack>
  );
}

export default function App() {
  const theme = useMantineTheme();
  return (
    <AppShell
      header={{ height: theme.other.headerHeight }}
      footer={{ height: theme.other.footerHeight }}
      padding={{ base: "md", sm: "lg" }}
    >
      <AppShell.Header px={{ base: "md", sm: "lg" }}>
        {/* The app name leads back to the start page, as on most sites. NavLink marks
            the link of the open page with aria-current="page", and navLink underlines
            it; the other link is underlined only on hover. */}
        <Group component="nav" aria-label="Main" h="100%" gap="lg">
          <Anchor
            component={NavLink}
            to={ROUTES.run}
            end
            c="inherit"
            underline="hover"
            fw={WEIGHT.strong}
            py="xs"
            className={classes.navLink}
          >
            {APP_NAME}
          </Anchor>
          <Anchor
            component={NavLink}
            to={ROUTES.runs}
            c="inherit"
            underline="hover"
            py="xs"
            className={classes.navLink}
          >
            Runs
          </Anchor>
        </Group>
      </AppShell.Header>

      <AppShell.Main>
        <Routes>
          <Route index element={<RunPage />} />
          <Route path={ROUTES.runs} element={<RunLibrary />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </AppShell.Main>

      <AppShell.Footer>
        {/* Empty until #13 decides where the timeline bar goes. */}
      </AppShell.Footer>
    </AppShell>
  );
}
