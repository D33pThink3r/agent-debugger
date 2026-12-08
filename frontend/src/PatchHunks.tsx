// A patch's files and hunks, for the final patch and the reference fix (C2, C3), with each
// final-patch hunk's matching edit and rejected attempts.
import { createContext, useContext, useId, type ReactNode } from "react";
import { Box, Button, Group, Stack, Text } from "@mantine/core";
import { stepNumber } from "./aens";
import type { MatchingEdit, PatchFile, RejectedAttempt } from "./api";
import { RecordedText } from "./ArtifactText";
import {
  attemptRanges,
  rangeLabel,
  stepRanges,
  type StepRange,
} from "./outcomeText";
import { TABULAR, WEIGHT, WRAP } from "./theme";

type Hunk = PatchFile["hunks"][number];

// What the Evaluation section's parts can do on the page: select a step (an AEN index, as
// RunView's Start here selects it), and open and scroll to a final-patch hunk or a failing
// test's log line. The ids are those of their disclosures.
export interface EvaluationActions {
  selectStep?: (index: number) => void;
  // With the file, only the patch's first file of that path gets ids.
  hunkId: (path: string, index: number, file?: PatchFile) => string | undefined;
  testId: (id: string) => string | undefined;
  revealHunk: (hunk: { path: string; index: number }) => void;
  revealTest: (id: string) => void;
}

export const EvaluationContext = createContext<EvaluationActions>({
  hunkId: () => undefined,
  testId: () => undefined,
  revealHunk: () => {},
  revealTest: () => {},
});

// A heading inside the details, in the size of their text: the weight marks it, so it
// stays quieter than the run's title and no louder than the Flags panel's heading (§2 visual
// hierarchy).
export function SubHeading({ children }: { children: string }) {
  return (
    <Text component="h3" size="sm" fw={WEIGHT.medium} m={0}>
      {children}
    </Text>
  );
}

// The small button of a cited step or range, as the Flags panel's evidence buttons (§2
// consistency). A range selects its first step, as Next flag goes to a finding's first
// step. Without a way to select steps, the words alone.
export function StepButton({ range }: { range: StepRange }) {
  const { selectStep } = useContext(EvaluationContext);
  const label = rangeLabel(range);
  if (!selectStep)
    return (
      <Text span size="sm" style={TABULAR}>
        {label}
      </Text>
    );
  return (
    <Button
      size="xs"
      variant="default"
      style={TABULAR}
      onClick={() => selectStep(stepNumber(range.first))}
    >
      {label}
    </Button>
  );
}

export function StepButtons({ positions }: { positions: number[] }) {
  return stepRanges(positions).map((range) => (
    <StepButton key={range.first} range={range} />
  ));
}

// One labelled row: muted words, then what they name (§2 Gestalt: a label beside its
// buttons reads as one group). The label names the group for screen readers too.
function LabelledRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <Group gap="xs" align="center" role="group" aria-label={label}>
      <Text size="sm" c="dimmed">
        {label}
      </Text>
      {children}
    </Group>
  );
}

// "Other edits to this file": the step buttons in one column and the reasons in the next,
// so every reason starts on one line (§2 Gestalt: alike things align). Each row is a subgrid of the
// list, so the rows stay list items.
const OTHER_EDITS_GRID = {
  display: "grid",
  gridTemplateColumns: "max-content minmax(0, 1fr)",
  columnGap: "var(--mantine-spacing-xs)",
  rowGap: "var(--mantine-spacing-xxs)",
  alignItems: "center",
  listStyle: "none",
} as const;
const OTHER_EDIT_ROW = {
  display: "grid",
  gridTemplateColumns: "subgrid",
  gridColumn: "1 / -1",
  alignItems: "center",
} as const;

// The latest exact match: the step whose edit wrote this hunk's text, as a lead (sorted
// first by the backend).
function latestExact(edits: MatchingEdit[]) {
  return edits[0]?.match === "exact" ? edits[0] : undefined;
}

// The hunk's matching edit in the summary line, so it reads with the hunk closed (§2
// overview first). Only for a non-scratch hunk with matching edits worked out.
function matchNote(hunk: Hunk): string | null {
  const edits = hunk.matching_edits;
  if (!edits) return null;
  const exact = latestExact(edits);
  // A no-break space, so a phone never wraps the step apart from its number.
  if (exact) return `Matching edit: Step ${stepNumber(exact.position)}`;
  return edits.length ? "No exact matching edit" : "No matching edit recorded";
}

