import type { ReactNode, Ref } from "react";
import { Box, Group, Paper, Stack, Text, useMantineTheme } from "@mantine/core";
import { getAenTitle, getTaskSummary, isTask, type Aen } from "./aens";
import { AenContent, FullContentButton, StepSummaryLine } from "./AenContent";
import type { EditDiff } from "./editDiff";
import { Figure } from "./Figure";
import type { WhereToLook } from "./FullContent";
import { ResultLabel } from "./ResultLabel";
import { KINDS } from "./stepKinds";
import { getResult, RESULT_STYLES } from "./stepResults";
import {
  CARD_BORDER,
  CARD_ICON,
  DETAIL_LABEL_WIDTH,
  MUTED_COLOR,
  READING_WIDTH,
  TABULAR,
  WEIGHT,
} from "./theme";

function formatDuration(ms: number): string {
  return `${(ms / 1000).toFixed(1)} s`;
}

// Faded side cards use dimmed text; the centre card keeps the default colour.
function getTextColor(faded: boolean) {
  return faded ? "dimmed" : undefined;
}

interface AenFrameProps {
  aen: Aen;
  faded: boolean;
  resultColor: string | null; // null is a thin neutral border
  total?: number; // the run's step count, as "of 155" after a step's title
  scrolls?: boolean; // see AenCardProps
  children?: ReactNode;
}

// The border and header every AEN shares. Each kind fills in its own content.
function AenFrame({
  aen,
  faded,
  resultColor,
  total,
  scrolls = false,
  children,
}: AenFrameProps) {
  const theme = useMantineTheme();
  const { icon: Icon, label } = KINDS[aen.kind];
  const textColor = getTextColor(faded);

  return (
    <Paper
      withBorder
      radius="lg"
      p="md"
      // A card that may scroll is a named region in the Tab order, so its text can be
      // scrolled from the keyboard too (§1 keyboard, WCAG 2.1.1).
      {...(scrolls
        ? {
            tabIndex: 0,
            role: "region",
            "aria-label": getAenTitle(aen),
            // Mantine's focus ring, shown for the keyboard only, as on its buttons.
            className: "mantine-focus-auto",
          }
        : {})}
      bg={faded ? "transparent" : theme.other.surface}
      shadow={faded ? undefined : "sm"}
      // A column, so a card stretched to fill the band can keep its actions at the bottom.
      style={{
        borderColor: resultColor ?? theme.other.hairline,
        borderWidth:
          resultColor == null ? CARD_BORDER.neutral : CARD_BORDER.result,
        display: "flex",
        flexDirection: "column",
      }}
    >
      <Stack gap="sm" flex={1}>
        <Group justify="space-between" wrap="wrap" gap="xs">
          {/* "Step 62 of 155": where the step sits in the run, in the muted mono of the
              run's other counts, so the title stays the loudest (§2 visual hierarchy). */}
          <Group gap="xs" align="baseline" wrap="nowrap">
            <Text fw={WEIGHT.strong} size="lg" c={textColor}>
              {getAenTitle(aen)}
            </Text>
            {total !== undefined && !isTask(aen) && (
              <Figure dimmed>of {total}</Figure>
            )}
          </Group>
          <Group gap="xs" wrap="nowrap">
            <Icon
              {...CARD_ICON}
              color={faded ? MUTED_COLOR : undefined}
              aria-hidden
            />
            <Text fw={WEIGHT.medium} c={textColor}>
              {label}
            </Text>
          </Group>
        </Group>
        {children}
      </Stack>
    </Paper>
  );
}

interface AenCardProps {
  aen: Aen;
  faded: boolean;
  diff?: EditDiff | null; // only the centre card shows an edit's summary
  onOpenFull?: () => void; // only the centre card can open the full content popup
  fullContentRef?: Ref<HTMLButtonElement>; // passed on to the "Full content" button
  evidence?: ReactNode; // failure flags for the centre step
  total?: number; // the run's step count, shown on the centre card as "Step 62 of 155"
  // A step's line under its header, so two cards read apart at a glance (the comparison, #20).
  withSummary?: boolean;
  // The run screen's centre card, which scrolls inside its slot when it is taller (#62).
  scrolls?: boolean;
  whereToLook?: WhereToLook; // the centre step's AI hint (#65), on the run's pages only
}

export function AenCard({
  aen,
  faded,
  diff = null,
  onOpenFull,
  fullContentRef,
  evidence,
  total,
  withSummary = false,
  scrolls = false,
  whereToLook,
}: AenCardProps) {
  if (isTask(aen)) {
    // The task has no result, so its border stays neutral and it has no Result row. The
    // heading, the user icon with its label and the normal font set it apart from steps.
    return (
      <AenFrame aen={aen} faded={faded} resultColor={null} scrolls={scrolls}>
        {!faded && (
          <Text size="sm" maw={READING_WIDTH} truncate="end">
            {getTaskSummary(aen.text)}
          </Text>
        )}
        {/* mt="auto" keeps the action at the bottom of a card stretched to the band. */}
        {onOpenFull && (
          <Group mt="auto" data-card-actions>
            <FullContentButton
              onOpenFull={onOpenFull}
              fullContentRef={fullContentRef}
            />
          </Group>
        )}
      </AenFrame>
    );
  }

  const step = aen;
  const textColor = getTextColor(faded);
  const result = RESULT_STYLES[getResult(step)];

  // A recorded number, in mono with digits of equal width.
  const asNumber = (text: string) => (
    <Text
      span
      size="sm"
      fw={WEIGHT.regular}
      c={textColor}
      ff="monospace"
      style={TABULAR}
    >
      {text}
    </Text>
  );
  // Each row's content, or null when the log has no value for it.
  const details: { label: string; content: ReactNode }[] = [
    {
      label: "Duration",
      content:
        step.duration_ms == null
          ? null
          : asNumber(formatDuration(step.duration_ms)),
    },
    {
      label: "Result",
      content: <ResultLabel result={result} icon={CARD_ICON} c={textColor} />,
    },
    {
      label: "Exit code",
      content: step.exit_code == null ? null : asNumber(String(step.exit_code)),
    },
  ];

  return (
    <AenFrame
      aen={step}
      faded={faded}
      resultColor={result.color}
      total={total}
      scrolls={scrolls}
    >
      {withSummary && <StepSummaryLine step={step} />}
      <Stack
        component="dl"
        gap="xxs"
        m={0}
        visibleFrom={faded ? "md" : undefined}
      >
        {/* A row the log has no value for is hidden: less to read, nothing lost. */}
        {details
          .filter((detail) => detail.content !== null)
          .map((detail) => (
            // In a card too narrow for both, such as a comparison's on a phone (#20), the
            // value moves under its label instead of out of the card.
            <Group key={detail.label} gap="xs" wrap="wrap">
              <Text
                component="dt"
                size="sm"
                w={DETAIL_LABEL_WIDTH}
                c="dimmed"
                style={{ flexShrink: 0 }}
              >
                {detail.label}
              </Text>
              <Box component="dd" m={0}>
                {detail.content}
              </Box>
            </Group>
          ))}
      </Stack>
      {evidence}
      {/* Only the centre AEN shows its summary and opens the full content popup (issue #7). */}
      {/* The key resets an open badge when another step moves to the centre. */}
      {onOpenFull && (
        <AenContent
          key={step.position}
          step={step}
          diff={diff}
          onOpenFull={onOpenFull}
          fullContentRef={fullContentRef}
          whereToLook={whereToLook}
        />
      )}
    </AenFrame>
  );
}
