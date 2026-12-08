import { useId, useRef, useState } from "react";
import {
  Anchor,
  Box,
  Button,
  Divider,
  Group,
  Paper,
  Stack,
  Text,
  useMantineTheme,
  VisuallyHidden,
} from "@mantine/core";
import { IconHelpCircle } from "@tabler/icons-react";
import { Link } from "react-router";
import { refreshRunOutcome, type PatchFile, type RunOutcome } from "./api";
import { ArtifactText, RecordedText } from "./ArtifactText";
import { ErrorMessage } from "./ErrorMessage";
import { useRememberedOpen, type LoadState } from "./hooks";
import { useReturnState } from "./loginReturn";
import { useLoginState } from "./loginStore";
import { foldedProps, PANEL_ICONS, PanelToggle } from "./PanelToggle";
import { ROUTES } from "./routes";
import { RunResultLabel } from "./RunTableParts";
import { StatusLine } from "./StatusLine";
import { NUMBER_FORMAT, RUN_SOURCES } from "./text";
import {
  HAIRLINE_INK,
  MUTED_ICON,
  SECONDARY_BUTTON,
  TABULAR,
  WEIGHT,
  WRAP,
} from "./theme";

const stopReasons = new Map([
  ["submitted", "Submitted"],
  [
    "submitted (exit_context)",
    "Submitted automatically after the run got too long",
  ],
  ["exit_context", "The run was cut off because its history got too long"],
  ["early_exit", "The run stopped early"],
]);

function LegacyEvaluation({
  runId,
  reload,
  keepFocus,
}: {
  runId: number;
  reload: () => void;
  keepFocus: () => void;
}) {
  const login = useLoginState();
  const returnState = useReturnState();
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  async function load() {
    keepFocus();
    setStatus("loading");
    try {
      await refreshRunOutcome(runId);
      reload();
    } catch {
      setStatus("error");
    }
  }
  if (login === "logged-out")
    return (
      <Anchor component={Link} to={ROUTES.login} state={returnState}>
        Log in to load the evaluation
      </Anchor>
    );
  if (status === "error")
    return (
      <ErrorMessage onRetry={load}>
        Couldn’t load the evaluation for this import.
      </ErrorMessage>
    );
  return (
    // A secondary button, as compact as the toggle beside it, so an older import's line is
    // as tall as a newer one's and the result stays the loudest thing on it (§2 visual
    // hierarchy).
    <Button
      {...SECONDARY_BUTTON}
      loading={status === "loading"}
      disabled={login === "checking"}
      onClick={load}
    >
      Load evaluation
    </Button>
  );
}

// The hidden tests in a few words, for the compact line: the counts, or why there are none.
function describeHiddenTests(outcome: RunOutcome): string | null {
  const { evaluation } = outcome;
  if (!evaluation)
    return outcome.artifacts.eval_log.status === "empty"
      ? "The evaluation log is empty"
      : "Evaluation log unavailable";
  const counts = evaluation.counts;
  if (!counts)
    return evaluation.parsed ? null : "Couldn’t read the test results";
  return (
    (["failed", "passed", "errors", "skipped"] as const)
      .filter((key) => counts[key] > 0)
      .map(
        (key) =>
          `${counts[key]} ${key === "errors" && counts.errors === 1 ? "error" : key}`,
      )
      .join(", ") || "No tests reported"
  );
}

// How far the counts can be trusted, in a few muted words after them on the compact line, so
// the counts alone don't mislead (§3 honesty). The details say it in full.
function describeCountsCaveat(outcome: RunOutcome): string | null {
  const { evaluation } = outcome;
  if (!evaluation?.counts) return null;
  const caveats = [
    !evaluation.complete && "log incomplete",
    !evaluation.counts_from_summary && "counted from listed tests",
  ].filter(Boolean);
  return caveats.length ? caveats.join(" · ") : null;
}

// The hidden tests' details: how far the counts can be trusted, and the failing tests with
// their log lines. The raw log is offered when the log couldn't be read, or when the counts
// report failures that no listed test names (a unittest summary, for example).
function HiddenTests({ outcome }: { outcome: RunOutcome }) {
  const pageLines = useRef([1]);
  const { evaluation, run_id: runId } = outcome;
  if (!evaluation) return null;
  const counts = evaluation.counts;
  const failing = evaluation.parsed
    ? evaluation.tests.filter(
        (test) => test.status === "FAILED" || test.status === "ERROR",
      )
    : [];
  const offerRawLog =
    !evaluation.parsed ||
    (failing.length === 0 && !!counts && counts.failed + counts.errors > 0);
  const listedOnly = !!counts && !evaluation.counts_from_summary;
  if (!listedOnly && evaluation.complete && !failing.length && !offerRawLog)
    return null;
  return (
    <Stack gap="xs">
      {/* A heading like the final patch's, so the two groups read apart (§2 Gestalt) and
          screen readers can jump to either (§1 semantics). */}
      <SubHeading>Hidden tests</SubHeading>
      {listedOnly && <Text size="sm">Counts from listed tests only</Text>}
      {!evaluation.complete && (
        <Text size="sm">The log is incomplete; results may be missing</Text>
      )}
      {failing.map((test) => (
        <ArtifactText
          key={test.id}
          label={test.id}
          runId={runId}
          name="eval_log"
          line={test.log_line}
          pageLines={pageLines.current}
        />
      ))}
      {offerRawLog && (
        <ArtifactText
          runId={runId}
          name="eval_log"
          label="Open raw evaluation log"
        />
      )}
    </Stack>
  );
}

