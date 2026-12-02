import { useState } from "react";
import {
  AppShell,
  Anchor,
  Button,
  Group,
  Stack,
  Text,
  Title,
  useMantineTheme,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { Link, NavLink, Route, Routes } from "react-router";
import AenList from "./AenList";
import { ImportPopup } from "./ImportPopup";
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
  const [importOpened, importPopup] = useDisclosure(false);
  // Goes up after each import, so the run library shows the new runs without a reload.
  const [importCount, setImportCount] = useState(0);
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
        <Group h="100%" justify="space-between" wrap="nowrap" gap="md">
          <Group component="nav" aria-label="Main" gap="lg" wrap="nowrap">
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
          {/* The app's main action, on the right, apart from the links (§2 visual
              hierarchy). On a phone the shorter "Import" leaves room for the links. */}
          <Button onClick={importPopup.open} style={{ flexShrink: 0 }}>
            Import
            <Text span inherit visibleFrom="xs">
              &nbsp;runs
            </Text>
          </Button>
        </Group>
      </AppShell.Header>

      <ImportPopup
        opened={importOpened}
        onClose={importPopup.close}
        onImported={() => setImportCount((n) => n + 1)}
      />

      <AppShell.Main>
        <Routes>
          <Route index element={<RunPage />} />
          <Route
            path={ROUTES.runs}
            element={<RunLibrary importCount={importCount} />}
          />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </AppShell.Main>

      <AppShell.Footer>
        {/* Empty until #13 decides where the timeline bar goes. */}
      </AppShell.Footer>
    </AppShell>
  );
}
