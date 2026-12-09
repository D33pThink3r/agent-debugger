import {
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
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
  IconRobot,
  IconX,
  type TablerIcon,
} from "@tabler/icons-react";
import { Link } from "react-router";
import { stepNumber } from "./aens";
import {
  isNotLoggedIn,
  setFlagVerdict,
  type Flag,
  type FlagVerdict,
} from "./api";
import { DisclosureButton } from "./AenContent";
import { ErrorMessage } from "./ErrorMessage";

import {
  flagEntryId,
  flagLabel,
  isAiFlag,
  STREAK_PARENTS,
  type useRunFlags,
} from "./flags";
import { Figure } from "./Figure";
import { StepButton } from "./StepButton";
import { foldedProps, PANEL_ICONS, PanelToggle } from "./PanelToggle";

import { useReturnState } from "./loginReturn";
import { useLoginState } from "./loginStore";
import { ROUTES } from "./routes";
import { BACKEND_DOWN_HINT, LOG_IN, plural } from "./text";
import { ICON, WEIGHT, WRAP } from "./theme";
import classes from "./RunFlags.module.css";

// Keep API order for the top-level flags, with streaks under the finding that covers them.
// An AI flag is never a parent here: STREAK_PARENTS lists only the rules, so an error streak
// is never nested under an AI concern, and an AI concern always stays a top-level flag.
function groupFlags(flags: Flag[]) {
  const parents = STREAK_PARENTS.flatMap((detector) =>
    flags
      .filter((flag) => flag.detector === detector)
      .map((flag) => ({
        id: flag.id,
        positions: new Set(flag.step_positions),
      })),
  );
  const relatedStreaks = new Map<number, Flag[]>();
  const primaryFlags: Flag[] = [];

  for (const flag of flags) {
    const parent =
      flag.detector === "error_streak"
        ? parents.find(({ positions }) =>
            flag.step_positions.every((position) => positions.has(position)),
          )
        : undefined;
    if (parent) {
      const streaks = relatedStreaks.get(parent.id) ?? [];
      streaks.push(flag);
      relatedStreaks.set(parent.id, streaks);
    } else {
      primaryFlags.push(flag);
    }
  }
  return { primaryFlags, relatedStreaks };
}

// A verdict's words: on its button, and as the flag's status once it is set.
const VERDICTS: Record<
  FlagVerdict,
  { action: string; status: string; icon: TablerIcon }
> = {
  confirmed: { action: "Confirm", status: "Confirmed", icon: IconCheck },
  rejected: { action: "Reject", status: "Rejected", icon: IconX },
};

export interface FlagPanelHandle {
  reveal: (id: number) => void;
}

interface RunFlagsProps extends ReturnType<typeof useRunFlags> {
  ref?: Ref<FlagPanelHandle>;
  centre: number; // the centre AEN's index, to mark the evidence step being read
  onSelectStep: (index: number) => void; // makes an AEN the centre
  open: boolean; // whether the flags show under the heading, or only the heading
  onToggle: () => void;
}

