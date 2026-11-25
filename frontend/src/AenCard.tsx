import { Group, Paper, Stack, Text, useMantineTheme } from "@mantine/core";
import {
  IconAlertTriangle,
  IconCircleCheck,
  IconTerminal2,
  IconMathFunction,
  IconMessage,
  IconPencil,
  type TablerIcon,
} from "@tabler/icons-react";
import type { Step, StepKind, StepResult } from "./api";

export const KIND_LABELS: Record<StepKind, string> = {
  edit: "Edit",
  function_call: "Function call",
  command: "Command",
  message: "Message",
};

const KIND_ICONS: Record<StepKind, TablerIcon> = {
  edit: IconPencil,
  function_call: IconMathFunction,
  command: IconTerminal2,
  message: IconMessage,
};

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

interface AenCardProps {
  step: Step;
  faded: boolean;
}

export function AenCard({ step, faded }: AenCardProps) {
  const theme = useMantineTheme();
  const Icon = KIND_ICONS[step.kind];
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
    <Paper
      withBorder
      radius="lg"
      p="md"
      bg={faded ? "transparent" : theme.other.surface}
      shadow={faded ? undefined : "sm"}
      style={{
        borderColor: result.color ?? theme.other.hairline,
        borderWidth: result.color == null ? 1 : 2,
      }}
    >
      <Stack gap="sm">
        <Group justify="space-between" wrap="wrap" gap="xs">
          <Text fw={600} size="lg" c={textColor}>
            Step {step.position + 1}
          </Text>
          <Group gap="xs" wrap="nowrap">
            <Icon
              size={18}
              stroke={1.5}
              color={faded ? "var(--mantine-color-dimmed)" : undefined}
              aria-hidden
            />
            <Text fw={500} c={textColor}>
              {KIND_LABELS[step.kind]}
            </Text>
          </Group>
        </Group>
        <Stack
          component="dl"
          gap={4}
          m={0}
          visibleFrom={faded ? "md" : undefined}
        >
          {details.map((detail) => (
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
      </Stack>
    </Paper>
  );
}
