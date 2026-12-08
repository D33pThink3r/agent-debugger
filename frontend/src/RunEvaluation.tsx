import { useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Anchor,
  Box,
  Button,
  Divider,
  Group,
  Paper,
  Stack,
  Tabs,
  Text,
  useMantineTheme,
  VisuallyHidden,
} from "@mantine/core";
import { IconHelpCircle } from "@tabler/icons-react";
import { Link } from "react-router";
import {
  refreshRunOutcome,
  type Evaluation,
  type PatchFile,
  type ReferenceFix,
  type RunOutcome,
} from "./api";
import { ArtifactText, breakAtSeparators } from "./ArtifactText";
import { ErrorMessage } from "./ErrorMessage";
import { useRememberedOpen, type LoadState } from "./hooks";
import { useReturnState } from "./loginReturn";
import { useLoginState } from "./loginStore";
import { EvidenceList, SummaryHeadline } from "./OutcomeEvidence";
import { foldedProps, PANEL_ICONS, PanelToggle } from "./PanelToggle";
import {
  EvaluationContext,
  FileList,
  SubHeading,
  type EvaluationActions,
} from "./PatchHunks";
import { ReferenceFixPanel } from "./ReferenceFix";
import { ROUTES } from "./routes";
import { RunResultLabel } from "./RunTableParts";
import { StatusLine } from "./StatusLine";
import { NUMBER_FORMAT, RUN_SOURCES } from "./text";
import {
  HAIRLINE_INK,
  MUTED_ICON,
  SECONDARY_BUTTON,
  TABULAR,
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

// The tests that failed or errored, in the log's order. The evidence list opens their log
// lines by their place here (testId in RunEvaluation).
function failingTests(evaluation: Evaluation | null) {
  return evaluation?.parsed
    ? evaluation.tests.filter(
        (test) => test.status === "FAILED" || test.status === "ERROR",
      )
    : [];
}

// A label over a short list of test ids, under the muted "Target tests" heading. Each id
// breaks only after its separators, as the failing tests' ids do (evaluation decision 3).
function TestIds({ label, ids }: { label: string; ids: string[] }) {
  const labelId = useId();
  return (
    <Stack gap="xxs">
      {/* Muted, as the section's other labels ("Matching edit:", "Rejected attempts:"), so
        the ids carry the ink. */}
      <Text id={labelId} size="sm" c="dimmed">
        {label}
      </Text>
      <Stack
        component="ul"
        role="list"
        aria-labelledby={labelId}
        gap="xxs"
        m={0}
        p={0}
        style={{ listStyle: "none" }}
      >
        {ids.map((id) => (
          <Text component="li" key={id} size="sm" ff="monospace" style={WRAP}>
            {breakAtSeparators(id)}
          </Text>
        ))}
      </Stack>
    </Stack>
  );
}

// The reference fix's target tests by their result in the log, and the kept tests that
// broke. Kept tests that are unknown (the list was cut short) are said to be unknown, never
// that none broke (plan §1: missing data is named).
function hasReferenceTests(reference: ReferenceFix) {
  return (
    reference.target_tests.length > 0 ||
    reference.kept_failed.length > 0 ||
    reference.kept_tests_count !== 0
  );
}

function ReferenceTests({ reference }: { reference: ReferenceFix }) {
  const { target_results: results, kept_failed: broke } = reference;
  const keptCount = reference.kept_tests_count;
  return (
    <Stack gap="xs">
      {reference.target_tests.length > 0 && (
        <Text component="h4" size="sm" c="dimmed" m={0}>
          Target tests
        </Text>
      )}
      {results.failed.length > 0 && (
        <TestIds label="Failed" ids={results.failed} />
      )}
      {results.passed.length > 0 && (
        <TestIds label="Passed" ids={results.passed} />
      )}
      {results.not_reported.length > 0 && (
        <TestIds label="Not reported or skipped" ids={results.not_reported} />
      )}
      {/* Its own heading, so the kept tests aren't read as target tests (§1 semantics). */}
      {(broke.length > 0 || keptCount !== 0) && (
        <Text component="h4" size="sm" c="dimmed" m={0}>
          Kept tests
        </Text>
      )}
      {broke.length > 0 ? (
        <TestIds label="Tests that broke" ids={broke} />
      ) : keptCount === null ? (
        <Text size="sm">
          The kept tests are unknown, so it isn’t known whether any broke
        </Text>
      ) : (
        keptCount > 0 && (
          <Text size="sm" style={TABULAR}>
            No kept test failed in the log ({keptCount} kept{" "}
            {keptCount === 1 ? "test" : "tests"})
          </Text>
        )
      )}
    </Stack>
  );
}

// The hidden tests' details: how far the counts can be trusted, and the failing tests with
// their log lines. The raw log is offered when the log couldn't be read, or when the counts
// report failures that no listed test names (a unittest summary, for example). With a
// reference fix, its target tests and the kept tests that broke follow.
function HiddenTests({ outcome }: { outcome: RunOutcome }) {
  const { testId } = useContext(EvaluationContext);
  const pageLines = useRef([1]);
  const { evaluation, run_id: runId } = outcome;
  if (!evaluation) return null;
  const counts = evaluation.counts;
  const failing = failingTests(evaluation);
  const offerRawLog =
    !evaluation.parsed ||
    (failing.length === 0 && !!counts && counts.failed + counts.errors > 0);
  const listedOnly = !!counts && !evaluation.counts_from_summary;
  const reference =
    evaluation.parsed && outcome.reference?.found ? outcome.reference : null;
  const withReferenceTests = !!reference && hasReferenceTests(reference);
  if (
    !listedOnly &&
    evaluation.complete &&
    !failing.length &&
    !offerRawLog &&
    !withReferenceTests
  )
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
      {failing.map((test, index) => (
        <ArtifactText
          key={`${index}-${test.id}`}
          // Only a test's first listing takes the id, so a test listed twice can't
          // repeat it.
          id={
            failing.findIndex((other) => other.id === test.id) === index
              ? testId(test.id)
              : undefined
          }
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
      {reference && withReferenceTests && (
        <ReferenceTests reference={reference} />
      )}
    </Stack>
  );
}

// Under its tab, the heading is for screen readers only: the tab shows the same words.
function FinalPatch({
  outcome,
  inTab,
}: {
  outcome: RunOutcome;
  inTab: boolean;
}) {
  const { patch, artifacts } = outcome;
  const scratch = patch?.files?.filter((file) => file.scratch) ?? [];
  const projectFiles = patch?.files?.filter((file) => !file.scratch) ?? [];
  const heading = <SubHeading>Final patch</SubHeading>;
  return (
    <Stack gap="xs">
      {inTab ? <VisuallyHidden>{heading}</VisuallyHidden> : heading}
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
        <FileList files={projectFiles} anchored />
      )}
      {scratch.length > 0 && (
        <>
          <Text component="h4" size="sm" c="dimmed" m={0}>
            Also added (scratch files)
          </Text>
          <FileList files={scratch} anchored />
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
      {/* Last, so the result and the counts are read first (§2 visual hierarchy). Start
          here stays in the flag row above (B2), not repeated here. */}
      <SummaryHeadline summary={outcome.summary} />
    </>
  );
}

// The tabs of the patches. The reference fix's is offered for every run judged by hidden
// tests, so its absence is said ("Reference fix unavailable"); a SWE-chat session has no
// reference fix, so no tab.
type PatchTab = "final" | "reference";

// The details, on demand: the evidence first, then the source, the stop reason, the
// failing tests and the final patch with the reference fix beside it.
function EvaluationDetails({
  outcome,
  tab,
  onTabChange,
}: {
  outcome: RunOutcome;
  tab: PatchTab;
  onTabChange: (tab: PatchTab) => void;
}) {
  const withReference = outcome.judgement.basis === "hidden_tests";
  return (
    <>
      <EvidenceList summary={outcome.summary} />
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
          {withReference ? (
            // Two views of the same question, one at a time (§2 Gestalt: one region), so
            // the final patch and the task's correct fix are compared in place.
            <Tabs
              value={tab}
              onChange={(value) =>
                onTabChange(value === "reference" ? "reference" : "final")
              }
            >
              <Tabs.List mb="sm">
                <Tabs.Tab value="final">Final patch</Tabs.Tab>
                <Tabs.Tab value="reference">Reference fix</Tabs.Tab>
              </Tabs.List>
              <Tabs.Panel value="final">
                <FinalPatch outcome={outcome} inTab />
              </Tabs.Panel>
              <Tabs.Panel value="reference">
                <VisuallyHidden>
                  <SubHeading>Reference fix</SubHeading>
                </VisuallyHidden>
                <ReferenceFixPanel outcome={outcome} />
              </Tabs.Panel>
            </Tabs>
          ) : (
            <FinalPatch outcome={outcome} inTab={false} />
          )}
        </>
      )}
    </>
  );
}

// A compact line with the details closed by default, so the AENs and the timeline under
// this section stay on the first screen, on a phone too (§2 overview first, details on
// demand). The details' toggle is the same button as "Hide flags" (§2 consistency), and
// the choice is kept.
// onSelectStep selects a step on the run page (an AEN index, as Start here selects it), for
// the buttons of the evidence list and of each hunk's edits.
export function RunEvaluation({
  state,
  reload,
  onSelectStep,
}: {
  state: LoadState<RunOutcome>;
  reload: () => void;
  onSelectStep?: (index: number) => void;
}) {
  const theme = useMantineTheme();
  const details = useRememberedOpen("evaluation", false);
  const detailsId = useId();
  const lineRef = useRef<HTMLDivElement>(null);
  const outcome = state.data;
  const [tab, setTab] = useState<PatchTab>("final");
  // The disclosure an evidence button asked for, opened and scrolled to once its tab shows.
  const [reveal, setReveal] = useState<string | null>(null);
  useEffect(() => {
    if (!reveal) return;
    setReveal(null);
    const target = document.getElementById(reveal);
    if (!(target instanceof HTMLDetailsElement)) return;
    target.open = true;
    // Instant, not smooth, so nothing moves for a reader who asked for less motion (§1).
    target.scrollIntoView?.({ block: "nearest" });
    // The focus follows, so a keyboard user goes on from the opened hunk or test (§1).
    target.querySelector("summary")?.focus();
  }, [reveal]);
  // The latest callback, read when a step button is pressed, so a new function from the
  // run page on every render doesn't make a new context for every hunk and button (§4 INP).
  const selectStepRef = useRef(onSelectStep);
  useEffect(() => {
    selectStepRef.current = onSelectStep;
  });
  const canSelectStep = !!onSelectStep;
  const actions = useMemo<EvaluationActions>(() => {
    // An older import shows neither the failing tests nor the final patch, so nothing
    // there can be revealed, and the evidence offers no button to them.
    // An answer without artifacts shows no details at all (the line's error state).
    const shown = !!outcome?.artifacts && !isLegacy(outcome);
    const files = (shown && outcome.patch?.files) || [];
    const failing = shown ? failingTests(outcome.evaluation) : [];
    function hunkId(path: string, index: number, file?: PatchFile) {
      const fileIndex = files.findIndex((candidate) => candidate.path === path);
      // Only the first file of a path takes ids, so a path listed twice can't repeat them.
      if (fileIndex < 0 || (file && files[fileIndex] !== file))
        return undefined;
      return files[fileIndex].hunks.some((hunk) => hunk.index === index)
        ? `${detailsId}-hunk-${fileIndex}-${index}`
        : undefined;
    }
    function testId(id: string) {
      const testIndex = failing.findIndex((test) => test.id === id);
      return testIndex >= 0 ? `${detailsId}-test-${testIndex}` : undefined;
    }
    return {
      selectStep: canSelectStep
        ? (index) => selectStepRef.current?.(index)
        : undefined,
      hunkId,
      testId,
      revealHunk(hunk) {
        setTab("final");
        setReveal(hunkId(hunk.path, hunk.index) ?? null);
      },
      revealTest(id) {
        setReveal(testId(id) ?? null);
      },
    };
  }, [outcome, detailsId, canSelectStep]);
  // "Load evaluation" and Try again give way to a status line while they load. A focus
  // on either moves to the line first, which stays, so it doesn't drop to the page (§1
  // keyboard).
  function keepFocus() {
    if (lineRef.current?.contains(document.activeElement))
      lineRef.current.focus();
  }
  return (
    <EvaluationContext.Provider value={actions}>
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
              <EvaluationDetails
                outcome={outcome}
                tab={tab}
                onTabChange={setTab}
              />
            )}
          </Stack>
        </Stack>
      </Paper>
    </EvaluationContext.Provider>
  );
}
