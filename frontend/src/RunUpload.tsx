import { useRef, useState } from "react";
import { Box, Group, List, Loader, Stack, Text } from "@mantine/core";
import { IconAlertTriangle, IconCheck } from "@tabler/icons-react";
import { importRunFiles, MAX_UPLOAD_FILES } from "./api";
import { FileDropZone } from "./FileDropZone";
import { RunRegion } from "./RunTableParts";
import { failureHint, plural } from "./text";
import { ICON, ICON_AT_FIRST_LINE, WEIGHT, WRAP } from "./theme";

type FileStatus =
  | { status: "importing" }
  | { status: "imported" }
  | { status: "error"; message: string };

// One chosen file. The key tells apart two files with the same name.
type UploadItem = { key: number; name: string } & FileStatus;

// The line above the list: "Importing 3 files …", "2 files imported, 1 not imported".
function describeUpload(items: UploadItem[]): string {
  const count = (status: FileStatus["status"]) =>
    items.filter((item) => item.status === status).length;
  if (count("importing") > 0) {
    return `Importing ${plural(count("importing"), "file")} …`;
  }
  const failed = count("error");
  return `${plural(count("imported"), "file")} imported${failed ? `, ${failed} not imported` : ""}`;
}

// A file's status in an icon and words, so it never relies on colour alone (§1).
function StatusIcon({ item }: { item: UploadItem }) {
  if (item.status === "importing") {
    return <Loader size={ICON.size} style={ICON_AT_FIRST_LINE} />;
  }
  if (item.status === "imported") {
    return (
      <IconCheck
        {...ICON}
        color="var(--mantine-color-positive-7)"
        style={ICON_AT_FIRST_LINE}
        aria-hidden
      />
    );
  }
  return (
    <IconAlertTriangle
      {...ICON}
      color="var(--mantine-color-error)"
      style={ICON_AT_FIRST_LINE}
      aria-hidden
    />
  );
}

function statusText(item: UploadItem): string {
  if (item.status === "importing") return "Importing …";
  if (item.status === "imported") return "Imported";
  return item.message;
}

interface RunUploadProps {
  onImported: () => void; // a run was stored, so the run library loads again
}

// The import popup's second tab: run files dropped or chosen, each with its own status.
export function RunUpload({ onImported }: RunUploadProps) {
  const [items, setItems] = useState<UploadItem[]>([]);
  const nextKey = useRef(0);

  function setStatus(key: number, status: FileStatus) {
    setItems((current) =>
      current.map((item) => (item.key === key ? { ...item, ...status } : item)),
    );
  }

  async function handleFiles(files: File[]) {
    const added: UploadItem[] = files.map((file) => ({
      key: nextKey.current++,
      name: file.name,
      status: "importing",
    }));
    setItems((current) => [...current, ...added]);

    // The backend takes MAX_UPLOAD_FILES files per request, so more go in several requests.
    for (let i = 0; i < files.length; i += MAX_UPLOAD_FILES) {
      const batch = added.slice(i, i + MAX_UPLOAD_FILES);
      try {
        const results = await importRunFiles(
          files.slice(i, i + MAX_UPLOAD_FILES),
        );
        // One result per file, in the files' order.
        batch.forEach((item, j) => {
          const { error } = results[j];
          setStatus(
            item.key,
            error === null
              ? { status: "imported" }
              : { status: "error", message: error },
          );
        });
        if (results.some((result) => result.error === null)) onImported();
      } catch (error) {
        const message = `Not imported. ${failureHint(error)}`;
        batch.forEach((item) =>
          setStatus(item.key, { status: "error", message }),
        );
      }
    }
  }

  return (
    <Stack gap="md">
      <FileDropZone onFiles={handleFiles} />

      {/* Always in the page, so screen readers announce each change (§1 live updates). */}
      <Text role="status" c="dimmed">
        {items.length > 0 && describeUpload(items)}
      </Text>

      {items.length > 0 && (
        // The files and their statuses read as one group (§2 Gestalt grouping).
        <RunRegion>
          <Box p="md">
            <List listStyleType="none" spacing="sm" aria-label="Chosen files">
              {items.map((item) => (
                <List.Item key={item.key}>
                  <Text fw={WEIGHT.medium} style={WRAP}>
                    {item.name}
                  </Text>
                  <Group
                    gap="xs"
                    wrap="nowrap"
                    align="flex-start"
                    fz="sm"
                    c={
                      item.status === "error"
                        ? "var(--mantine-color-error)"
                        : "dimmed"
                    }
                  >
                    <StatusIcon item={item} />
                    <Text inherit>{statusText(item)}</Text>
                  </Group>
                </List.Item>
              ))}
            </List>
          </Box>
        </RunRegion>
      )}
    </Stack>
  );
}
