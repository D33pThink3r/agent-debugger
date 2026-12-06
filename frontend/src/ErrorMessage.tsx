import type { ReactNode, Ref } from "react";
import { Button, Group, Stack, Text, type MantineSize } from "@mantine/core";
import { IconAlertTriangle } from "@tabler/icons-react";
import { ERROR_TEXT_COLOR, ICON, ICON_AT_FIRST_LINE } from "./theme";

// Use in a row aligned to flex-start, so it sits on the first line of wrapping text.
export function ErrorIcon() {
  return (
    <IconAlertTriangle
      {...ICON}
      color={ERROR_TEXT_COLOR}
      style={ICON_AT_FIRST_LINE}
      aria-hidden
    />
  );
}

interface ErrorMessageProps {
  children: ReactNode; // what failed, then what to do (text.ts has the hints)
  onRetry?: () => void;
  retryRef?: Ref<HTMLButtonElement>;
  size?: MantineSize;
  // Off for an error that can render again without happening again, such as in a
  // virtualized list's row: the caller announces it once instead.
  announce?: boolean;
}

export function ErrorMessage({
  children,
  onRetry,
  retryRef,
  size,
  announce = true,
}: ErrorMessageProps) {
  return (
    <Stack gap="sm" align="flex-start">
      <Group
        gap="xs"
        wrap="nowrap"
        align="flex-start"
        fz={size}
        c={ERROR_TEXT_COLOR}
      >
        <ErrorIcon />
        <Text role={announce ? "alert" : undefined} inherit>
          {children}
        </Text>
      </Group>
      {onRetry && (
        <Button ref={retryRef} onClick={onRetry}>
          Try again
        </Button>
      )}
    </Stack>
  );
}
