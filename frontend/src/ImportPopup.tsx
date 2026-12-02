import { Modal, Tabs } from "@mantine/core";
import { useWindowEvent } from "@mantine/hooks";
import { DatasetRuns } from "./DatasetRuns";
import { useIsPhone, useMotion } from "./hooks";
import { RunUpload } from "./RunUpload";

interface ImportPopupProps {
  opened: boolean;
  onClose: () => void;
  onImported: () => void; // a run was stored, so the run library loads again
}

// Opened from the navbar on every page: Esc, a click outside or the close button returns to
// the page, and Mantine gives the focus back to the "Import runs" button (§1 keyboard).
export function ImportPopup({ opened, onClose, onImported }: ImportPopupProps) {
  const isPhone = useIsPhone();
  const motion = useMotion();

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
      title="Import runs"
      size="xl"
      fullScreen={isPhone}
      transitionProps={motion}
      // 44 px on a phone, where it is the only way out of the full-screen popup, as in the
      // full content popup.
      closeButtonProps={{
        size: isPhone ? "xl" : "md",
        "aria-label": "Close import runs",
      }}
    >
      {/* Each tab keeps its state while the other is open, so a list of uploads survives a
          look at the dataset. */}
      <Tabs defaultValue="dataset">
        <Tabs.List mb="md">
          <Tabs.Tab value="dataset">From the dataset</Tabs.Tab>
          <Tabs.Tab value="upload">Upload files</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="dataset">
          <DatasetRuns onImported={onImported} />
        </Tabs.Panel>
        <Tabs.Panel value="upload">
          <RunUpload onImported={onImported} />
        </Tabs.Panel>
      </Tabs>
    </Modal>
  );
}
