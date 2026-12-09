import { useId, useMemo, useState, type ReactNode } from "react";
import {
  Code,
  Group,
  Paper,
  Stack,
  Text,
  useMantineTheme,
} from "@mantine/core";
import {
  IconFilePencil,
  IconFileText,
  IconFileUnknown,
  type TablerIcon,
} from "@tabler/icons-react";
import { stepNumber } from "./aens";
import type { Step } from "./api";
import { DisclosureButton } from "./AenContent";
import { CODE_PROPS, CodeRow } from "./CodeLines";
import { Figure } from "./Figure";
import {
  getFileEvents,
  getFilesAt,
  getLineRows,
  getOwnPaths,
  hasFileViews,
  type FileOrigin,
  type FileState,
  type KnownLines,
  type UnknownReason,
} from "./fileState";
import { foldedProps, PANEL_ICONS, PanelToggle } from "./PanelToggle";
import { StepButton } from "./StepButton";
import { plural } from "./text";
import { ICON, WEIGHT, WRAP } from "./theme";
import classes from "./FileStatePanel.module.css";

// Each label has an icon and a word, never colour alone (§1). No colour at all: colour shows
// a step's result, and a label says how much the log tells, not whether anything failed.
const ORIGINS: Record<FileOrigin, { icon: TablerIcon; word: string }> = {
  // A plain file for printed lines: the check icon means a successful result (§1 colour
  // and icons, "Applied to the run screen").
  recorded: { icon: IconFileText, word: "Recorded" },
  reconstructed: { icon: IconFilePencil, word: "Reconstructed" },
  unknown: { icon: IconFileUnknown, word: "Unknown" },
};

// Why a file is unknown, each followed by its step's button. "No output recorded" is the
// glossary's "edit with no recorded output".
const UNKNOWN_WORDS: Record<UnknownReason, string> = {
  "no-output": "No output recorded for the edit in",
  "unreadable-edit": "Changed by an edit that can't be read in",
  command: "May have been changed by a command in",
};

interface FileStatePanelProps {
  steps: Step[];
  centre: number; // the selected AEN: 0 is the task, so step i is AEN i + 1
  onSelectStep: (centre: number) => void;
  open: boolean;
  onToggle: () => void;
}

// The files as they were at the selected step (#16), under the timeline like the flags.
export function FileStatePanel({
  steps,
  centre,
  onSelectStep,
  open,
  onToggle,
}: FileStatePanelProps) {
  const theme = useMantineTheme();
  const contentId = useId();
  // Every output is parsed once per run; a move only folds the events (§4 INP).
  const events = useMemo(() => getFileEvents(steps), [steps]);
  const index = centre - 1;
  const files = useMemo(() => getFilesAt(events, index), [events, index]);
  const ownPaths = new Set(getOwnPaths(events, index));
  // Lines shown or hidden by hand; the step's own file shows them until then
  // (§2 overview first, details on demand).
  const [shown, setShown] = useState<Record<string, boolean>>({});
  // Kept per step, so a later step that prints a file shows its lines again (decision 3).
  const shownKey = (path: string) => `${index}:${path}`;
  const isShown = (path: string) => shown[shownKey(path)] ?? ownPaths.has(path);

  // Every state has its own words (§2 states). A source that never prints a file, such as
  // a SWE-chat session, says so instead of "no file yet".
  const empty =
    index < 0
      ? "The task comes before any step, so no file is shown yet"
      : !hasFileViews(events)
        ? "This run's source doesn't print file views, so the files can't be shown"
        : "No step up to here has shown a file";

  return (
    <Paper withBorder radius="lg" p="md" bg={theme.other.surface}>
      <Stack gap="sm">
        <Group justify="space-between" gap="xs">
          {/* A heading, so screen readers can jump to the files (§1 semantics). */}
          <Text component="h2" size="sm" c="dimmed" fw={WEIGHT.regular} m={0}>
            {index < 0 ? "Files" : `Files after Step ${centre}`}
          </Text>
          <Group gap="md" wrap="nowrap">
            <Figure dimmed>{plural(files.length, "file")}</Figure>
            {/* The same button as the flags' (§2 consistency). */}
            <PanelToggle
              open={open}
              onToggle={onToggle}
              controls={contentId}
              label={{ hide: "Hide files", show: "Show files" }}
              icon={PANEL_ICONS.below}
              withLabel
            />
          </Group>
        </Group>

        <Stack id={contentId} gap="sm" {...foldedProps(open)}>
          {files.length === 0 ? (
            <Text size="sm" c="dimmed">
              {empty}
            </Text>
          ) : (
            <ul className={classes.list} role="list">
              {files.map((file) => (
                <FileRow
                  key={file.path}
                  file={file}
                  ownStep={ownPaths.has(file.path)}
                  stepButton={(i) => (
                    <StepButton
                      aen={stepNumber(steps[i].position)}
                      centre={centre}
                      onSelectStep={onSelectStep}
                    />
                  )}
                  linesShown={isShown(file.path)}
                  onToggleLines={() =>
                    setShown((current) => ({
                      ...current,
                      [shownKey(file.path)]: !isShown(file.path),
                    }))
                  }
                />
              ))}
            </ul>
          )}
        </Stack>
      </Stack>
    </Paper>
  );
}