// The edits on a final-patch hunk's file: the matching edit, the other candidates with the
// backend's reason, the attempts the editor refused, and apart from them the edits with no
// output recorded, whose outcome is unknown. A match is found by its text, so it is a lead,
// never "the step that caused the failure" (plan §1).
function HunkEdits({
  edits,
  attempts,
}: {
  edits: MatchingEdit[];
  attempts: RejectedAttempt[];
}) {
  const othersId = useId();
  const exact = latestExact(edits);
  const others = edits.filter((edit) => edit !== exact);
  const rejected = attemptRanges(attempts, "rejected");
  const noOutput = attemptRanges(attempts, "outcome_unknown");
  return (
    <Stack gap="xs">
      {exact ? (
        <LabelledRow label="Matching edit:">
          <StepButton range={{ first: exact.position, last: exact.position }} />
          <Text size="sm" c="dimmed" style={WRAP}>
            {exact.reason}
          </Text>
        </LabelledRow>
      ) : (
        <Text size="sm">
          {edits.length === 0
            ? "No matching edit recorded"
            : "No exact matching edit"}
        </Text>
      )}
      {others.length > 0 && (
        <Stack gap="xxs">
          <Text id={othersId} size="sm" c="dimmed">
            Other edits to this file
          </Text>
          {/* A grid, so every reason starts on one line whatever its button's width. */}
          <Box
            component="ul"
            role="list"
            aria-labelledby={othersId}
            m={0}
            p={0}
            style={OTHER_EDITS_GRID}
          >
            {others.map((edit) => (
              <Box component="li" key={edit.position} style={OTHER_EDIT_ROW}>
                <StepButton
                  range={{ first: edit.position, last: edit.position }}
                />
                <Text size="sm" style={WRAP}>
                  {edit.reason}
                </Text>
              </Box>
            ))}
          </Box>
        </Stack>
      )}
      {rejected.length > 0 && (
        <LabelledRow label="Rejected attempts:">
          {rejected.map((range) => (
            <StepButton key={range.first} range={range} />
          ))}
        </LabelledRow>
      )}
      {noOutput.length > 0 && (
        <LabelledRow label="No output recorded:">
          {noOutput.map((range) => (
            <StepButton key={range.first} range={range} />
          ))}
        </LabelledRow>
      )}
    </Stack>
  );
}

// A file's path, an optional note under it (where it is against the reference fix), and
// its hunks. Only the final patch's hunks are anchored, so the evidence list can reveal
// them and the reference fix's hunks of the same file don't take their ids.
export function FileHunks({
  file,
  note,
  anchored = false,
}: {
  file: PatchFile;
  note?: string;
  anchored?: boolean;
}) {
  const { hunkId } = useContext(EvaluationContext);
  return (
    <Stack gap="xs">
      {/* The path and its note belong together, so they sit closer than the hunks. */}
      <Stack gap="xxs">
        <Text size="sm" fw={WEIGHT.medium} ff="monospace" style={WRAP}>
          {file.path}
        </Text>
        {note && <Text size="sm">{note}</Text>}
      </Stack>
      {file.hunks.map((hunk) => {
        const note = matchNote(hunk);
        return (
          <details
            key={hunk.index}
            id={anchored ? hunkId(file.path, hunk.index, file) : undefined}
          >
            <summary>
              <Text span size="sm" style={TABULAR}>
                Hunk {hunk.index + 1} ·{" "}
                {hunk.old_start === 0
                  ? `New file, line ${hunk.new_start}`
                  : `Old line ${hunk.old_start}, new line ${hunk.new_start}`}
              </Text>
              {note && (
                <Text span size="sm" c="dimmed" style={TABULAR}>
                  {" · "}
                  {note}
                </Text>
              )}
            </summary>
            <Stack gap="xs" mt="xs">
              {hunk.matching_edits && (
                <HunkEdits
                  edits={hunk.matching_edits}
                  attempts={hunk.rejected_attempts ?? []}
                />
              )}
              <RecordedText>{hunk.text}</RecordedText>
            </Stack>
          </details>
        );
      })}
    </Stack>
  );
}

// Files further apart than the lines of one file, so each file reads as one group (§2
// Gestalt grouping).
export function FileList({
  files,
  anchored = false,
}: {
  files: PatchFile[];
  anchored?: boolean;
}) {
  return (
    <Stack gap="md">
      {files.map((file) => (
        <FileHunks key={file.path} file={file} anchored={anchored} />
      ))}
    </Stack>
  );
}