// A heading inside the details, in the size of their text: the weight marks it, so it
// stays quieter than the run's title and no louder than the Flags panel's heading (§2 visual
// hierarchy).
function SubHeading({ children }: { children: string }) {
  return (
    <Text component="h3" size="sm" fw={WEIGHT.medium} m={0}>
      {children}
    </Text>
  );
}

function FileHunks({ file }: { file: PatchFile }) {
  return (
    <Stack gap="xs">
      <Text size="sm" fw={WEIGHT.medium} ff="monospace" style={WRAP}>
        {file.path}
      </Text>
      {file.hunks.map((hunk) => (
        <details key={hunk.index}>
          <summary>
            <Text span size="sm" style={TABULAR}>
              Hunk {hunk.index + 1} ·{" "}
              {hunk.old_start === 0
                ? `New file, line ${hunk.new_start}`
                : `Old line ${hunk.old_start}, new line ${hunk.new_start}`}
            </Text>
          </summary>
          <RecordedText>{hunk.text}</RecordedText>
        </details>
      ))}
    </Stack>
  );
}

// Files further apart than the lines of one file, so each file reads as one group (§2
// Gestalt grouping).
function FileList({ files }: { files: PatchFile[] }) {
  return (
    <Stack gap="md">
      {files.map((file) => (
        <FileHunks key={file.path} file={file} />
      ))}
    </Stack>
  );
}

function FinalPatch({ outcome }: { outcome: RunOutcome }) {
  const { patch, artifacts } = outcome;
  const scratch = patch?.files?.filter((file) => file.scratch) ?? [];
  const projectFiles = patch?.files?.filter((file) => !file.scratch) ?? [];
  return (
    <Stack gap="xs">
      <SubHeading>Final patch</SubHeading>
      {artifacts.final_patch.status === "truncated" && (
        <Text size="sm">The final patch was cut short</Text>
      )}
      {artifacts.final_patch.status === "empty" ? (
        <Text size="sm">The final patch is empty</Text>
      ) : !patch ? (
        <Text size="sm">Not reported</Text>
      ) : patch.unparsed ? (
        <ArtifactText
          runId={outcome.run_id}
          name="final_patch"
          label="Open raw final patch"
        />
      ) : projectFiles.length === 0 && scratch.length > 0 ? (
        // Said, so the heading never stands over nothing (every state has its own text).
        <Text size="sm">Only scratch files</Text>
      ) : (
        <FileList files={projectFiles} />
      )}
      {scratch.length > 0 && (
        <>
          <Text component="h4" size="sm" c="dimmed" m={0}>
            Also added (scratch files)
          </Text>
          <FileList files={scratch} />
        </>
      )}
    </Stack>
  );
}

// Whether the source judged the run, in words, with its icon: Failed or Solved, or a
// question mark for an unscored session.
function Judgement({ outcome }: { outcome: RunOutcome }) {
  const { judgement } = outcome;
  const hiddenTests = judgement.basis === "hidden_tests";
  return (
    <Group gap="xs" wrap="nowrap">
      {hiddenTests || judgement.score !== null ? (
        <RunResultLabel solved={judgement.solved} />
      ) : (
        <IconHelpCircle {...MUTED_ICON} aria-hidden />
      )}
      {/* The basis is muted, so the line reads result, then counts, then how they were
          judged (§2 visual hierarchy). */}
      {hiddenTests ? (
        <Text c="dimmed">Hidden tests</Text>
      ) : (
        <Text style={TABULAR}>
          {judgement.score === null
            ? "Unscored"
            : // In the reader's own number format, as the run library's scores.
              `AI score: ${NUMBER_FORMAT.format(judgement.score)}`}
        </Text>
      )}
    </Group>
  );
}

function isLegacy(outcome: RunOutcome) {
  return (
    outcome.artifacts.eval_log.status === "not_fetched" ||
    outcome.artifacts.final_patch.status === "not_fetched"
  );
}

