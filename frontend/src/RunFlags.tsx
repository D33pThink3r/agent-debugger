import { useEffect, useId, useState, type ReactNode } from "react";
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
  IconX,
  type TablerIcon,
} from "@tabler/icons-react";
import { Link } from "react-router";
import {
  isNotLoggedIn,
  listFlags,
  setFlagVerdict,
  type Flag,
  type FlagVerdict,
} from "./api";
import { DisclosureButton } from "./AenContent";
import { ErrorMessage } from "./ErrorMessage";
import { useLoad } from "./hooks";
import { useReturnState } from "./loginReturn";
import { useLoginState } from "./loginStore";
import { ROUTES } from "./routes";
import { StatusLine } from "./StatusLine";
import { BACKEND_DOWN_HINT, LOG_IN, plural } from "./text";
import { ICON, TABULAR, WEIGHT, WRAP } from "./theme";
import classes from "./RunFlags.module.css";

// Each detector's name, as the flag list shows it. A detector the frontend doesn't know yet
// shows its id, so a new backend detector still appears.
const DETECTOR_LABELS: Record<string, string> = {
  error_streak: "Error streak",
  rejected_edits: "Rejected edits",
};

// Keep API order for the top-level flags. A streak moves under a rejected edit finding
// only when that finding accounts for every step in the streak.
function groupFlags(flags: Flag[]) {
  const rejectedEdits = flags
    .filter((flag) => flag.detector === "rejected_edits")
    .map((flag) => ({ id: flag.id, positions: new Set(flag.step_positions) }));
  const relatedStreaks = new Map<number, Flag[]>();
  const primaryFlags: Flag[] = [];

  for (const flag of flags) {
    const parent =
      flag.detector === "error_streak"
        ? rejectedEdits.find(({ positions }) =>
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

interface RunFlagsProps {
  runId: number;
  centre: number; // the centre AEN's index, to mark the evidence step being read
  onSelectStep: (index: number) => void; // makes an AEN the centre
}

// The run's failure flags (#22), under the run overview: what looks wrong, the steps it rests
// on, and the user's verdict. Overview first, details on demand (§2): a step's button moves
// that step to the centre, where its card has the details.
export function RunFlags({ runId, centre, onSelectStep }: RunFlagsProps) {
  const theme = useMantineTheme();
  const { state, reload } = useLoad(() => listFlags(runId), [runId]);
  // A saved verdict replaces the loaded flag here, so the list needn't load again. Fresh
  // data from the backend already holds every saved verdict, so it starts again empty:
  // an older save can never override what the backend sends after "Try again".
  const [saved, setSaved] = useState<Record<number, Flag>>({});
  useEffect(() => setSaved({}), [state.data]);
  const flags = (state.data ?? []).map((flag) => saved[flag.id] ?? flag);
  const { primaryFlags, relatedStreaks } = groupFlags(flags);
  const rowProps = {
    centre,
    onSelectStep,
    onSaved: (next: Flag) => setSaved((all) => ({ ...all, [next.id]: next })),
  };

  return (
    <Paper withBorder radius="lg" p="md" bg={theme.other.surface}>
      <Stack gap="sm" className={classes.body}>
        <Group justify="space-between" gap="xs">
          {/* A heading, so screen readers can jump to the flags (§1 semantics). */}
          <Text component="h2" size="sm" c="dimmed" fw={WEIGHT.regular} m={0}>
            Flags
          </Text>
          {state.status === "ready" && (
            <Text size="sm" c="dimmed" ff="monospace" style={TABULAR}>
              {plural(flags.length, "flag")}
            </Text>
          )}
        </Group>

        {/* On the page before its message, so screen readers announce it (§1). */}
        <StatusLine size="sm">
          {state.status === "loading" && state.data === null
            ? "Loading flags …"
            : state.status === "ready" && flags.length === 0
              ? "No flags for this run: no detector found anything that looks like a failure"
              : null}
        </StatusLine>

        {state.status === "error" && (
          <ErrorMessage onRetry={reload} size="sm">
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
                    <ErrorStreakDisclosure>
                      {streaks.map((streak) => (
                        <FlagRow key={streak.id} flag={streak} {...rowProps} />
                      ))}
                    </ErrorStreakDisclosure>
                  )}
                </FlagRow>
              );
            })}
          </ul>
        )}
      </Stack>
    </Paper>
  );
}

interface FlagRowProps {
  flag: Flag;
  centre: number;
  onSelectStep: (index: number) => void;
  onSaved: (flag: Flag) => void;
  children?: ReactNode;
}

function FlagRow({
  flag,
  centre,
  onSelectStep,
  onSaved,
  children,
}: FlagRowProps) {
  const label = DETECTOR_LABELS[flag.detector] ?? flag.detector;
  const summaryId = `flag-${flag.id}-summary`;
  const evidenceId = `flag-${flag.id}-evidence`;

  return (
    <li className={classes.flag}>
      {/* 4 px inside the heading block, 12 px between a row's parts (§2 Gestalt: space
          inside a group is smaller than between groups). */}
      <Stack gap="sm">
        <Stack gap="xxs">
          <Text size="sm" c="dimmed">
            {label}
          </Text>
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
          {flag.step_positions.map((position) => {
            const index = position + 1;
            const current = index === centre;
            return (
              <Button
                key={position}
                size="xs"
                variant={current ? "filled" : "default"}
                aria-current={current ? "step" : undefined}
                style={TABULAR}
                onClick={() => onSelectStep(index)}
              >
                Step {index}
              </Button>
            );
          })}
        </Group>

        <VerdictControls flag={flag} summaryId={summaryId} onSaved={onSaved} />
        {children}
      </Stack>
    </li>
  );
}

function ErrorStreakDisclosure({ children }: { children: ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  const listId = useId();

  return (
    <div>
      <DisclosureButton
        open={expanded}
        controls={listId}
        onToggle={() => setExpanded((open) => !open)}
      >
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
