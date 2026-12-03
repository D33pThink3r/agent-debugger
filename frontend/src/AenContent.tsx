import {
  Fragment,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type Ref,
} from "react";
import {
  Box,
  Button,
  Code,
  Group,
  Stack,
  Text,
  useMantineTheme,
} from "@mantine/core";
import {
  IconArrowsMaximize,
  IconChevronDown,
  IconChevronUp,
} from "@tabler/icons-react";
import type { Step } from "./api";
import {
  getOutputKeyLines,
  getReason,
  KEY_LINE_KINDS,
  type KeyLineKind,
} from "./aenDetails";
import { getEditSummary, type EditDiff } from "./editDiff";
import { getArgLabel, parseFunctionCall } from "./functionCall";
import { HAIRLINE, ICON, MUTED_COLOR, WEIGHT, WRAP } from "./theme";

// Secondary buttons: a raised surface with a hairline reads as clickable (§2 Nielsen: consistency with standards),
// while the red badges stay the loudest thing on the card. Icons take the muted role.
const SECONDARY_BUTTON = {
  variant: "default",
  size: "compact-sm",
  fw: WEIGHT.medium,
} as const;
const MUTED_ICON = { ...ICON, color: MUTED_COLOR } as const;

interface FullContentButtonProps {
  onOpenFull: () => void;
  fullContentRef?: Ref<HTMLButtonElement>;
}

// Shared by the step cards and the task card, so both look and behave the same
// (§2 Nielsen: consistency with standards).
export function FullContentButton({
  onOpenFull,
  fullContentRef,
}: FullContentButtonProps) {
  return (
    <Button
      {...SECONDARY_BUTTON}
      leftSection={<IconArrowsMaximize {...MUTED_ICON} aria-hidden />}
      ref={fullContentRef}
      onClick={onOpenFull}
    >
      Full content
    </Button>
  );
}

interface EditPathProps {
  diff: EditDiff;
  // The card cuts a long path to one line; the popup wraps it, because it has the room.
  overflow: "truncate" | "wrap";
}

// The file an edit changed. A guessed path says so in words (§1 never colour alone).
// Shared by the card and the popup.
export function EditPath({ diff, overflow }: EditPathProps) {
  if (diff.path === null) return <Text size="sm">File not recorded</Text>;

  if (overflow === "wrap") {
    return (
      <Text ff="monospace" size="sm" style={WRAP}>
        {diff.path}
        {diff.pathGuessed && (
          <Text span size="sm" c="dimmed" ff="text">
            {" "}
            (guessed)
          </Text>
        )}
      </Text>
    );
  }
  // Cut at the start, because the file name is at the end. <bdi> keeps the leading
  // "/" in place, which truncate="start" would otherwise move. The note sits outside the
  // cut text, because truncate="start" is right-to-left and would put it first or cut it.
  return (
    <Group gap="xxs" wrap="nowrap">
      <Text
        ff="monospace"
        size="sm"
        truncate="start"
        ta="left"
        style={{ minWidth: 0 }}
      >
        <bdi>{diff.path}</bdi>
      </Text>
      {diff.pathGuessed && (
        <Text size="sm" c="dimmed" style={{ flexShrink: 0 }}>
          (guessed)
        </Text>
      )}
    </Group>
  );
}

// Which file an edit changed and how much. The diff itself waits behind "Full content"
// (§2 overview first, details on demand).
function EditSummary({ diff }: { diff: EditDiff }) {
  return (
    <Stack gap="xxs">
      <EditPath diff={diff} overflow="truncate" />
      <Text size="sm" c="dimmed">
        {getEditSummary(diff)}
      </Text>
    </Stack>
  );
}

// Which tool a function call used and with what, in two lines like an edit's summary (#9),
// so the cards read the same way (§2 consistency). The returned value waits behind
// "Full content" (§2 overview first, details on demand).
// A value this long or shorter (a line number, a short name) is never cut on the card.
const SHORT_VALUE = 12;

