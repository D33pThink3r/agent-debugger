import type { ReactNode } from "react";
import {
  Badge,
  Group,
  Paper,
  Progress,
  SimpleGrid,
  Stack,
  Text,
  ThemeIcon,
  useMantineTheme,
} from "@mantine/core";
import { getAenTitle, isTask, type Aen } from "./aens";
import { ResultLabel } from "./ResultLabel";
import { getRunStats } from "./runStats";
import { KIND_ORDER, KINDS } from "./stepKinds";
import { getResult, getResultInk, RESULT_STYLES, RESULTS } from "./stepResults";
import { plural } from "./text";
import {
  CARD_ICON,
  HAIRLINE,
  ICON,
  MUTED_COLOR,
  TABULAR,
  TEXT_COLOR,
  WEIGHT,
} from "./theme";

interface RunOverviewProps {
  aens: Aen[];
  centre: number; // the centre AEN's index
  hovered: number | null; // the AEN under the pointer on the timeline
}

function percent(count: number, total: number): number {
  return total === 0 ? 0 : (count / total) * 100;
}

interface PanelProps {
  title: string;
  aside?: string; // quiet context next to the title, such as a total
  children: ReactNode;
}

interface FigureProps {
  children: ReactNode;
  dimmed?: boolean; // for context, such as a share or a total
  ml?: "auto";
}

// A number in the overview, in mono with digits of equal width, so figures line up.
function Figure({ children, dimmed = false, ml }: FigureProps) {
  return (
    <Text
      size="sm"
      c={dimmed ? "dimmed" : undefined}
      ff="monospace"
      ml={ml}
      style={TABULAR}
    >
      {children}
    </Text>
  );
}

// One of the overview's three panels, and of the comparison's summary (#20): a quiet surface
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

// Under the timeline (#13): the step you are on, or the one under the pointer, and the
// run counted by result and by kind. Overview first, details in the cards (§2).
export function RunOverview({ aens, centre, hovered }: RunOverviewProps) {
  const stats = getRunStats(aens);
  const preview = hovered !== null && hovered !== centre;
  const shownIndex = preview ? hovered : centre;
  const shown = aens[shownIndex];
  const shownResult = getResult(shown);
  const shownStyle = shownResult && RESULT_STYLES[shownResult];
  const { icon: KindIcon, label: kindLabel } = KINDS[shown.kind];
  const mostOfAKind = Math.max(...KIND_ORDER.map((kind) => stats.kinds[kind]));

  return (
    <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="sm">
      {/* The step under the pointer reads as a preview of a click. */}
      <Panel
        title={preview ? "Under the pointer" : "Current step"}
        aside={`${Math.round(percent(shownIndex, aens.length - 1))}% through`}
      >
        <Group gap="sm" wrap="nowrap">
          <ThemeIcon variant="default" size="xl" radius="md" bd={HAIRLINE}>
            <KindIcon {...CARD_ICON} aria-hidden />
          </ThemeIcon>
          <Stack gap={0} miw={0}>
            <Group gap="xs" align="baseline" wrap="nowrap">
              <Text size="xl" fw={WEIGHT.strong}>
                {getAenTitle(shown)}
              </Text>
              {!isTask(shown) && <Figure dimmed>of {stats.steps}</Figure>}
            </Group>
            <Text size="sm" c="dimmed">
              {kindLabel}
            </Text>
          </Stack>
          {/* A light tint of the result's colour; unknown gets the warm neutral. */}
          {shownStyle && (
            <Badge
              ml="auto"
              size="lg"
              radius="sm"
              variant="transparent"
              bg={shownStyle.tint}
              tt="none"
            >
              <ResultLabel
                result={shownStyle}
                c={TEXT_COLOR}
                fw={WEIGHT.medium}
              />
            </Badge>
          )}
        </Group>
      </Panel>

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
        <Group gap="md">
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
