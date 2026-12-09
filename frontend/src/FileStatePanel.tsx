import { useId, useMemo, useState } from "react";
import {
  Button,
  Code,
  Group,
  Paper,
  Stack,
  Text,
  useMantineTheme,
} from "@mantine/core";
import {
  IconFileCheck,
  IconFilePencil,
  IconFileUnknown,
  type TablerIcon,
} from "@tabler/icons-react";
import type { Step } from "./api";
import { DisclosureButton } from "./AenContent";
import { CODE_PROPS, CodeRow } from "./CodeLines";
import { Figure } from "./Figure";
import {
  getFileEvents,
  getFilesAt,
  type FileOrigin,
  type FileState,
} from "./fileState";
import { foldedProps, PANEL_ICONS, PanelToggle } from "./PanelToggle";
import { plural } from "./text";
import { ICON, TABULAR, WEIGHT, WRAP } from "./theme";
import classes from "./FileStatePanel.module.css";

// Each label has an icon and a word, never colour alone (§1). No colour at all: colour shows
// a step's result, and a label says how much the log tells, not whether anything failed.
const ORIGINS: Record<FileOrigin, { icon: TablerIcon; word: string }> = {
  recorded: { icon: IconFileCheck, word: "Recorded" },
  reconstructed: { icon: IconFilePencil, word: "Reconstructed" },
  unknown: { icon: IconFileUnknown, word: "Unknown" },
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
  // The step's own file shows its lines; the others on request (§2 overview first).
  const ownPaths = new Set(
    (events[index] ?? []).flatMap((e) => (e.path === null ? [] : [e.path])),
  );
  const [shown, setShown] = useState<Record<string, boolean>>({});

  return (
    <Paper withBorder radius="lg" p="md" bg={theme.other.surface}>
      <Stack gap="sm">
        <Group justify="space-between" gap="xs">
          {/* A heading, so screen readers can jump to the files (§1 semantics). */}
          <Text component="h2" size="sm" c="dimmed" fw={WEIGHT.regular} m={0}>
            {index < 0 ? "Files" : `Files after step ${centre}`}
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
              {index < 0
                ? "The task comes before any step, so no file is shown yet"
                : "No step up to here has shown a file"}
            </Text>
          ) : (
            <ul className={classes.list} role="list">
              {files.map((file) => (
                <FileRow
                  key={file.path}
                  file={file}
                  linesShown={shown[file.path] ?? ownPaths.has(file.path)}
                  onToggleLines={() =>
                    setShown((current) => ({
                      ...current,
                      [file.path]: !(
                        current[file.path] ?? ownPaths.has(file.path)
                      ),
                    }))
                  }
                  onSelectStep={onSelectStep}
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
  linesShown: boolean;
  onToggleLines: () => void;
  onSelectStep: (centre: number) => void;
}

function FileRow({
  file,
  linesShown,
  onToggleLines,
  onSelectStep,
}: FileRowProps) {
  const linesId = useId();
  const { icon: Icon, word } = ORIGINS[file.origin];
  // A step's AEN is its index + 1, and that is also the number people read (aens.ts).
  const stepButton = (index: number) => (
    <Button
      size="xs"
      variant="default"
      style={TABULAR}
      onClick={() => onSelectStep(index + 1)}
    >
      Step {index + 1}
    </Button>
  );

  return (
    <li className={classes.file}>
      <Stack gap="xs">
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

        {/* Where the label comes from, with the steps to check it (§2 visibility of
            system status). The buttons are the flags' step buttons (§2 consistency). */}
        <Group gap="xs" wrap="wrap">
          <Text size="sm" c="dimmed">
            {explain(file)}
          </Text>
          {file.origin === "unknown" && file.changedAt !== null
            ? stepButton(file.changedAt)
            : stepButton(file.shownAt)}
          {file.origin === "reconstructed" &&
            file.changedAt !== null &&
            file.changedAt !== file.shownAt && (
              <>
                <Text size="sm" c="dimmed">
                  last edit
                </Text>
                {stepButton(file.changedAt)}
              </>
            )}
        </Group>

        {file.origin !== "unknown" && file.total !== null && (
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
              {linesShown && <FileLines file={file} />}
            </div>
          </>
        )}
      </Stack>
    </li>
  );
}

function explain(file: FileState): string {
  if (file.origin === "recorded") return "As printed by";
  if (file.origin === "reconstructed")
    return "Edits replayed on the view printed by";
  return file.unknownReason === "edit-result"
    ? "Not recorded whether the edit was applied in"
    : "May have been changed by a command in";
}

// The known lines in order, with a row for every run of lines the log never printed, so a
// gap is never mistaken for missing code (§3 honesty).
function FileLines({ file }: { file: FileState }) {
  const numbers = [...file.lines.keys()].sort((a, b) => a - b);
  const total = file.total ?? 0;
  const rows: { start: number; end: number; text?: string }[] = [];
  let next = 1;
  for (const n of numbers) {
    if (n > next) rows.push({ start: next, end: n - 1 });
    rows.push({ start: n, end: n, text: file.lines.get(n) });
    next = n + 1;
  }
  if (next <= total) rows.push({ start: next, end: total });

  return (
    // Scrolls on its own, and takes the focus so the keyboard can scroll it (§1 keyboard).
    <div
      className={classes.lines}
      tabIndex={0}
      aria-label={`Lines of ${file.path}`}
    >
      <Code {...CODE_PROPS}>
        {rows.map((row) =>
          row.text === undefined ? (
            <span key={row.start} className={classes.gap}>
              {row.start === row.end
                ? `Line ${row.start} not shown`
                : `Lines ${row.start}–${row.end} not shown`}
            </span>
          ) : (
            <CodeRow
              key={row.start}
              marker={<span className={classes.number}>{row.start}</span>}
              text={row.text}
              style={{ gap: "var(--mantine-spacing-sm)" }}
            />
          ),
        )}
      </Code>
    </div>
  );
}