interface FileRowProps {
  file: FileState;
  ownStep: boolean; // the selected step shows, edits or names this file
  stepButton: (index: number) => ReactNode;
  linesShown: boolean;
  onToggleLines: () => void;
}

function dimmedText(text: string) {
  return (
    <Text size="sm" c="dimmed">
      {text}
    </Text>
  );
}

/** Where a file's label comes from, with the steps to check it. */
function FileSource({
  file,
  stepButton,
}: Pick<FileRowProps, "file" | "stepButton">) {
  const editedAfter = (editedAt: number | null) =>
    editedAt !== null && (
      <>
        {dimmedText("then edited by")}
        {stepButton(editedAt)}
      </>
    );

  switch (file.origin) {
    case "unknown":
      return (
        <>
          {dimmedText(UNKNOWN_WORDS[file.reason])}
          {stepButton(file.changedAt)}
          {editedAfter(file.editedAt)}
        </>
      );
    case "recorded":
    case "reconstructed": {
      // Joined views name the first and the last step that printed them.
      const first = file.shownAt[0];
      const last = file.shownAt[file.shownAt.length - 1];
      return (
        <>
          {first === last ? (
            <>
              {dimmedText("Printed by")}
              {stepButton(first)}
            </>
          ) : (
            <>
              {dimmedText("Printed between")}
              {stepButton(first)}
              {dimmedText("and")}
              {stepButton(last)}
            </>
          )}
          {file.origin === "reconstructed" && editedAfter(file.editedAt)}
        </>
      );
    }
  }
}

function FileRow({
  file,
  ownStep,
  stepButton,
  linesShown,
  onToggleLines,
}: FileRowProps) {
  const linesId = useId();
  const { icon: Icon, word } = ORIGINS[file.origin];

  return (
    <li className={classes.file}>
      {/* 4 px inside the header, 12 px before the lines, as a flag is grouped
          (§2 Gestalt: space inside a group is smaller than between groups). */}
      <Stack gap="sm">
        <Stack gap="xxs">
          <Group
            gap="sm"
            wrap="nowrap"
            align="flex-start"
            justify="space-between"
          >
            <Text size="sm" ff="monospace" style={WRAP}>
              {file.path}
            </Text>
            <Group gap="xxs" wrap="nowrap" style={{ flexShrink: 0 }}>
              <Icon {...ICON} aria-hidden />
              <Text size="sm" fw={WEIGHT.medium}>
                {word}
              </Text>
            </Group>
          </Group>

          {/* Where the label comes from (§2 visibility of system status). The rows never
              move while stepping, so the step's own file says so in words (decision 3). */}
          <Group gap="xs" wrap="wrap">
            {ownStep && (
              <Text size="sm" fw={WEIGHT.medium}>
                This step ·
              </Text>
            )}
            <FileSource file={file} stepButton={stepButton} />
          </Group>
        </Stack>

        {file.origin !== "unknown" && (
          <>
            <Group gap="sm">
              <DisclosureButton
                open={linesShown}
                controls={linesId}
                onToggle={onToggleLines}
              >
                {linesShown ? "Hide lines" : "Show lines"}
              </DisclosureButton>
              <Figure dimmed>
                {file.lines.size} of {plural(file.total, "line")} known
              </Figure>
            </Group>
            <div id={linesId} hidden={!linesShown}>
              {linesShown && <FileLines path={file.path} file={file} />}
            </div>
          </>
        )}
      </Stack>
    </li>
  );
}

// The known lines in order, with a row for every run of lines the log never printed, so a
// gap is never mistaken for missing code (§3 honesty).
function FileLines({ path, file }: { path: string; file: KnownLines }) {
  return (
    // Scrolls on its own, and takes the focus so the keyboard can scroll it (§1 keyboard).
    <div className={classes.lines} tabIndex={0} aria-label={`Lines of ${path}`}>
      <Code {...CODE_PROPS}>
        {getLineRows(file).map((row) =>
          row.type === "gap" ? (
            <span key={`gap-${row.start}`} className={classes.gap}>
              {row.start === row.end
                ? `Line ${row.start} not shown`
                : `Lines ${row.start}–${row.end} not shown`}
            </span>
          ) : (
            <CodeRow
              key={row.number}
              marker={<span className={classes.number}>{row.number}</span>}
              text={row.text}
              style={{ gap: "var(--mantine-spacing-sm)" }}
            />
          ),
        )}
      </Code>
    </div>
  );
}
