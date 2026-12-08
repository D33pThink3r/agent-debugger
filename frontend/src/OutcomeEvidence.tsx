// The outcome summary (C3): its headline on the Evaluation section's compact line, and its
// evidence list in the details, each line with buttons to what it cites.
import { useContext } from "react";
import { Button, Divider, Group, Stack, Text } from "@mantine/core";
import {
  IconFileOff,
  IconGitCompare,
  IconTestPipe,
  type Icon,
} from "@tabler/icons-react";
import type { OutcomeSummary, SummaryCategory } from "./api";
import { breakAtSeparators } from "./ArtifactText";
import { EvaluationContext, StepButtons, SubHeading } from "./PatchHunks";
import {
  HAIRLINE,
  HAIRLINE_INK,
  ICON_AT_FIRST_LINE,
  MUTED_ICON,
  WRAP,
} from "./theme";
import classes from "./OutcomeEvidence.module.css";

// An icon per kind of finding, always beside the headline's words (§2 icons with a label):
// a patch that changes no code, a change placed apart from the reference fix, or tests.
const CATEGORY_ICONS: Record<Exclude<SummaryCategory, "solved">, Icon> = {
  no_code_change: IconFileOff,
  other_files: IconGitCompare,
  other_region: IconGitCompare,
  kept_test_broke: IconTestPipe,
  target_test_failing: IconTestPipe,
};

// The headline of a certain rule, for the compact line. A solved run has none: the
// judgement beside it already says "Solved" and the counts say all passed.
export function summaryHeadline(summary: OutcomeSummary | null | undefined) {
  const category = summary?.category;
  const headline = summary?.headline?.trim();
  if (!category || category === "solved" || !headline) return null;
  return { headline, icon: CATEGORY_ICONS[category] ?? IconGitCompare };
}

// On a phone the headline keeps to two lines, so the timeline stays on the first screen;
// the evidence list repeats it in full there (OutcomeEvidence.module.css).
export function SummaryHeadline({
  summary,
}: {
  summary: OutcomeSummary | null | undefined;
}) {
  const shown = summaryHeadline(summary);
  if (!shown) return null;
  const { headline, icon: CategoryIcon } = shown;
  return (
    <Group gap="xs" wrap="nowrap" align="flex-start" miw={0}>
      <CategoryIcon {...MUTED_ICON} style={ICON_AT_FIRST_LINE} aria-hidden />
      {/* Paths and test ids break after their separators, not inside a word
        (evaluation decision 3). */}
      <Text className={classes.headline} style={WRAP}>
        {breakAtSeparators(headline)}
      </Text>
    </Group>
  );
}

// What the outcome cites, one line each, in the backend's order: failed target tests, the
// hunks with their matching edits, the reference files the run didn't change, the failure
// flags, a cut-off run and the scratch files. Each line's buttons select its steps, open
// its hunk or open its test's log line, so every claim can be checked on the page.
export function EvidenceList({
  summary,
}: {
  summary: OutcomeSummary | null | undefined;
}) {
  const { hunkId, testId, revealHunk, revealTest } =
    useContext(EvaluationContext);
  const evidence = summary?.evidence ?? [];
  const headline = summaryHeadline(summary)?.headline;
  if (!evidence.length && !headline) return null;
  // Without evidence lines, the section is only the phone's full headline, so on a wider
  // screen no heading stands over nothing.
  return (
    <Stack
      gap="xs"
      className={evidence.length ? undefined : classes.fullHeadline}
    >
      <SubHeading>Evidence</SubHeading>
      {headline && (
        <Text size="sm" className={classes.fullHeadline} style={WRAP}>
          {breakAtSeparators(headline)}
        </Text>
      )}
      {evidence.length > 0 && (
        <>
          {/* A hairline between lines, as between the flags on a step, so each line and its
            buttons read as one (§2 Gestalt: a line, not spacing alone). */}
          <Stack
            component="ul"
            role="list"
            aria-label="Evidence"
            gap={0}
            m={0}
            p={0}
            style={{ listStyle: "none" }}
          >
            {evidence.map((line, index) => {
              const hunk = line.hunk;
              const hunkTarget = hunk
                ? hunkId(hunk.path, hunk.index)
                : undefined;
              const testTarget = line.test ? testId(line.test) : undefined;
              return (
                // A line's words sit closer to their buttons than to the next line, and the
                // first line as close to the heading as the heading's gap (§2 Gestalt).
                <Stack
                  component="li"
                  key={index}
                  gap="xxs"
                  pt={index ? "xs" : 0}
                  pb="xs"
                  style={index ? { borderTop: HAIRLINE } : undefined}
                >
                  <Text size="sm" style={WRAP}>
                    {breakAtSeparators(line.text)}
                  </Text>
                  {(line.steps.length > 0 || hunkTarget || testTarget) && (
                    <Group gap="xs">
                      <StepButtons positions={line.steps} />
                      {hunk && hunkTarget && (
                        <Button
                          size="xs"
                          variant="default"
                          onClick={() => revealHunk(hunk)}
                        >
                          Show hunk {hunk.index + 1}
                        </Button>
                      )}
                      {line.test && testTarget && (
                        <Button
                          size="xs"
                          variant="default"
                          onClick={() => revealTest(line.test!)}
                        >
                          Show log line
                        </Button>
                      )}
                    </Group>
                  )}
                </Stack>
              );
            })}
          </Stack>
        </>
      )}
      {/* Set apart from the source and stop reason below (§2 Gestalt: a line, not spacing
          alone), in the app's hairline. */}
      <Divider color={HAIRLINE_INK} />
    </Stack>
  );
}
