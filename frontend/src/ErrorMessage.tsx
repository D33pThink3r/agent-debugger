import type { ReactNode, Ref } from "react";
import { Button, Group, Stack, Text, type MantineSize } from "@mantine/core";
import { IconAlertTriangle } from "@tabler/icons-react";
import { ERROR_TEXT_COLOR, ICON, ICON_AT_FIRST_LINE } from "./theme";

// The icon before an error's words, so an error never relies on colour alone (§1). It sits on
// the first line of text that may wrap, in a row aligned to flex-start.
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
  onRetry?: () => void; // shows a "Try again" button
  // The "Try again" button, for a caller that gives it the focus.
  retryRef?: Ref<HTMLButtonElement>;
  size?: MantineSize; // smaller inside a table row
  // Off for an error that can be shown again without happening again, such as one in a row
  // of a list that renders only the rows in view: the caller announces it once instead.
  announce?: boolean;
}

// An error in plain words, announced to screen readers (role="alert") unless the caller
// announces it, with an icon so it never relies on colour alone (§1), as on the run cards'
// error state.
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