function FunctionCallSummary({ command }: { command: string }) {
  const call = parseFunctionCall(command);
  // On a narrow card the longest value gives way first, usually a path, cut at the start like
  // EditPath so the file name stays readable. If that isn't enough, the other values are cut
  // at the end, and the row never runs past the card.
  const longest = call.args.reduce(
    (best, arg, i) =>
      arg.value.length > call.args[best].value.length ? i : best,
    0,
  );
  return (
    <Stack gap="xxs">
      <Text ff="monospace" size="sm" truncate="end">
        {call.name}
      </Text>
      {call.args.length === 0 ? (
        <Text size="sm" c="dimmed">
          No arguments
        </Text>
      ) : (
        // Each value keeps its name, so "120" reads as a line number (#10: readable text).
        // Names dimmed and values in full ink: the values are what the reader looks for (§2).
        // Plain flex rows, not Mantine's Group: Group caps every item at an equal share of
        // the row, which cut a short line number while a long path still had room to give.
        <Box
          style={{
            display: "flex",
            alignItems: "baseline",
            gap: "var(--mantine-spacing-xs)",
            minWidth: 0,
            overflow: "hidden",
          }}
        >
          {call.args.map((arg, i) => {
            const isLongest = i === longest;
            // Short values like a line number never shrink; any shrinking at all would
            // cut them ("2…"). Long ones do, the longest far first.
            const shrink = isLongest
              ? 100
              : arg.value.length > SHORT_VALUE
                ? 1
                : 0;
            return (
              <Fragment key={i}>
                {/* Its own item, so the dot has the same space on both sides, and
                    screen readers don't read it out. */}
                {i > 0 && (
                  <Text
                    size="sm"
                    c="dimmed"
                    aria-hidden
                    style={{ flexShrink: 0 }}
                  >
                    ·
                  </Text>
                )}
                {/* Baseline: the sans name and the monospace value sit on one line. */}
                <Box
                  style={{
                    display: "flex",
                    alignItems: "baseline",
                    gap: "var(--mantine-spacing-xxs)",
                    minWidth: 0,
                    flexShrink: shrink,
                  }}
                >
                  <Text size="sm" c="dimmed" style={{ flexShrink: 0 }}>
                    {getArgLabel(arg.name)}
                  </Text>
                  <Text
                    ff="monospace"
                    size="sm"
                    truncate={
                      shrink === 0 ? undefined : isLongest ? "start" : "end"
                    }
                    ta="left"
                    style={{ minWidth: 0 }}
                  >
                    <bdi>{arg.value}</bdi>
                  </Text>
                </Box>
              </Fragment>
            );
          })}
        </Box>
      )}
    </Stack>
  );
}

// The most lines of a message the card shows before it cuts the rest (Message decisions
// #11, decision 2). Counted as rendered, so it holds at any card width.
const MESSAGE_LINES = 3;

interface MessageTextProps {
  text: string;
  open: boolean; // the whole text shows, after "Show more"
  id: string; // for the toggle's aria-controls
  onCutChange: (cut: boolean) => void; // whether the closed text is cut, so the toggle shows
}

// What the agent wrote, as prose in the reading font: a message is for people, not code
// (#11, decision 1). Line breaks stay, so a list keeps its lines. Long text is cut after
// MESSAGE_LINES with "…" until "Show more" opens it (§2 overview first, details on demand).
function MessageText({ text, open, id, onCutChange }: MessageTextProps) {
  const ref = useRef<HTMLParagraphElement>(null);

  // Whether the clamp hides anything, measured, not guessed from the text: it depends on
  // the card's width and the font. Checked again when the card resizes and when the web
  // font has loaded. While open, the last answer stands, so "Show less" stays.
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || open) return;
    const check = () =>
      onCutChange(element.scrollHeight > element.clientHeight + 1);
    check();
    const observer = new ResizeObserver(check);
    observer.observe(element);
    void document.fonts.ready.then(check);
    return () => observer.disconnect();
  }, [open, text, onCutChange]);

  return (
    <Text
      ref={ref}
      id={id}
      size="sm"
      lineClamp={open ? undefined : MESSAGE_LINES}
      style={WRAP}
    >
      {text.trim()}
    </Text>
  );
}

interface AenContentProps {
  step: Step;
  diff: EditDiff | null; // null when the step isn't an edit we can read
  onOpenFull: () => void; // the popup lives in RunView, so it can move between steps
  fullContentRef?: Ref<HTMLButtonElement>; // where focus returns when the popup closes
}

