import { AppShell, Anchor, Group, Title, useMantineTheme } from "@mantine/core";
import AenList from "./AenList";

export default function App() {
  const theme = useMantineTheme();
  return (
    <AppShell
      header={{ height: theme.other.headerHeight }}
      footer={{ height: theme.other.footerHeight }}
      padding={{ base: "md", sm: "lg" }}
    >
      <AppShell.Header px={{ base: "md", sm: "lg" }}>
        <Group component="nav" aria-label="Main" h="100%">
          <Anchor href="/runs" c="inherit" underline="always" py="xs">
            Runs
          </Anchor>
        </Group>
      </AppShell.Header>

      <AppShell.Main>
        <Title order={1}>Agent Run Debugger</Title>
        <AenList />
      </AppShell.Main>

      <AppShell.Footer>
        {/* Empty until #13 decides where the timeline bar goes. */}
      </AppShell.Footer>
    </AppShell>
  );
}
