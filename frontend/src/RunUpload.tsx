import { useRef, useState } from "react";
import { Box, Group, List, Loader, Stack, Text } from "@mantine/core";
import { IconCheck } from "@tabler/icons-react";
import { importRunFiles, isNotLoggedIn, MAX_UPLOAD_FILES } from "./api";
import { ErrorIcon, ErrorMessage } from "./ErrorMessage";
import { FileDropZone } from "./FileDropZone";
import { OpenRunLink, RunRegion } from "./RunTableParts";
import { StatusLine } from "./StatusLine";
import {
  BACKEND_DOWN_HINT,
  LOGIN_ENDED_HINT,
  plural,
  UPLOAD_PRIVACY_NOTE,
} from "./text";
import {
  ERROR_TEXT_COLOR,
  ICON,
  ICON_AT_FIRST_LINE,
  RESULT_COLOR,
  WEIGHT,
  WRAP,
} from "./theme";

type FileStatus =
  | { status: "importing" }
  | { status: "imported"; runId: number }
  // sendAgain: the file wasn't stored, and sending it again may work, so "Try again" sends it
  // once more. That is when the whole request failed, or when the backend says the database
  // couldn't be reached ("retry"). Try again sends only these files, so a stored file is
  // never stored twice. A bad file, or one the backend failed on otherwise, would fail the
  // same way again, so it isn't sent again.
  | { status: "error"; message: string; sendAgain: boolean };

// One chosen run file and its status. The key tells apart two files with the same name.
type RunFile = { key: number; file: File } & FileStatus;

// The line above the list: "Importing 3 files …", "2 files imported. Not imported:
// bad.json", or only "Not imported: bad.json" when none was. It names the files that failed,
// because only this line is announced.
function describeUpload(items: RunFile[]): string {
  const withStatus = (status: FileStatus["status"]) =>
    items.filter((item) => item.status === status);
  const importing = withStatus("importing").length;
  if (importing > 0) return `Importing ${plural(importing, "file")} …`;
  const importedCount = withStatus("imported").length;
  const imported = `${plural(importedCount, "file")} imported`;
  const failed = withStatus("error").map((item) => item.file.name);
  if (failed.length === 0) return imported;
  const notImported = `Not imported: ${failed.join(", ")}`;
  return importedCount === 0 ? notImported : `${imported}. ${notImported}`;
}

// A file's status in an icon and words, so it never relies on colour alone (§1).
function StatusIcon({ item }: { item: RunFile }) {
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
  return <ErrorIcon />;
}

function statusText(item: RunFile): string {
  if (item.status === "importing") return "Importing …";
  if (item.status === "imported") return "Imported";
  return item.message;
}

interface RunUploadProps {
  onImported: () => void; // a run was stored, so the run library loads again
}

// The import popup's second tab: run files dropped or chosen, each with its own status.
export function RunUpload({ onImported }: RunUploadProps) {
  const [items, setItems] = useState<RunFile[]>([]);
  const nextKey = useRef(0);

  function setStatus(key: number, status: FileStatus) {
    setItems((current) =>
      current.map((item) => (item.key === key ? { ...item, ...status } : item)),
    );
  }

  // The backend takes MAX_UPLOAD_FILES files per request, so more go in several requests.
  async function upload(toSend: RunFile[]) {
    for (let i = 0; i < toSend.length; i += MAX_UPLOAD_FILES) {
      const batch = toSend.slice(i, i + MAX_UPLOAD_FILES);
      try {
        const results = await importRunFiles(batch.map((item) => item.file));
        // One result per file, in the files' order.
        batch.forEach((item, j) => {
          const result = results[j];
          setStatus(
            item.key,
            result.error === null
              ? { status: "imported", runId: result.id }
              : {
                  status: "error",
                  message: result.error,
                  sendAgain: result.retry,
                },
          );
        });
        if (results.some((result) => result.error === null)) onImported();
      } catch (error) {
        const loginEnded = isNotLoggedIn(error);
        batch.forEach((item) =>
          setStatus(item.key, {
            status: "error",
            message: loginEnded ? LOGIN_ENDED_HINT : "Not uploaded",
            sendAgain: true,
          }),
        );
      }
    }
  }

  function handleFiles(files: File[]) {
    const added: RunFile[] = files.map((file) => ({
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
    // More space between the dropzone and the results than inside the results, so the status
    // line reads as part of the list it describes (§2 Gestalt grouping), as in the run library.
    <Stack gap="lg">
      {/* The note sits with the drop zone it is about (§2 Gestalt proximity). */}
      <Stack gap="xs">
        <FileDropZone onFiles={handleFiles} />
        <Text size="sm" c="dimmed">
          {UPLOAD_PRIVACY_NOTE}
        </Text>
      </Stack>

      <Stack gap="sm">
        <StatusLine>{items.length > 0 && describeUpload(items)}</StatusLine>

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
              <List listStyleType="none" spacing="sm" aria-label="Chosen files">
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
                      c={item.status === "error" ? ERROR_TEXT_COLOR : "dimmed"}
                    >
                      <StatusIcon item={item} />
                      <Text inherit>{statusText(item)}</Text>
                      {item.status === "imported" && (
                        <OpenRunLink
                          runId={item.runId}
                          hiddenLabel={item.file.name}
                        />
                      )}
                    </Group>
                  </List.Item>
                ))}
              </List>
            </Box>
          </RunRegion>
        )}
      </Stack>
    </Stack>
  );
}
