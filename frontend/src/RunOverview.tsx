import { useMemo, type ReactNode } from "react";
import {
  Group,
  Paper,
  Progress,
  SimpleGrid,
  Stack,
  Text,
  useMantineTheme,
} from "@mantine/core";
import type { Aen } from "./aens";
import { Figure } from "./Figure";
import { ResultLabel } from "./ResultLabel";
import { getRunStats } from "./runStats";
import { KIND_ORDER, KINDS } from "./stepKinds";
import { getResultInk, RESULT_STYLES, RESULTS } from "./stepResults";
import { plural } from "./text";
import { ICON, MUTED_COLOR } from "./theme";
import classes from "./RunOverview.module.css";

interface RunOverviewProps {
  aens: Aen[];
}

function percent(count: number, total: number): number {
  return total === 0 ? 0 : (count / total) * 100;
}

interface PanelProps {
  title: string;
  aside?: string; // quiet context next to the title, such as a total
  children: ReactNode;
}

// One of the overview's two panels, and of the comparison's summary (#20): a quiet surface
// with a muted title (§2 Gestalt: an enclosed region reads as one group).
export function Panel({ title, aside, children }: PanelProps) {
  const theme = useMantineTheme();
  return (
    <Paper withBorder radius="lg" p="md" bg={theme.other.surface}>
      <Stack gap="sm">
        <Group justify="space-between" gap="xs">
          <Text size="sm" c="dimmed">
            {title}
          </Text>
          {aside && <Figure dimmed>{aside}</Figure>}
        </Group>
        {children}
      </Stack>
    </Paper>
  );
}

// Under the timeline (#13): the run counted by result and by kind. Overview first, details
// in the cards (§2). Where the centre step sits in the run is on its card ("Step 62 of
// 155"), so the overview doesn't repeat the card.
export function RunOverview({ aens }: RunOverviewProps) {
  const stats = useMemo(() => getRunStats(aens), [aens]);
  const mostOfAKind = Math.max(...KIND_ORDER.map((kind) => stats.kinds[kind]));

  return (
    <SimpleGrid
      cols={{ base: 1, sm: 2 }}
      spacing="sm"
      className={classes.panels}
    >
      <Panel title="Results" aside={plural(stats.steps, "step")}>
        {/* Hidden from screen readers: the counts below say the same in words. */}
        <Progress.Root size="lg" radius="xl" aria-hidden>
          {RESULTS.map(
            (result) =>
              stats.results[result] > 0 && (
                <Progress.Section
                  key={result}
                  value={percent(stats.results[result], stats.steps)}
                  color={getResultInk(result)}
                />
              ),
          )}
        </Progress.Root>
        {/* The words and icons say which part is which, not only the colours (§1). */}
        <Group gap="md" className={classes.results}>
          {RESULTS.filter((result) => stats.results[result] > 0).map(
            (result) => (
              <Group key={result} gap="xs" wrap="nowrap">
                <ResultLabel result={RESULT_STYLES[result]} />
                <Figure>{stats.results[result]}</Figure>
                <Figure dimmed>
                  {Math.round(percent(stats.results[result], stats.steps))}%
                </Figure>
              </Group>
            ),
          )}
        </Group>
      </Panel>

      {/* Kinds stay neutral: colour shows the result, never the kind. Every kind is listed,
          even at 0, so runs compare at a glance; a kind the run doesn't have is dimmed. */}
      <Panel title="Kinds" aside={`Task + ${plural(stats.steps, "step")}`}>
        <SimpleGrid cols={2} spacing="md" verticalSpacing="xs">
          {KIND_ORDER.map((kind) => {
            const { icon: Icon, label } = KINDS[kind];
            return (
              <Stack key={kind} gap="xs">
                <Group
                  gap="xs"
                  wrap="nowrap"
                  c={stats.kinds[kind] === 0 ? "dimmed" : undefined}
                >
                  <Icon {...ICON} color={MUTED_COLOR} aria-hidden />
                  <Text size="sm" truncate="end">
                    {label}
                  </Text>
                  <Figure ml="auto">{stats.kinds[kind]}</Figure>
                </Group>
                <Progress
                  size="xs"
                  radius="xl"
                  color={MUTED_COLOR}
                  value={percent(stats.kinds[kind], mostOfAKind)}
                  aria-hidden
                />
              </Stack>
            );
          })}
        </SimpleGrid>
      </Panel>
    </SimpleGrid>
  );
}
