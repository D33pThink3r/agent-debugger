import { Button, Group, Modal, Stack, Text } from "@mantine/core";
import { useState, type ReactNode } from "react";
import { usePopupSettings } from "./hooks";
import { READING_WIDTH, WEIGHT } from "./theme";

interface PopupProps {
  opened: boolean;
  onClose: () => void;
  title: string;
  size?: string;
  closeLabel: string; // the close button's name, such as "Close import runs"
  classNames?: { content?: string; body?: string };
  children: ReactNode;
}

// The app's popup (first the import popup's, #12): Esc, a click outside or the close button
// returns to the page, and Mantine gives the focus back to the control that opened it (§1
// keyboard). The lg radius of the full content popup (FullContent.tsx), so the corner is never
// tighter than the regions inside it; none when it fills a phone's screen. The title weight
// matches that popup's too.
export function Popup({
  opened,
  onClose,
  title,
  size = "xl",
  closeLabel,
  classNames,
  children,
}: PopupProps) {
  const { isPhone, closeButtonSize, motion } = usePopupSettings();
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={title}
      size={size}
      fullScreen={isPhone}
      radius={isPhone ? 0 : "lg"}
      styles={{ title: { fontWeight: WEIGHT.strong } }}
      classNames={classNames}
      transitionProps={motion}
      closeButtonProps={{ size: closeButtonSize, "aria-label": closeLabel }}
    >
      {children}
    </Modal>
  );
}

// A popup's message and its buttons, centred with room above and below, so one sentence and
// a button don't leave a wide popup's right side empty (the import popup's login prompt).
// A message of several lines reads from the left, with its buttons at the end of the line
// they lead to (align "start", the confirmations): centred lines are hard to read (§2).
export function PopupPrompt({
  children,
  actions,
  align = "center",
}: {
  children: ReactNode;
  actions: ReactNode;
  align?: "center" | "start";
}) {
  const centred = align === "center";
  return (
    <Stack
      gap="md"
      align={centred ? "center" : "stretch"}
      ta={centred ? "center" : "left"}
      py={centred ? "xl" : "md"}
      maw={READING_WIDTH}
      mx="auto"
    >
      <Text>{children}</Text>
      <Group gap="sm" justify={centred ? "center" : "flex-end"}>
        {actions}
      </Group>
    </Stack>
  );
}

interface ConfirmPopupProps {
  onConfirm: () => void;
  title: string; // a question, such as "Find phases again?"
  confirmLabel: string; // the action's own words, the same as the button that opened it
  cancelLabel?: string; // the safe choice's words, "Cancel" unless it leads somewhere
  children: ReactNode; // what the action does and what it replaces
}

// "Are you sure?" before an action that can't be undone and takes a while (Demir, #62): a new
// phase search or analysis runs the AI model for a minute or more and replaces what is stored.
// The popup and prompt above, with the safe choice first and focused, so Enter or a hasty click
// keeps what is there (§2 error prevention). The action's button repeats its words, not "OK".
// The × is named for what it closes, not a second "Cancel". Controlled: the page opens it from
// its own state (the graph page's "Find phases?", #64). Closing it any way but the action's
// button (the safe choice, Esc, the ×, a click outside) calls onClose; the action's button calls
// only onConfirm, and the page closes it. With onCancel, the safe choice calls it instead, when
// it leads somewhere ("Show steps") but closing the question shouldn't.
export function ConfirmPopup({
  opened,
  onClose,
  onConfirm,
  title,
  confirmLabel,
  cancelLabel = "Cancel",
  onCancel,
  children,
}: ConfirmPopupProps & {
  opened: boolean;
  onClose: () => void;
  onCancel?: () => void;
}) {
  return (
    <Popup
      opened={opened}
      onClose={onClose}
      title={title}
      size="md"
      closeLabel="Close the question"
    >
      <PopupPrompt
        align="start"
        actions={
          <>
            <Button
              variant="default"
              onClick={onCancel ?? onClose}
              data-autofocus
            >
              {cancelLabel}
            </Button>
            <Button onClick={onConfirm}>{confirmLabel}</Button>
          </>
        }
      >
        {children}
      </PopupPrompt>
    </Popup>
  );
}

// ConfirmPopup opened by a control: trigger draws it, given the function that opens the popup:
// a button, or an ErrorMessage's "Try again".
export function ConfirmFirst({
  trigger,
  onConfirm,
  ...props
}: ConfirmPopupProps & { trigger: (ask: () => void) => ReactNode }) {
  const [opened, setOpened] = useState(false);
  return (
    <>
      {trigger(() => setOpened(true))}
      <ConfirmPopup
        {...props}
        opened={opened}
        onClose={() => setOpened(false)}
        onConfirm={() => {
          setOpened(false);
          onConfirm();
        }}
      />
    </>
  );
}
