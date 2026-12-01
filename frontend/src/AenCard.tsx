import type { ReactNode, Ref } from "react";
import { Group, Paper, Stack, Text, useMantineTheme } from "@mantine/core";
import {
  IconAlertTriangle,
  IconCircleCheck,
  type TablerIcon,
} from "@tabler/icons-react";
import { getAenTitle, getTaskSummary, type Aen } from "./aens";
import type { StepResult } from "./api";
import { AenContent, FullContentButton } from "./AenContent";
import { KIND_ICONS, KIND_LABELS } from "./stepKinds";

interface ResultStyle {
  label: string;
  icon: TablerIcon | null;
  color: string | null;
}

// Only success and error get a colour and an icon; unknown stays neutral.
const RESULT_STYLES: Record<StepResult, ResultStyle> = {
  success: {
    label: "Success",
    icon: IconCircleCheck,
    color: "var(--mantine-color-positive-7)",
  },
  error: {
    label: "Error",
    icon: IconAlertTriangle,
    color: "var(--mantine-color-negative-7)",
  },
  unknown: { label: "Unknown", icon: null, color: null },
};

const NOT_RECORDED = "Not recorded";

function formatDuration(ms: number | null | undefined): string {
  if (ms == null) return NOT_RECORDED;
  return `${(ms / 1000).toFixed(1)} s`;
}

interface AenFrameProps {
  aen: Aen;
  faded: boolean;
  resultColor: string | null; // null is a thin neutral border
  background: string; // used when the card is not faded
  children?: ReactNode;
}

// The border and header every AEN shares. Each kind fills in its own content.
function AenFrame({
  aen,
  faded,
  resultColor,
  background,
  children,
}: AenFrameProps) {
  const theme = useMantineTheme();
  const Icon = KIND_ICONS[aen.kind];
  const textColor = faded ? "dimmed" : undefined;

  return (
    <Paper
      withBorder
      radius="lg"
      p="md"
      bg={faded ? "transparent" : background}
      shadow={faded ? undefined : "sm"}
      style={{
        borderColor: resultColor ?? theme.other.hairline,
        borderWidth: resultColor == null ? 1 : 2,
      }}
    >
      <Stack gap="sm">
        <Group justify="space-between" wrap="wrap" gap="xs">
          <Text fw={600} size="lg" c={textColor}>
            {getAenTitle(aen)}
          </Text>
          <Group gap="xs" wrap="nowrap">
            <Icon
              size={18}
              stroke={1.5}
              color={faded ? "var(--mantine-color-dimmed)" : undefined}
              aria-hidden
            />
            <Text fw={500} c={textColor}>
              {KIND_LABELS[aen.kind]}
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
  onOpenFull?: () => void; // only the centre card can open the full content popup
  fullContentRef?: Ref<HTMLButtonElement>; // passed on to the "Full content" button
}

export function AenCard({
  aen,
  faded,
  onOpenFull,
  fullContentRef,
}: AenCardProps) {
  const theme = useMantineTheme();

  if (aen.kind === "user_input") {
    // The task has no result, so its border stays neutral and it has no Result row. The
    // canvas and the normal font set it apart from what the agent did.
    return (
      <AenFrame
        aen={aen}
        faded={faded}
        resultColor={null}
        background={theme.other.canvas}
      >
        {!faded && (
          <Text maw="80ch" lineClamp={2} style={{ overflowWrap: "anywhere" }}>
            {getTaskSummary(aen.text)}
          </Text>
        )}
        {onOpenFull && (
          <Group>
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
  const textColor = faded ? "dimmed" : undefined;
  // A missing result reads as unknown, as decided in #35.
  const result = RESULT_STYLES[step.result ?? "unknown"];

  const details = [
    {
      label: "Duration",
      value: formatDuration(step.duration_ms),
      isNumber: step.duration_ms != null,
      icon: null,
    },
    {
      label: "Result",
      value: result.label,
      isNumber: false,
      icon: result.icon,
    },
    {
      label: "Exit code",
      value: step.exit_code == null ? NOT_RECORDED : String(step.exit_code),
      isNumber: step.exit_code != null,
      icon: null,
    },
  ];

  return (
    <AenFrame
      aen={step}
      faded={faded}
      resultColor={result.color}
      background={theme.other.surface}
    >
      <Stack
        component="dl"
        gap={4}
        m={0}
        visibleFrom={faded ? "md" : undefined}
      >
        {/* A row the log has no value for is hidden: less to read, nothing lost. */}
        {details
          .filter((detail) => detail.value !== NOT_RECORDED)
          .map((detail) => (
            <Group key={detail.label} gap="xs" wrap="nowrap">
              <Text
                component="dt"
                size="sm"
                w={72}
                c="dimmed"
                style={{ flexShrink: 0 }}
              >
                {detail.label}
              </Text>
              <Group component="dd" gap="xs" m={0} wrap="nowrap">
                {detail.icon && (
                  <detail.icon
                    size={18}
                    stroke={1.5}
                    color={result.color ?? undefined}
                    aria-hidden
                  />
                )}
                <Text
                  span
                  size="sm"
                  fw={400}
                  c={textColor}
                  ff={detail.isNumber ? "monospace" : undefined}
                  style={
                    detail.isNumber
                      ? { fontVariantNumeric: "tabular-nums" }
                      : undefined
                  }
                >
                  {detail.value}
                </Text>
              </Group>
            </Group>
          ))}
      </Stack>
      {/* Only the centre AEN shows its summary and opens the full content popup (issue #7). */}
      {/* The key resets an open badge when another step moves to the centre. */}
      {onOpenFull && (
        <AenContent
          key={step.position}
          step={step}
          onOpenFull={onOpenFull}
          fullContentRef={fullContentRef}
        />
      )}
    </AenFrame>
  );
}
