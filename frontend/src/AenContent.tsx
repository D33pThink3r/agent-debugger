import {
  Fragment,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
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
import { getStepSummary } from "./aens";
import {
  getKeyLines,
  getOutputKeyLines,
  getReason,
  getShownOutput,
  isLongOutput,
  KEY_LINE_KINDS,
  SHORT_OUTPUT,
  type KeyLineKind,
} from "./aenDetails";
import { CODE_PROPS, OutputLine } from "./CodeLines";
import { getEditSummary, type EditDiff } from "./editDiff";
import type { WhereToLook } from "./FullContent";
import { getArgLabel, parseFunctionCall } from "./functionCall";
import { KINDS } from "./stepKinds";
import {
  CODE_TEXT,
  HAIRLINE,
  ICON,
  MUTED_ICON,
  SECONDARY_BUTTON,
  WRAP,
} from "./theme";
import { WhereToLookBox, WhereToLookButton } from "./WhereToLook";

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

interface DisclosureButtonProps {
  open: boolean;
  controls: string | undefined; // the id of what it shows, while that is on the page
  onToggle: () => void;
  children: ReactNode;
}

// The card's one disclosure convention, for Reason and a message's "Show more"
// (§2 consistency; #11, decision 3): the secondary look, a chevron that turns, and
// aria-expanded, so screen readers hear whether the content is open (§1).
export function DisclosureButton({
  open,
  controls,
  onToggle,
  children,
}: DisclosureButtonProps) {
  const Chevron = open ? IconChevronUp : IconChevronDown;
  return (
    <Button
      {...SECONDARY_BUTTON}
      aria-expanded={open}
      aria-controls={controls}
      leftSection={<Chevron {...MUTED_ICON} aria-hidden />}
      onClick={onToggle}
    >
      {children}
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
const MESSAGE_CLAMP_LINES = 3;

interface MessageTextProps {
  text: string;
  open: boolean; // the whole text shows, after "Show more"
  id: string; // for the toggle's aria-controls
  onCutChange: (cut: boolean) => void; // whether the closed text is cut, so the toggle shows
}

// What the agent wrote, as prose in the reading font: a message is for people, not code
// (#11, decision 1). Line breaks stay, so a list keeps its lines. Long text is cut after
// MESSAGE_CLAMP_LINES with "…" until "Show more" opens it (§2 overview first, details on
// demand). Trimmed like the popup's text, so both show the same words (#11, decision 6).
function MessageText({ text, open, id, onCutChange }: MessageTextProps) {
  const ref = useRef<HTMLParagraphElement>(null);

  // Whether the clamp hides anything, measured, not guessed from the text: it depends on
  // the card's width and the font. Checked again when the card resizes and when the web
  // font has loaded. While open, the last answer stands, so "Show less" stays.
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || open) return;
    // The font may load after "Show more" or after the card is gone. A late check would
    // then measure the open text, find nothing cut and hide "Show less", so the cleanup
    // cancels it.
    let cancelled = false;
    const check = () => {
      if (!cancelled)
        onCutChange(element.scrollHeight > element.clientHeight + 1);
    };
    check();
    const observer = new ResizeObserver(check);
    observer.observe(element);
    void document.fonts.ready.then(check);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [open, text, onCutChange]);

  return (
    <Text
      ref={ref}
      id={id}
      size="sm"
      lineClamp={open ? undefined : MESSAGE_CLAMP_LINES}
      style={WRAP}
    >
      {text.trim()}
    </Text>
  );
}

// Short output on the card (#65, Where to look decision 1): in the popup's code style, its key
// lines marked in place as in the popup (decision 9). Output that is short by the rule but
// still wraps past SHORT_OUTPUT.lines rows on a narrow card is cut there, with "…" under it;
// Full content has all of it.
// Each key line adds its 2 px padding above and below, so a line is given xxs (4 px) more.
const SHORT_OUTPUT_HEIGHT = `calc(${SHORT_OUTPUT.lines} * (${CODE_TEXT.lineHeight} + var(--mantine-spacing-xxs)))`;

function ShortOutput({ step }: { step: Step }) {
  const ref = useRef<HTMLDivElement>(null);
  const [cut, setCut] = useState(false);
  const { stdout, stderr } = getShownOutput(step);
  const toolErrors = step.kind === "function_call";
  const out = getKeyLines(stdout, step.exit_code, toolErrors);
  const err = getKeyLines(stderr, step.exit_code);

  // Measured, like a message's clamp: whether the rows run past the box (§4: checked again
  // when the card resizes).
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const check = () => setCut(element.scrollHeight > element.clientHeight + 1);
    check();
    const observer = new ResizeObserver(check);
    observer.observe(element);
    return () => observer.disconnect();
  }, [stdout, stderr]);

  if (stdout === "" && stderr === "") {
    return (
      <Text size="sm" c="dimmed">
        {KINDS[step.kind].emptyOutput}
      </Text>
    );
  }
  return (
    <Box>
      <Box ref={ref} mah={SHORT_OUTPUT_HEIGHT} style={{ overflow: "hidden" }}>
        {stdout !== "" && (
          <Code {...CODE_PROPS}>
            {out.lines.map((line, i) => (
              <OutputLine key={i} line={line} kind={out.byLine.get(i)} />
            ))}
          </Code>
        )}
        {stderr !== "" && (
          <>
            <Text size="xs" c="dimmed">
              stderr
            </Text>
            <Code {...CODE_PROPS}>
              {err.lines.map((line, i) => (
                <OutputLine key={i} line={line} kind={err.byLine.get(i)} />
              ))}
            </Code>
          </>
        )}
      </Box>
      {cut && (
        <Text size="sm" c="dimmed" aria-hidden>
          …
        </Text>
      )}
    </Box>
  );
}

