import {
  AppShell,
  Group,
  Text,
  Title,
  Anchor,
  useMantineTheme,
} from "@mantine/core";
import AenList from "./AenList";

export default function App() {
  const theme = useMantineTheme();
  return (
    <AppShell
      header={{ height: theme.other.headerHeight }}
      footer={{ height: theme.other.footerHeight }}
      padding="md"
    >
      <AppShell.Header>
        <Group component="nav" aria-label="Main" h="100%" px="md">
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
        <Group h="100%" px="md">
          <Text>Information about the Agent Run Debugger app</Text>
        </Group>
      </AppShell.Footer>
    </AppShell>
  );
}