// The compact line, always in view: the judgement, then the hidden tests' counts or why
// there are none, or what loads the evaluation of an older import. Each part is an item of
// one wrapping row, so the outcome summary's headline (C3) can join it as another item.
function EvaluationLine({
  state,
  reload,
  keepFocus,
}: {
  state: LoadState<RunOutcome>;
  reload: () => void;
  keepFocus: () => void;
}) {
  const outcome = state.data;
  if (state.status === "loading")
    return <StatusLine>Loading evaluation …</StatusLine>;
  if (state.status === "error" || !outcome?.judgement)
    return (
      <ErrorMessage
        onRetry={() => {
          keepFocus();
          reload();
        }}
      >
        Couldn’t load the run evaluation.
      </ErrorMessage>
    );
  const hiddenTests =
    outcome.judgement.basis === "hidden_tests" && !isLegacy(outcome);
  const tests = hiddenTests ? describeHiddenTests(outcome) : null;
  const caveat = hiddenTests ? describeCountsCaveat(outcome) : null;
  return (
    <>
      <Judgement outcome={outcome} />
      {tests && (
        <Text style={TABULAR}>
          {tests}
          {caveat && (
            <Text span c="dimmed">
              {" · "}
              {caveat}
            </Text>
          )}
        </Text>
      )}
      {isLegacy(outcome) && (
        <LegacyEvaluation
          runId={outcome.run_id}
          reload={reload}
          keepFocus={keepFocus}
        />
      )}
    </>
  );
}

// The details, on demand: the source, the stop reason, the failing tests and the final
// patch.
function EvaluationDetails({ outcome }: { outcome: RunOutcome }) {
  return (
    <>
      <Text size="sm">Source: {RUN_SOURCES[outcome.source].label}</Text>
      <Text size="sm" style={WRAP}>
        Stop reason:{" "}
        {outcome.exit_status?.trim()
          ? (stopReasons.get(outcome.exit_status) ?? outcome.exit_status)
          : "Not reported"}
      </Text>
      {!isLegacy(outcome) && (
        <>
          {outcome.judgement.basis === "hidden_tests" && (
            <HiddenTests outcome={outcome} />
          )}
          {/* The app's hairline, not Mantine's cool grey. */}
          <Divider color={HAIRLINE_INK} />
          <FinalPatch outcome={outcome} />
        </>
      )}
    </>
  );
}

// A compact line with the details closed by default, so the AENs and the timeline under
// this section stay on the first screen, on a phone too (§2 overview first, details on
// demand). The details' toggle is the same button as "Hide flags" (§2 consistency), and
// the choice is kept.
export function RunEvaluation({
  state,
  reload,
}: {
  state: LoadState<RunOutcome>;
  reload: () => void;
}) {
  const theme = useMantineTheme();
  const details = useRememberedOpen("evaluation", false);
  const detailsId = useId();
  const lineRef = useRef<HTMLDivElement>(null);
  const outcome = state.data;
  // "Load evaluation" and Try again give way to a status line while they load. A focus
  // on either moves to the line first, which stays, so it doesn't drop to the page (§1
  // keyboard).
  function keepFocus() {
    if (lineRef.current?.contains(document.activeElement))
      lineRef.current.focus();
  }
  return (
    <Paper
      component="section"
      aria-label="Evaluation"
      aria-busy={state.status === "loading"}
      // The same surface, corners and gaps as the Flags and Overview panels (§2
      // consistency with standards).
      withBorder
      radius="lg"
      p="md"
      bg={theme.other.surface}
    >
      <Stack gap="sm">
        <Group justify="space-between" gap="xs" wrap="nowrap">
          {/* A heading, so screen readers can jump here (§1 semantics). The toggle's
              words name the section for everyone else. */}
          {/* Focusable from code only, with Mantine's focus ring (keepFocus). */}
          <Group
            ref={lineRef}
            tabIndex={-1}
            className="mantine-focus-auto"
            gap="sm"
            miw={0}
            style={{ rowGap: 0 }}
          >
            <VisuallyHidden component="h2">Evaluation</VisuallyHidden>
            <EvaluationLine
              state={state}
              reload={reload}
              keepFocus={keepFocus}
            />
          </Group>
          {/* The line wraps first, so the button keeps its words whole. */}
          <Box style={{ flexShrink: 0 }}>
            <PanelToggle
              open={details.open}
              onToggle={details.toggle}
              controls={detailsId}
              label={{ hide: "Hide evaluation", show: "Show evaluation" }}
              icon={PANEL_ICONS.below}
              withLabel
            />
          </Box>
        </Group>
        <Stack id={detailsId} gap="xs" {...foldedProps(details.open)}>
          {outcome?.judgement && state.status !== "error" && (
            <EvaluationDetails outcome={outcome} />
          )}
        </Stack>
      </Stack>
    </Paper>
  );
}
