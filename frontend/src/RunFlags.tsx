import {
  useEffect,
  useId,
  useImperativeHandle,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import {
  Anchor,
  Button,
  Group,
  Paper,
  Stack,
  Text,
  useMantineTheme,
} from "@mantine/core";
import {
  IconArrowBackUp,
  IconCheck,
  IconExclamationMark,
  IconFlag,
  IconRobot,
  IconX,
  type TablerIcon,
} from "@tabler/icons-react";
import { Link } from "react-router";
import {
  isNotLoggedIn,
  setFlagVerdict,
  type Flag,
  type FlagVerdict,
} from "./api";
import {
  AnalyseAgainButton,
  AnalysisSummary,
  isAnalysisBusy,
} from "./AnalysisSummary";
import { ErrorMessage } from "./ErrorMessage";
import { Figure } from "./Figure";
import {
  findingOfFlag,
  severityWords,
  type Finding,
  type Severity,
} from "./findings";
import {
  describeFlagSteps,
  describeStepNumbers,
  flagEntryId,
  flagLabel,
  isAiFlag,
} from "./flags";
import { useReturnState } from "./loginReturn";
import { useLoginState } from "./loginStore";
import { foldedProps, PANEL_ICONS, PanelToggle } from "./PanelToggle";
import { ROUTES } from "./routes";
import { StepButton } from "./StepButton";
import {
  AI_ANALYSIS,
  AI_CONCERN,
  ALSO_FOUND_BY,
  BACKEND_DOWN_HINT,
  LOG_IN,
  OFF_TRACK_HERE,
  plural,
} from "./text";
import {
  HEADING_ICON,
  ICON,
  READING_WIDTH,
  SEVERITY_COLORS,
  SEVERITY_MARK,
  WEIGHT,
  WRAP,
} from "./theme";
import type { AnalysisState } from "./useAnalysis";
import classes from "./RunFlags.module.css";

// A verdict's words: on its button, and as the flag's status once it is set.
const VERDICTS: Record<
  FlagVerdict,
  { action: string; status: string; icon: TablerIcon }
> = {
  confirmed: { action: "Confirm", status: "Confirmed", icon: IconCheck },
  rejected: { action: "Reject", status: "Rejected", icon: IconX },
};

export interface FlagPanelHandle {
  reveal: (id: number) => void; // shows the merged flag holding this backend flag
}

interface RunFlagsProps {
  ref?: Ref<FlagPanelHandle>;
  findings: Finding[]; // the merged flags, the most-found first (findings.ts)
  status: "loading" | "ready" | "error";
  onRetry: () => void;
  onSaved: (flag: Flag) => void;
  analysis: AnalysisState;
  onOffTrack: (step: number) => void;
  centre: number; // the centre AEN's index, to mark the evidence step being read
  onSelectStep: (index: number) => void; // makes an AEN the centre
  open: boolean; // whether the flags show under the heading, or only the heading
  onToggle: () => void;
}

// The run's failure flags (#22), with the AI analysis on top (#62): what looks wrong, who found
// it, the steps it rests on, and the user's verdict. A rule's flag, an AI concern and a claim
// of the analysis about the same steps are one flag (findings.ts), so nothing shows twice.
// Overview first, details on demand (§2): a step's button moves that step to the centre,
// where its card has the details.
export function RunFlags({
  ref,
  findings,
  status,
  onRetry,
  onSaved,
  analysis,
  onOffTrack,
  centre,
  onSelectStep,
  open,
  onToggle,
}: RunFlagsProps) {
  const theme = useMantineTheme();
  const contentId = useId();
  const [reveal, setReveal] = useState<{ key: string } | null>(null);

  useImperativeHandle(
    ref,
    () => ({
      reveal(id) {
        // A flag badge on the card always shows its flag, so it opens hidden flags first.
        if (!open) onToggle();
        const finding = findingOfFlag(findings, id);
        if (finding) setReveal({ key: finding.key });
      },
    }),
    [findings, open, onToggle],
  );

  useEffect(() => {
    if (!reveal) return;
    const entry = document.getElementById(reveal.key);
    entry?.focus({ preventScroll: true });
    entry?.scrollIntoView({ block: "start" });
  }, [reveal]);

  return (
    <Paper
      withBorder
      radius="lg"
      p="md"
      bg={theme.other.surface}
      aria-busy={status === "loading" || isAnalysisBusy(analysis.view)}
    >
      <Stack gap="sm">
        <Group justify="space-between" gap="xs">
          {/* A heading, so screen readers can jump to the flags (§1 semantics). The panel's
              largest heading, 20 px, over the 18 px of the AI analysis and each flag (Demir,
              #62: §2 visual hierarchy follows the h2 > h3 order). */}
          <Text component="h2" fz="xl" fw={WEIGHT.strong} m={0}>
            Flags
          </Text>
          <Group gap="md" wrap="nowrap">
            <AnalyseAgainButton state={analysis} />
            {status === "ready" && (
              <Figure dimmed>{plural(findings.length, "flag")}</Figure>
            )}
            {/* The same button as "Hide step" beside the graph (§2 consistency): at the
                right end, icon and label, aria-expanded, and the choice kept. */}
            <PanelToggle
              open={open}
              onToggle={onToggle}
              controls={contentId}
              label={{ hide: "Hide flags", show: "Show flags" }}
              icon={PANEL_ICONS.below}
              withLabel
            />
          </Group>
        </Group>

        <Stack id={contentId} gap="sm" {...foldedProps(open)}>
          <AnalysisSummary state={analysis} onOffTrack={onOffTrack} />

          {status === "error" && (
            <ErrorMessage onRetry={onRetry} size="sm">
              The flags could not be loaded. {BACKEND_DOWN_HINT}
            </ErrorMessage>
          )}

          {findings.length > 0 && (
            <ul className={classes.list} role="list">
              {findings.map((finding) => (
                <FindingRow
                  key={finding.key}
                  finding={finding}
                  centre={centre}
                  onSelectStep={onSelectStep}
                  onSaved={onSaved}
                />
              ))}
            </ul>
          )}
        </Stack>
      </Stack>
    </Paper>
  );
}

// The severity: three exclamation marks, as many in the level's colour (yellow, orange, red)
// as sources found the flag and the rest faded, then the words, so the level never rests on
// the marks or their colour alone (§1). Beside the flag's heading (Demir, #62).
function SeverityMarks({ severity }: { severity: Severity }) {
  return (
    <Group gap={0} wrap="nowrap" className={classes.severity}>
      {[1, 2, 3].map((level) => {
        const lit = level <= severity;
        return (
          <IconExclamationMark
            key={level}
            size={SEVERITY_MARK.size}
            stroke={SEVERITY_MARK.stroke}
            // Lit marks in the level's colour; the rest in text ink, faded (Demir, #62).
            color={lit ? SEVERITY_COLORS[severity] : "currentColor"}
            style={lit ? undefined : { opacity: SEVERITY_MARK.faded }}
            aria-hidden
            className={classes.mark}
          />
        );
      })}
      <Text span size="sm" c="dimmed" ml="xxs">
        {severityWords(severity)}
      </Text>
    </Group>
  );
}

// A merged flag's heading: the AI concern's mark when the AI found it, as it leads (its phases
// divide the run); else the first rule's name; else the analysis's mark for a claim alone.
function FindingHeading({ finding }: { finding: Finding }) {
  const lead = finding.flags[0];
  const ai = lead && isAiFlag(lead);
  return (
    <Group
      gap="xxs"
      wrap="nowrap"
      align="center"
      className={ai ? classes.aiConcern : undefined}
    >
      {ai && <IconFlag {...HEADING_ICON} aria-hidden />}
      {!lead && <IconRobot {...HEADING_ICON} aria-hidden />}
      <Text component="h3" m={0} fz="lg" fw={WEIGHT.strong}>
        {lead ? flagLabel(lead) : AI_ANALYSIS}
      </Text>
    </Group>
  );
}

// A source's sentence, then its own steps, since a rule's steps may reach past the flag's
// evidence (the AI concern's phase).
function SourceText({ text, steps }: { text: string; steps?: string }) {
  return (
    <>
      {text}
      {steps && (
        <Text span size="sm" c="dimmed">
          {" "}
          ({steps})
        </Text>
      )}
    </>
  );
}

function SourceLabel({ label }: { label: string }) {
  return (
    <Text span size="sm" fw={WEIGHT.medium}>
      {label}:
    </Text>
  );
}

// One more source of a merged flag: its name, then what it found.
function SourceLine({
  id,
  label,
  text,
  steps,
}: {
  id?: string;
  label: string;
  text: string;
  steps?: string;
}) {
  return (
    <li id={id}>
      <Text size="sm" style={WRAP}>
        <SourceLabel label={label} /> <SourceText text={text} steps={steps} />
      </Text>
    </li>
  );
}

// What the AI analysis says about a merged flag: the off-track line and its claims. One line
// under its name; several under the name once, each on its own line, so "AI analysis" isn't
// repeated down the list (unslop: one label per group).
function AnalysisLines({
  lines,
}: {
  lines: { text: string; steps?: string }[];
}) {
  if (lines.length === 0) return null;
  if (lines.length === 1)
    return <SourceLine label={AI_ANALYSIS} {...lines[0]} />;
  return (
    <li>
      <Text size="sm">
        <SourceLabel label={AI_ANALYSIS} />
      </Text>
      <ul className={classes.analysisLines} role="list">
        {lines.map((line, index) => (
          <li key={index}>
            <Text size="sm" style={WRAP}>
              <SourceText {...line} />
            </Text>
          </li>
        ))}
      </ul>
    </li>
  );
}

interface FindingRowProps {
  finding: Finding;
  centre: number;
  onSelectStep: (index: number) => void;
  onSaved: (flag: Flag) => void;
}

function FindingRow({
  finding,
  centre,
  onSelectStep,
  onSaved,
}: FindingRowProps) {
  // The entry's id is the key: "flag-<id>" of its lead, as the card's links name it.
  const entryId = finding.key;
  const summaryId = `${entryId}-summary`;
  const evidenceId = `${entryId}-evidence`;
  const [lead, ...others] = finding.flags;
  // The lead's sentence is the summary; a claim alone's is its text.
  const summary = lead ? lead.summary : finding.claims[0].text;
  const claims = lead ? finding.claims : finding.claims.slice(1);
  const analysisLines = [
    ...(finding.offTrack ? [{ text: OFF_TRACK_HERE }] : []),
    ...claims.map((claim) => ({
      text: claim.text,
      steps: describeStepNumbers(claim.steps),
    })),
  ];

  return (
    <li
      id={entryId}
      className={classes.flag}
      tabIndex={-1}
      aria-labelledby={summaryId}
    >
      {/* 4 px inside the heading block, 12 px between a row's parts (§2 Gestalt: space
          inside a group is smaller than between groups). */}
      <Stack gap="sm">
        <Stack gap="xxs">
          {/* The label is the flag's heading, larger and stronger than the summary, so where
              each flag begins reads first (§2 visual hierarchy). Headings stay in order: Flags
              h2, a flag h3 (§1 semantics). The severity sits beside the heading. */}
          <Group gap="sm" align="center">
            <FindingHeading finding={finding} />
            <SeverityMarks severity={finding.severity} />
          </Group>
          {/* Sentences keep the analysis's reading width, so a line stays readable (§2). */}
          <Text id={summaryId} maw={READING_WIDTH} style={WRAP}>
            {summary}
          </Text>
        </Stack>

        {/* The other sources of this flag, each named, so who found what stays clear. */}
        {(others.length > 0 || analysisLines.length > 0) && (
          <ul
            className={classes.sources}
            role="list"
            aria-label={ALSO_FOUND_BY}
          >
            {others.map((flag) => (
              <SourceLine
                key={flag.id}
                id={flagEntryId(flag.id)}
                label={isAiFlag(flag) ? AI_CONCERN : flagLabel(flag)}
                text={flag.summary}
                steps={describeFlagSteps(flag)}
              />
            ))}
            <AnalysisLines lines={analysisLines} />
          </ul>
        )}

        {/* The evidence: one button per step, after a visible label that is also the
            group's name, so what people see and hear match. The step being read is marked by
            aria-current and the filled style, not by colour alone (§1). */}
        <Group
          gap="xs"
          align="center"
          role="group"
          aria-labelledby={evidenceId}
        >
          <Text id={evidenceId} size="sm" c="dimmed">
            Evidence
          </Text>
          {finding.steps.map((step) => (
            <StepButton
              key={step}
              aen={step}
              centre={centre}
              onSelectStep={onSelectStep}
            />
          ))}
        </Group>

        {finding.flags.length > 0 && (
          <VerdictControls
            flags={finding.flags}
            summaryId={summaryId}
            onSaved={onSaved}
          />
        )}
      </Stack>
    </li>
  );
}

interface VerdictControlsProps {
  flags: Flag[]; // the backend flags of one merged flag: one verdict is saved on each
  summaryId: string; // the flag's summary, which names what the buttons judge
  onSaved: (flag: Flag) => void;
}

// The verdict the merged flag shows: the one all its flags share, or none.
function sharedVerdict(flags: Flag[]): FlagVerdict | null {
  const first = flags[0].verdict;
  return flags.every((flag) => flag.verdict === first) ? first : null;
}

// Confirm or Reject while the flag has no verdict; then its verdict in words and an Undo
// button. Undo instead of an "are you sure?" dialog (§2 undo over confirmation). Logged out,
// a link to the login page in their place: a verdict needs a login, so the page says so
// before anyone clicks (§2 error prevention). A merged flag takes one verdict, saved on each of
// its backend flags (Demir, #62).
function VerdictControls({ flags, summaryId, onSaved }: VerdictControlsProps) {
  const loginState = useLoginState();
  const returnState = useReturnState();
  // The verdict being saved: a button shows it is busy, and the others wait.
  const [saving, setSaving] = useState<FlagVerdict | "undo" | null>(null);
  const [failed, setFailed] = useState(false);
  const verdict = sharedVerdict(flags);

  async function save(next: FlagVerdict | null) {
    setSaving(next ?? "undo");
    setFailed(false);
    try {
      // Every save is kept that worked, even when another failed, so the page shows what the
      // server holds; the failure shows its message and the buttons stay to try again.
      const results = await Promise.allSettled(
        flags.map((flag) => setFlagVerdict(flag.id, next)),
      );
      for (const result of results) {
        if (result.status === "fulfilled") onSaved(result.value);
      }
      const failure = results.find((result) => result.status === "rejected");
      // A 401 logs the page out (loginStore), which shows the login link instead.
      if (failure && !isNotLoggedIn(failure.reason)) setFailed(true);
    } finally {
      setSaving(null);
    }
  }

  const status = verdict && VERDICTS[verdict];
  // Several flags take the verdict at once, so the buttons say so; when they don't share a
  // verdict yet, each one's is named first, so a click never overwrites one unseen (Demir,
  // #62: §2 error prevention, visibility of system status).
  const several = flags.length > 1;
  const mixed =
    several && verdict === null && flags.some((flag) => flag.verdict);

  // One of the verdict buttons: busy while its own save runs, and waiting while another
  // runs or the login is still being checked.
  function button(
    action: FlagVerdict | "undo",
    Icon: TablerIcon,
    label: ReactNode,
    onClick: () => void,
  ) {
    return (
      <Button
        key={action}
        size="xs"
        variant="default"
        leftSection={<Icon {...ICON} aria-hidden />}
        loading={saving === action}
        disabled={
          loginState === "checking" || (saving !== null && saving !== action)
        }
        aria-describedby={summaryId}
        onClick={onClick}
      >
        {label}
      </Button>
    );
  }

  return (
    <Stack gap="xs">
      <Group gap="xs">
        {/* Always on the page, so a new verdict is announced (§1 live updates). */}
        <Text
          size="sm"
          fw={WEIGHT.medium}
          role="status"
          className={classes.status}
        >
          {status && (
            <>
              <status.icon {...ICON} aria-hidden /> {status.status}
            </>
          )}
        </Text>

        {loginState === "logged-out" ? (
          <Text size="sm">
            <Anchor component={Link} to={ROUTES.login} state={returnState}>
              {LOG_IN}
            </Anchor>{" "}
            to confirm or reject this flag
          </Text>
        ) : verdict ? (
          button("undo", IconArrowBackUp, "Undo", () => save(null))
        ) : (
          (Object.keys(VERDICTS) as FlagVerdict[]).map((next) => {
            const { action, icon } = VERDICTS[next];
            const label = several ? `${action} all` : action;
            return button(next, icon, label, () => save(next));
          })
        )}
      </Group>

      {mixed && (
        <Text size="sm" c="dimmed">
          So far:{" "}
          {flags
            .map(
              (flag) =>
                `${isAiFlag(flag) ? AI_CONCERN : flagLabel(flag)} ${
                  flag.verdict
                    ? VERDICTS[flag.verdict].status.toLowerCase()
                    : "no verdict"
                }`,
            )
            .join(" · ")}
        </Text>
      )}

      {/* Next to the buttons it is about, in plain words (§2 error messages). */}
      {failed && (
        <ErrorMessage size="sm">
          The verdict could not be saved. {BACKEND_DOWN_HINT}
        </ErrorMessage>
      )}
    </Stack>
  );
}
