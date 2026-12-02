import { useRef, useState } from "react";
import { Box, Group, List, Loader, Stack, Text } from "@mantine/core";
import { IconAlertTriangle, IconCheck } from "@tabler/icons-react";
import { importRunFiles, MAX_UPLOAD_FILES } from "./api";
import { ErrorMessage } from "./ErrorMessage";
import { FileDropZone } from "./FileDropZone";
import { RunRegion } from "./RunTableParts";
import { BACKEND_DOWN_HINT, plural } from "./text";
import { ICON, ICON_AT_FIRST_LINE, RESULT_COLOR, WEIGHT, WRAP } from "./theme";

type FileStatus =
  | { status: "importing" }
  | { status: "imported" }
  // sendAgain: the request failed, not the file, so "Try again" sends it once more.
  | { status: "error"; message: string; sendAgain: boolean };

// One chosen file. The key tells apart two files with the same name.
type UploadItem = { key: number; file: File } & FileStatus;

// The line above the list: "Importing 3 files …", or "2 files imported. Not imported:
// bad.json". It names the files that failed, because only this line is announced.
function describeUpload(items: UploadItem[]): string {
  const withStatus = (status: FileStatus["status"]) =>
    items.filter((item) => item.status === status);
  const importing = withStatus("importing").length;
  if (importing > 0) return `Importing ${plural(importing, "file")} …`;
  const imported = `${plural(withStatus("imported").length, "file")} imported`;
  const failed = withStatus("error").map((item) => item.file.name);
  return failed.length
    ? `${imported}. Not imported: ${failed.join(", ")}`
    : imported;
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
        color={RESULT_COLOR.success}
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

  // The backend takes MAX_UPLOAD_FILES files per request, so more go in several requests.
  async function upload(toSend: UploadItem[]) {
    for (let i = 0; i < toSend.length; i += MAX_UPLOAD_FILES) {
      const batch = toSend.slice(i, i + MAX_UPLOAD_FILES);
      try {
        const results = await importRunFiles(batch.map((item) => item.file));
        // One result per file, in the files' order.
        batch.forEach((item, j) => {
          const { error } = results[j];
          setStatus(
            item.key,
            error === null
              ? { status: "imported" }
              : { status: "error", message: error, sendAgain: false },
          );
        });
        if (results.some((result) => result.error === null)) onImported();
      } catch {
        batch.forEach((item) =>
          setStatus(item.key, {
            status: "error",
            message: "Not uploaded",
            sendAgain: true,
          }),
        );
      }
    }
  }

  function handleFiles(files: File[]) {
    const added: UploadItem[] = files.map((file) => ({
      key: nextKey.current++,
      file,
      status: "importing",
    }));
    setItems((current) => [...current, ...added]);
    upload(added);
  }

  const unsent = items.filter(
    (item) => item.status === "error" && item.sendAgain,
  );

  function retry() {
    for (const item of unsent) setStatus(item.key, { status: "importing" });
    upload(unsent);
  }

  return (
    <Stack gap="md">
      <FileDropZone onFiles={handleFiles} />

      {/* Always in the page, so screen readers announce each change (§1 live updates). */}
      <Text role="status" c="dimmed">
        {items.length > 0 && describeUpload(items)}
      </Text>

      {unsent.length > 0 && (
        <ErrorMessage onRetry={retry}>
          {plural(unsent.length, "file")} could not be uploaded.{" "}
          {BACKEND_DOWN_HINT}
        </ErrorMessage>
      )}

      {items.length > 0 && (
        // The files and their statuses read as one group (§2 Gestalt grouping).
        <RunRegion>
          <Box p="md">
            <List
              listStyleType="none"
              spacing="sm"
              aria-label="Chosen run files"
            >
              {items.map((item) => (
                <List.Item key={item.key}>
                  <Text fw={WEIGHT.medium} style={WRAP}>
                    {item.file.name}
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
