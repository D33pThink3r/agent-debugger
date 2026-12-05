import { useState } from "react";
import {
  Button,
  Modal,
  SegmentedControl,
  Stack,
  Tabs,
  Text,
} from "@mantine/core";
import { useWindowEvent } from "@mantine/hooks";
import { Link } from "react-router";
import { DATASETS, type DatasetChoice } from "./datasets";
import { usePopupSettings } from "./hooks";
import { useReturnState } from "./loginReturn";
import { useLoginState } from "./loginStore";
import { ROUTES } from "./routes";
import { RunUpload } from "./RunUpload";
import { IMPORT_RUNS, LOG_IN } from "./text";
import { READING_WIDTH, WEIGHT } from "./theme";
import phoneFill from "./phoneFill.module.css";

interface ImportPopupProps {
  opened: boolean;
  onClose: () => void;
  onImported: () => void; // a run was stored, so the run library loads again
}

// In place of the tabs while logged out: importing needs a login, so the popup says so and
// leads to the login page before anyone picks a run that would be refused (§2 Nielsen:
// error prevention). The login page leads back to this page afterwards. Centred with room
// above and below, so one sentence and a button don't leave the wide popup's right side
// empty.
function LoginPrompt() {
  const returnState = useReturnState();
  return (
    <Stack
      gap="md"
      align="center"
      ta="center"
      py="xl"
      maw={READING_WIDTH}
      mx="auto"
    >
      <Text>
        Log in to import runs. Reading the runs that are already here needs no
        login.
      </Text>
      <Button component={Link} to={ROUTES.login} state={returnState}>
        {LOG_IN}
      </Button>
    </Stack>
  );
}

// Opened from the run library: Esc, a click outside or the close button returns to the
// page, and Mantine gives the focus back to the "Import runs" button (§1 keyboard). An
// "Open" link leads to a run page, which takes the library and this popup off the screen.
export function ImportPopup({ opened, onClose, onImported }: ImportPopupProps) {
  const { isPhone, closeButtonSize, motion } = usePopupSettings();
  const loginState = useLoginState();
  // The dataset the first tab lists. Kept while the popup is closed, as the lists are.
  const [choice, setChoice] = useState<DatasetChoice>(DATASETS[0].value);
  const chosen =
    DATASETS.find((dataset) => dataset.value === choice) ?? DATASETS[0];

  // A file dropped anywhere but the dropzone would make the browser open it and leave the
  // app. While the popup is open, such a drop is refused: the cursor shows it, and nothing
  // happens (§2 Nielsen: error prevention). The dropzone stops its own drag events first.
  function refuseDrop(event: DragEvent) {
    if (!opened) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
  }
  useWindowEvent("dragover", refuseDrop);
  useWindowEvent("drop", refuseDrop);

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={IMPORT_RUNS}
      size="xl"
      fullScreen={isPhone}
      // The lg radius of the full content popup (FullContent.tsx), so the corner is never
      // tighter than the regions inside it; none when it fills a phone's screen. The title
      // weight matches that popup's too.
      radius={isPhone ? 0 : "lg"}
      styles={{ title: { fontWeight: WEIGHT.strong } }}
      // On a phone the list of dataset runs fills the screen (phoneFill.module.css).
      classNames={{ content: phoneFill.column, body: phoneFill.fill }}
      transitionProps={motion}
      closeButtonProps={{
        size: closeButtonSize,
        "aria-label": `Close ${IMPORT_RUNS.toLowerCase()}`,
      }}
    >
      {/* Logged out, the tabs make way for the login prompt; while the first check is on
          its way, the tabs show, and the backend still refuses an import (401). */}
      {loginState === "logged-out" ? (
        <LoginPrompt />
      ) : (
        // Each tab keeps its state while the other is open, so a list of uploads survives
        // a look at the dataset.
        <Tabs defaultValue="dataset" className={phoneFill.fill}>
          <Tabs.List mb="md">
            <Tabs.Tab value="dataset">From the dataset</Tabs.Tab>
            <Tabs.Tab value="upload">Upload files</Tabs.Tab>
          </Tabs.List>
          <Tabs.Panel value="dataset" className={phoneFill.fill}>
            {/* More room under the switch than between the status line and the list, so
                the status line reads as part of the list it describes (§2 Gestalt
                proximity). */}
            <Stack gap="md" className={phoneFill.fill}>
              {/* One list at a time, chosen with the same control as the run library's
                  filter (§2 Nielsen: consistency). Each dataset keeps its loaded rows and
                  imports while the other is shown (datasetRunsStore.ts). At its own width,
                  on the left, rather than stretched across the popup like a heading. */}
              <SegmentedControl
                aria-label="Dataset"
                data={DATASETS.map(({ value, label }) => ({ value, label }))}
                value={choice}
                onChange={(value) => setChoice(value as DatasetChoice)}
                transitionDuration={motion.duration}
                transitionTimingFunction={motion.timingFunction}
                style={{ alignSelf: "flex-start" }}
              />
              {/* A key per dataset, so each starts with its own scroll and focus. */}
              <chosen.List key={chosen.value} onImported={onImported} />
            </Stack>
          </Tabs.Panel>
          <Tabs.Panel value="upload">
            <RunUpload onImported={onImported} />
          </Tabs.Panel>
        </Tabs>
      )}
    </Modal>
  );
}