// A step's line (getStepSummary) in mono, cut to one line: on the centre card for a command
// (and any kind without its own summary), where the rest waits behind "Full content", and
// on every card of a comparison (#20). The whole line shows on hover.
export function StepSummaryLine({ step }: { step: Step }) {
  const summary = getStepSummary(step);
  return (
    <Text ff="monospace" size="sm" truncate="end" title={summary}>
      {summary}
    </Text>
  );
}

interface AenContentProps {
  step: Step;
  diff: EditDiff | null; // null when the step isn't an edit we can read
  onOpenFull: () => void; // the popup lives in RunView, so it can move between steps
  fullContentRef?: Ref<HTMLButtonElement>; // where focus returns when the popup closes
  whereToLook?: WhereToLook; // the step's AI hint (#65), on the run's pages only
}

export function AenContent({
  step,
  diff,
  onOpenFull,
  fullContentRef,
  whereToLook,
}: AenContentProps) {
  const [openKind, setOpenKind] = useState<KeyLineKind | null>(null);
  const panelId = useId();
  const reason = getReason(step);
  const [reasonOpen, setReasonOpen] = useState(false);
  const reasonId = useId();
  // A message's "Show more": open, and whether the closed text is cut (#11, decisions 3, 4).
  const [messageOpen, setMessageOpen] = useState(false);
  const [messageCut, setMessageCut] = useState(false);
  const messageId = useId();
  const theme = useMantineTheme();

  const { lines, byLine, counts: outputCounts } = getOutputKeyLines(step);
  // Short output shows on the card (#65): every kind with output but an edit, whose diff is
  // its content. Its key lines are marked in place, so their badges would only repeat them;
  // a non-zero exit code that no line shows keeps its badge (Where to look decision 9).
  const showsOutput =
    step.kind !== "edit" && step.output != null && !isLongOutput(step);
  const counts = showsOutput
    ? new Map(
        [...outputCounts].filter(
          ([kind]) =>
            kind === "exit_code" && ![...byLine.values()].includes("exit_code"),
        ),
      )
    : outputCounts;

  return (
    // The parts go straight into the card's column (AenFrame), so mt="auto" keeps the
    // actions at the bottom of a card stretched to fill the band, and on the run screen they
    // can stay in view while a tall card scrolls under them (data-card-actions,
    // RunView.module.css).
    <>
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
        <StepSummaryLine step={step} />
      )}
      {showsOutput && <ShortOutput step={step} />}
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
      {/* The AI's answer above the actions, where its button was (#65, decision 8). */}
      {whereToLook && (
        <WhereToLookBox
          hint={whereToLook.hint}
          onGoToLine={whereToLook.onGoToLine}
          onCard
        />
      )}
      {/* The card's actions in one row; the reason opens below the row, not between them. */}
      <Group gap="xs" mt="auto" data-card-actions>
        {/* The reason is only on the page while open, so aria-controls only then. */}
        {reason && (
          <DisclosureButton
            open={reasonOpen}
            controls={reasonOpen ? reasonId : undefined}
            onToggle={() => setReasonOpen(!reasonOpen)}
          >
            Reason
          </DisclosureButton>
        )}
        {/* Only when the text is cut: a button that changes nothing is noise (#11,
              decision 4). The message is always on the page, so aria-controls always. */}
        {step.kind === "message" && messageCut && (
          <DisclosureButton
            open={messageOpen}
            controls={messageId}
            onToggle={() => setMessageOpen(!messageOpen)}
          >
            {messageOpen ? "Show less" : "Show more"}
          </DisclosureButton>
        )}
        {whereToLook && <WhereToLookButton hint={whereToLook.hint} />}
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
    </>
  );
}