export function AenContent({
  step,
  diff,
  onOpenFull,
  fullContentRef,
}: AenContentProps) {
  // One line to recognise the step at a glance; the rest waits behind "Full content".
  const summary = (step.command ?? step.text).trim().split("\n")[0];
  const [openKind, setOpenKind] = useState<KeyLineKind | null>(null);
  const panelId = useId();
  const reason = getReason(step);
  const [reasonOpen, setReasonOpen] = useState(false);
  const reasonId = useId();
  // The same chevrons as the badges: one disclosure convention on the card.
  const ReasonChevron = reasonOpen ? IconChevronUp : IconChevronDown;
  // A message's "Show more": open, and whether the closed text is cut (#11, decisions 3, 4).
  const [messageOpen, setMessageOpen] = useState(false);
  const [messageCut, setMessageCut] = useState(false);
  const messageId = useId();
  const MessageChevron = messageOpen ? IconChevronUp : IconChevronDown;
  const theme = useMantineTheme();

  const { lines, byLine, counts } = getOutputKeyLines(step);

  return (
    // flex={1} with mt="auto" on the actions keeps them at the bottom of a card stretched
    // to fill the band.
    <Stack gap="sm" flex={1}>
      {diff ? (
        <EditSummary diff={diff} />
      ) : step.kind === "function_call" && step.command != null ? (
        <FunctionCallSummary command={step.command} />
      ) : step.kind === "message" ? (
        <MessageText
          text={step.text}
          open={messageOpen}
          id={messageId}
          onCutChange={setMessageCut}
        />
      ) : (
        <Text ff="monospace" size="sm" truncate="end">
          {summary}
        </Text>
      )}
      {/* Badges and their lines are one group: xs (8) inside it, sm (12) to the next group. */}
      {counts.size > 0 && (
        <Stack gap="xs">
          <Group gap="xs">
            {KEY_LINE_KINDS.filter((k) => counts.has(k.kind)).map((badge) => {
              const open = openKind === badge.kind;
              const Chevron = open ? IconChevronUp : IconChevronDown;
              return (
                // A disclosure button: aria-expanded tells screen readers whether the lines show.
                <Button
                  key={badge.kind}
                  color="negative"
                  variant={open ? "filled" : "light"}
                  size="compact-sm"
                  radius="sm"
                  aria-expanded={open}
                  aria-controls={open ? panelId : undefined}
                  leftSection={<badge.icon {...ICON} aria-hidden />}
                  rightSection={<Chevron {...ICON} aria-hidden />}
                  onClick={() => setOpenKind(open ? null : badge.kind)}
                >
                  {badge.badge(counts.get(badge.kind) ?? 0)}
                </Button>
              );
            })}
          </Group>
          {openKind && (
            // Warm canvas and a hairline, not Mantine's cool grey, to match the theme.
            <Code
              block
              id={panelId}
              bg={theme.other.canvas}
              style={{ ...WRAP, border: HAIRLINE }}
            >
              {[...byLine]
                .filter(([, kind]) => kind === openKind)
                .map(([i]) => (
                  <span key={i} style={{ display: "block" }}>
                    {lines[i]}
                  </span>
                ))}
              {/* The exit badge can come from the recorded exit code alone, with no line to show. */}
              {openKind === "exit_code" &&
                ![...byLine.values()].includes("exit_code") &&
                `Exit code ${step.exit_code}`}
            </Code>
          )}
        </Stack>
      )}
      {/* The card's actions in one row; the reason opens below the row, not between them. */}
      <Stack gap="xs" mt="auto">
        <Group gap="xs">
          {reason && (
            <Button
              {...SECONDARY_BUTTON}
              aria-expanded={reasonOpen}
              aria-controls={reasonOpen ? reasonId : undefined}
              leftSection={<ReasonChevron {...MUTED_ICON} aria-hidden />}
              onClick={() => setReasonOpen(!reasonOpen)}
            >
              Reason
            </Button>
          )}
          {/* Only when the text is cut: a button that changes nothing is noise (#11,
              decision 4). The Reason toggle's look and chevrons: one disclosure
              convention on the card (§2 consistency); aria-expanded says the state (§1). */}
          {step.kind === "message" && messageCut && (
            <Button
              {...SECONDARY_BUTTON}
              aria-expanded={messageOpen}
              aria-controls={messageId}
              leftSection={<MessageChevron {...MUTED_ICON} aria-hidden />}
              onClick={() => setMessageOpen(!messageOpen)}
            >
              {messageOpen ? "Show less" : "Show more"}
            </Button>
          )}
          <FullContentButton
            onOpenFull={onOpenFull}
            fullContentRef={fullContentRef}
          />
        </Group>
        {reason && reasonOpen && (
          <Text id={reasonId} size="sm" style={WRAP}>
            {reason}
          </Text>
        )}
      </Stack>
    </Stack>
  );
}