// The run's failure flags (#22), under the run overview: what looks wrong, the steps it rests
// on, and the user's verdict. Overview first, details on demand (§2): a step's button moves
// that step to the centre, where its card has the details.
export function RunFlags({
  ref,
  flags,
  status,
  onRetry,
  onSaved,
  centre,
  onSelectStep,
  open,
  onToggle,
}: RunFlagsProps) {
  const theme = useMantineTheme();
  const contentId = useId();
  const { primaryFlags, relatedStreaks } = useMemo(
    () => groupFlags(flags),
    [flags],
  );
  const rowProps = { centre, onSelectStep, onSaved };
  const [expanded, setExpanded] = useState<Record<number, boolean>>({});
  const [reveal, setReveal] = useState<{ id: number } | null>(null);

  useImperativeHandle(
    ref,
    () => ({
      reveal(id) {
        // A flag badge on the card always shows its flag, so it opens hidden flags first.
        if (!open) onToggle();
        for (const [parent, streaks] of relatedStreaks) {
          if (streaks.some((streak) => streak.id === id)) {
            setExpanded((current) => ({ ...current, [parent]: true }));
            break;
          }
        }
        setReveal({ id });
      },
    }),
    [relatedStreaks, open, onToggle],
  );

  useEffect(() => {
    if (!reveal) return;
    const entry = document.getElementById(flagEntryId(reveal.id));
    entry?.focus({ preventScroll: true });
    entry?.scrollIntoView({ block: "start" });
  }, [reveal]);

  return (
    <Paper
      withBorder
      radius="lg"
      p="md"
      bg={theme.other.surface}
      aria-busy={status === "loading"}
    >
      <Stack gap="sm">
        <Group justify="space-between" gap="xs">
          {/* A heading, so screen readers can jump to the flags (§1 semantics). In text ink,
              not dimmed, so it reads as the panel's heading, and under the flags' 18 px headings
              in size, so it stays a quiet title (§2 visual hierarchy). */}
          <Text component="h2" fz="md" fw={WEIGHT.medium} m={0}>
            Flags
          </Text>
          <Group gap="md" wrap="nowrap">
            {status === "ready" && (
              <Figure dimmed>{plural(flags.length, "flag")}</Figure>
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
          {status === "error" && (
            <ErrorMessage onRetry={onRetry} size="sm">
              The flags could not be loaded. {BACKEND_DOWN_HINT}
            </ErrorMessage>
          )}

          {flags.length > 0 && (
            <ul className={classes.list} role="list">
              {primaryFlags.map((flag) => {
                const streaks = relatedStreaks.get(flag.id);
                return (
                  <FlagRow key={flag.id} flag={flag} {...rowProps}>
                    {streaks && (
                      <ErrorStreakDisclosure
                        expanded={expanded[flag.id] ?? false}
                        onToggle={() =>
                          setExpanded((current) => ({
                            ...current,
                            [flag.id]: !current[flag.id],
                          }))
                        }
                      >
                        {streaks.map((streak) => (
                          <FlagRow
                            key={streak.id}
                            flag={streak}
                            headingLevel={4}
                            {...rowProps}
                          />
                        ))}
                      </ErrorStreakDisclosure>
                    )}
                  </FlagRow>
                );
              })}
            </ul>
          )}
        </Stack>
      </Stack>
    </Paper>
  );
}

interface FlagRowProps {
  flag: Flag;
  headingLevel?: 3 | 4; // 3 for a top-level flag, 4 for a streak nested under one
  centre: number;
  onSelectStep: (index: number) => void;
  onSaved: (flag: Flag) => void;
  children?: ReactNode;
}

// A flag's heading element and size by its level: a top-level flag's h3, a streak's h4.
const HEADINGS = {
  3: { component: "h3", fz: "lg" },
  4: { component: "h4", fz: "md" },
} as const;

function FlagRow({
  flag,
  headingLevel = 3,
  centre,
  onSelectStep,
  onSaved,
  children,
}: FlagRowProps) {
  const entryId = flagEntryId(flag.id);
  const summaryId = `${entryId}-summary`;
  const evidenceId = `${entryId}-evidence`;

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
              h2, a flag h3, a nested streak h4 (§1 semantics). The icon and word: an AI flag is
              never mistaken for a rule's, and the icon is never the only cue (§1 colour and
              icon, §2 icons have a text label). */}
          <Group gap="xxs" wrap="nowrap" align="center">
            {isAiFlag(flag) && <IconRobot {...ICON} aria-hidden />}
            <Text
              component={HEADINGS[headingLevel].component}
              m={0}
              fz={HEADINGS[headingLevel].fz}
              fw={WEIGHT.strong}
            >
              {flagLabel(flag)}
            </Text>
          </Group>
          <Text id={summaryId} style={WRAP}>
            {flag.summary}
          </Text>
        </Stack>

        {/* The evidence: one button per step, after a visible label that is also the
            group's name, so what people see and hear match. The task is AEN 0, so a step's
            AEN is its position + 1. The step being read is marked by aria-current and the
            filled style, not by colour alone (§1). */}
        <Group
          gap="xs"
          align="center"
          role="group"
          aria-labelledby={evidenceId}
        >
          <Text id={evidenceId} size="sm" c="dimmed">
            Evidence
          </Text>
          {flag.step_positions.map((position) => (
            <StepButton
              key={position}
              aen={stepNumber(position)}
              centre={centre}
              onSelectStep={onSelectStep}
            />
          ))}
        </Group>

        <VerdictControls flag={flag} summaryId={summaryId} onSaved={onSaved} />
        {children}
      </Stack>
    </li>
  );
}

function ErrorStreakDisclosure({
  expanded,
  onToggle,
  children,
}: {
  expanded: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const listId = useId();

  return (
    <div>
      <DisclosureButton open={expanded} controls={listId} onToggle={onToggle}>
        Also found by: error streak
      </DisclosureButton>
      <ul
        id={listId}
        className={`${classes.list} ${classes.related}`}
        role="list"
        hidden={!expanded}
      >
        {children}
      </ul>
    </div>
  );
}

interface VerdictControlsProps {
  flag: Flag;
  summaryId: string; // the flag's summary, which names what the buttons judge
  onSaved: (flag: Flag) => void;
}

// Confirm or Reject while the flag has no verdict; then its verdict in words and an Undo
// button. Undo instead of an "are you sure?" dialog (§2 undo over confirmation). Logged out,
// a link to the login page in their place: a verdict needs a login, so the page says so
// before anyone clicks (§2 error prevention).
function VerdictControls({ flag, summaryId, onSaved }: VerdictControlsProps) {
  const loginState = useLoginState();
  const returnState = useReturnState();
  // The verdict being saved: a button shows it is busy, and the others wait.
  const [saving, setSaving] = useState<FlagVerdict | "undo" | null>(null);
  const [failed, setFailed] = useState(false);

  async function save(verdict: FlagVerdict | null) {
    setSaving(verdict ?? "undo");
    setFailed(false);
    try {
      onSaved(await setFlagVerdict(flag.id, verdict));
    } catch (error) {
      // A 401 logs the page out (loginStore), which shows the login link instead.
      if (!isNotLoggedIn(error)) setFailed(true);
    } finally {
      setSaving(null);
    }
  }

  const status = flag.verdict && VERDICTS[flag.verdict];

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
        ) : flag.verdict ? (
          button("undo", IconArrowBackUp, "Undo", () => save(null))
        ) : (
          (Object.keys(VERDICTS) as FlagVerdict[]).map((verdict) => {
            const { action, icon } = VERDICTS[verdict];
            return button(verdict, icon, action, () => save(verdict));
          })
        )}
      </Group>

      {/* Next to the buttons it is about, in plain words (§2 error messages). */}
      {failed && (
        <ErrorMessage size="sm">
          The verdict could not be saved. {BACKEND_DOWN_HINT}
        </ErrorMessage>
      )}
    </Stack>
  );
}
