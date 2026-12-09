import {
  Fragment,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import {
  Box,
  Code,
  Group,
  Modal,
  Paper,
  Stack,
  Text,
  UnstyledButton,
  VisuallyHidden,
  useMantineTheme,
} from "@mantine/core";
import { useWindowEvent } from "@mantine/hooks";
import {
  IconAlertTriangle,
  IconBulb,
  IconChevronDown,
  IconChevronUp,
  IconCornerDownRight,
  IconCornerDownRightDouble,
  type TablerIcon,
} from "@tabler/icons-react";
import {
  getHiddenRange,
  getKeyLines,
  getOutputKeyLines,
  getReason,
  KEY_LINE_KINDS,
  type KeyLineKind,
} from "./aenDetails";
import { EditPath } from "./AenContent";
import { CODE_PROPS, CodeRow, OutputLine } from "./CodeLines";
import { getAenTitle, isTask, type Aen } from "./aens";
import { getEditSummary, type DiffLine, type EditDiff } from "./editDiff";
import classes from "./FullContent.module.css";
import { getArgLabel, parseFunctionCall } from "./functionCall";
import { usePopupSettings } from "./hooks";
import { KINDS } from "./stepKinds";
import { PreviousNextButtons, StepArrow } from "./StepNav";
import { plural } from "./text";
import type { HintState } from "./useHint";
import { WhereToLookBox } from "./WhereToLook";
import {
  CODE_TEXT,
  DIFF_COLOR,
  ERROR_TEXT_COLOR,
  FULL_CONTENT_WIDTH,
  HAIRLINE,
  ICON,
  MUTED_COLOR,
  READING_WIDTH,
  RESULT_COLOR,
  WEIGHT,
  WRAP,
} from "./theme";

const { size: codeSize, lineHeight } = CODE_TEXT;

// An enclosed region with a labelled header strip: a border groups each section,
// not spacing alone (design principles §2, Gestalt grouping).
function Section({
  label,
  icon: Icon,
  meta,
  children,
}: {
  label: string;
  icon: TablerIcon;
  meta?: ReactNode; // shown at the right of the header, like "1 error"
  children: ReactNode;
}) {
  const theme = useMantineTheme();
  return (
    <Box
      component="section"
      bg={theme.other.surface}
      style={{
        border: HAIRLINE,
        borderRadius: "var(--mantine-radius-md)",
        overflow: "hidden",
      }}
    >
      <Group gap="xs" px="sm" py="xs" style={{ borderBottom: HAIRLINE }}>
        <Icon {...ICON} color={MUTED_COLOR} aria-hidden />
        <Text component="h3" size="sm" fw={WEIGHT.medium} lh={lineHeight} m={0}>
          {label}
        </Text>
        {meta && <Box ml="auto">{meta}</Box>}
      </Group>
      <Box p="sm">{children}</Box>
    </Box>
  );
}

// Long output collapses its middle behind a fold row (Command AEN decisions #8).
// It starts expanded when the middle has a key line, or the line the AI names (#65), so the
// popup still opens on it.
function OutputLines({
  lines,
  byLine,
  lookLine = null,
  lookRequest = 0,
}: {
  lines: string[];
  byLine: Map<number, KeyLineKind>;
  lookLine?: number | null; // the line the AI names, from 0
  // Counts the presses of "Go to line" in this popup (#65): each opens the output if the
  // person collapsed it again, then scrolls to the line, so the button never does nothing.
  lookRequest?: number;
}) {
  const hidden = getHiddenRange(lines.length);
  const inHidden = (i: number) =>
    hidden != null && i >= hidden.start && i < hidden.end;
  const hidesMarkedLine =
    [...byLine.keys()].some(inHidden) ||
    (lookLine !== null && inHidden(lookLine));
  const [expanded, setExpanded] = useState(hidden == null || hidesMarkedLine);
  const restId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  // Two steps, so the scroll happens after the opened lines are on the page.
  const seenRequest = useRef(lookRequest);
  const [scrollPending, setScrollPending] = useState(false);
  useEffect(() => {
    if (lookRequest === seenRequest.current) return;
    seenRequest.current = lookRequest;
    setExpanded(true);
    setScrollPending(true);
  }, [lookRequest]);
  useEffect(() => {
    if (!scrollPending) return;
    setScrollPending(false);
    rootRef.current
      ?.querySelector("[data-look-line]")
      ?.scrollIntoView({ block: "center" });
  }, [scrollPending]);

  // i is the line's number in the whole output, so byLine finds its kind.
  const row = (line: string, i: number) => (
    <OutputLine
      key={i}
      line={line}
      kind={byLine.get(i)}
      lookHere={i === lookLine}
    />
  );

  if (hidden == null)
    return (
      <Box ref={rootRef}>
        <Code {...CODE_PROPS}>{lines.map(row)}</Code>
      </Box>
    );

  const count = hidden.end - hidden.start;
  // Below the fold: the hidden middle and the end, or only the end.
  const restFrom = expanded ? hidden.start : hidden.end;
  const Chevron = expanded ? IconChevronUp : IconChevronDown;
  return (
    // The fold row's hairlines group the lines, so the gap stays small (§2, not spacing alone).
    <Stack ref={rootRef} gap={4}>
      <Code {...CODE_PROPS}>{lines.slice(0, hidden.start).map(row)}</Code>
      {/* Stays in place when clicked, so keyboard focus doesn't jump (WCAG 2.4.3).
          A disclosure, like the card's key-line badges: aria-expanded and aria-controls
          tell screen readers whether the lines below show and where they are.
          Type from CODE_TEXT, so the row reads as part of the output (§2, type defined once). */}
      <UnstyledButton
        className={classes.fold}
        fz={codeSize}
        lh={lineHeight}
        aria-expanded={expanded}
        aria-controls={restId}
        onClick={() => setExpanded((e) => !e)}
      >
        <Chevron {...ICON} aria-hidden />
        <span>
          {expanded
            ? `Hide ${plural(count, "line")}`
            : `Show ${plural(count, "more line")}`}
        </span>
      </UnstyledButton>
      <Code {...CODE_PROPS} id={restId}>
        {lines.slice(restFrom).map((line, i) => row(line, restFrom + i))}
      </Code>
    </Stack>
  );
}

// How a diff line looks and reads. The sign and the hidden word carry the meaning, and the
// tint only supports them (§1 never colour alone). A line that didn't change has none.
const DIFF_STYLES: Record<
  DiffLine["sign"],
  { background?: string; color?: string; word?: string }
> = {
  "+": {
    background: DIFF_COLOR.added.wash,
    color: DIFF_COLOR.added.sign,
  },
  "-": {
    background: DIFF_COLOR.removed.wash,
    color: DIFF_COLOR.removed.sign,
    word: "Removed: ",
  },
  " ": {},
};

// The changed words of a line that pairs with a similar one. <del> and <ins> tell screen
// readers what was removed or added. Unchanged parts stay plain text.
function MarkedWords({ line }: { line: DiffLine }) {
  const Mark = line.sign === "-" ? "del" : "ins";
  return line.segments?.map((segment, i) =>
    segment.changed ? (
      <Mark key={i} className={classes[Mark]}>
        {segment.text}
      </Mark>
    ) : (
      <Fragment key={i}>{segment.text}</Fragment>
    ),
  );
}

// One diff line: a fixed column for the sign, so a wrapped line hangs under its own text.
// No red bar or icon, so removed code doesn't look like a key line. Without the old lines,
// a "+" line may only be repeated, so its hidden word is "New" instead of "Added".
function DiffRow({ line, addedWord }: { line: DiffLine; addedWord: string }) {
  const { background, color } = DIFF_STYLES[line.sign];
  const word = line.sign === "+" ? addedWord : DIFF_STYLES[line.sign].word;

  return (
    <CodeRow
      marker={
        <span aria-hidden style={{ width: "2ch", flexShrink: 0, color }}>
          {line.sign}
        </span>
      }
      word={word}
      text={line.text}
      style={{ padding: "0 4px", backgroundColor: background }}
    >
      {line.segments && <MarkedWords line={line} />}
    </CodeRow>
  );
}

// A function call as a list of names and values: the tool first, then each argument with
// the same readable name as on the card. The call as the agent wrote it stays below, dimmed,
// so nothing the parser did is hidden.
function FunctionCallContent({ command }: { command: string }) {
  const call = parseFunctionCall(command);
  const rows = [
    { label: "Tool", value: call.name, empty: false },
    ...call.args.map((arg) => ({
      label: getArgLabel(arg.name),
      value: arg.value,
      empty: false,
    })),
    // In the list, not below it, so it lines up and is read as one pair (§1 semantics).
    ...(call.args.length === 0
      ? [{ label: "Arguments", value: "None", empty: true }]
      : []),
  ];
  return (
    <Stack gap="sm">
      {/* A description list: screen readers announce each name with its value. Rows are
          8 px apart, more than the lines of one wrapped value, so each row reads as one
          (§2 Gestalt). Names and values use CODE_TEXT's line height, so a name starts on
          its value's first line, and the values match the popup's other code (§2 tokens). */}
      <Box
        component="dl"
        m={0}
        style={{
          display: "grid",
          gridTemplateColumns: "max-content minmax(0, 1fr)",
          columnGap: "var(--mantine-spacing-md)",
          rowGap: "var(--mantine-spacing-xs)",
        }}
      >
        {rows.map((row, i) => (
          <Fragment key={i}>
            <Text component="dt" size="sm" lh={lineHeight} c="dimmed">
              {row.label}
            </Text>
            <Text
              component="dd"
              m={0}
              fz={codeSize}
              lh={lineHeight}
              ff={row.empty ? "text" : "monospace"}
              c={row.empty ? "dimmed" : undefined}
              style={WRAP}
            >
              {row.value}
            </Text>
          </Fragment>
        ))}
      </Box>
      {/* Quiet through colour and position, not a smaller code size (unslop: type). It keeps
          every line, so a call the parser read only the first line of is shown whole. */}
      <Text size="xs" c="dimmed">
        As called:{" "}
        <Text span ff="monospace" fz={codeSize} style={WRAP}>
          {command.trim()}
        </Text>
      </Text>
    </Stack>
  );
}

// An edit's file, notes and lines. The notes come first, so they are read first.
function DiffContent({ diff }: { diff: EditDiff }) {
  // Whether the file or the old lines come from an earlier step, not the edit's own output.
  const fromEarlierStep = diff.pathGuessed || diff.origin === "reconstructed";
  return (
    <Stack gap="sm">
      <Stack gap="xxs">
        <EditPath diff={diff} overflow="wrap" />
        {/* The loudest note: without it, the tinted rows look like a real change
            (§2 visual hierarchy, §2 icons with text). */}
        {diff.applied === "no" && (
          <Group gap="xxs" wrap="nowrap">
            <IconAlertTriangle
              {...ICON}
              color={RESULT_COLOR.error}
              style={{ flexShrink: 0 }}
              aria-hidden
            />
            <Text size="sm" fw={WEIGHT.medium}>
              The edit was rejected, so the file didn't change
            </Text>
          </Group>
        )}
        {/* One quiet note, not one per guess (§2 visual hierarchy). A guessed file
            is also marked "(guessed)" next to the path. */}
        {fromEarlierStep && (
          <Text size="sm" c="dimmed">
            Some of this comes from an earlier step, so it may be out of date
          </Text>
        )}
      </Stack>
      {diff.lines.length === 0 ? (
        <Text size="sm" c="dimmed">
          No changed lines
        </Text>
      ) : (
        <Code {...CODE_PROPS}>
          {diff.lines.map((line, i) => (
            <DiffRow
              key={i}
              line={line}
              addedWord={diff.removed === null ? "New: " : "Added: "}
            />
          ))}
        </Code>
      )}
    </Stack>
  );
}

// The card's badges repeated in the Output header, so a long output says up front
// that a key line is inside. negative.8 on white is about 7.6:1 (§1 contrast).
function KeyLineSummary({ counts }: { counts: Map<KeyLineKind, number> }) {
  if (counts.size === 0) return null;

  return (
    <Group gap="sm" wrap="nowrap">
      {KEY_LINE_KINDS.filter((k) => counts.has(k.kind)).map((badge) => (
        <Group key={badge.kind} gap="xxs" wrap="nowrap">
          <badge.icon {...ICON} color={ERROR_TEXT_COLOR} aria-hidden />
          <Text size="xs" lh={lineHeight} c={ERROR_TEXT_COLOR}>
            {badge.badge(counts.get(badge.kind) ?? 0)}
          </Text>
        </Group>
      ))}
    </Group>
  );
}

// A step's title in the popup, with the run's step count: "Step 7 of 40", or "Task".
export function getFullContentTitle(aen: Aen, total: number): string {
  return isTask(aen) ? getAenTitle(aen) : `${getAenTitle(aen)} of ${total}`;
}

interface FullContentBodyProps {
  aen: Aen;
  diff: EditDiff | null; // null when the AEN isn't an edit we can read
  opened: boolean;
  whereToLook?: WhereToLook; // the centre step's AI hint (#65); the comparison has none
  openAtLook: boolean; // opened from "Go to line": scroll to the line the AI names
}

// One AEN's sections, in their own scroll box, on the run page. The comparison lines up two
// runs' sections instead (ComparedFullContent, #20).
function FullContentBody({
  aen,
  diff,
  opened,
  whereToLook,
  openAtLook,
}: FullContentBodyProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  useOpenOnKeyLine(scrollRef, aen, opened, openAtLook);
  // "Go to line" inside the popup: the output opens if it was collapsed again, then scrolls
  // to the line (OutputLines' lookRequest).
  const [lookRequest, setLookRequest] = useState(0);
  const sections = getFullContentSections(
    aen,
    diff,
    whereToLook && {
      hint: whereToLook.hint,
      onGoToLine: () => setLookRequest((count) => count + 1),
      lookRequest,
    },
  );
  return (
    <Box ref={scrollRef} p="md" className={classes.body}>
      <Stack gap="md">
        {SECTION_SLOTS.map(
          (slot) =>
            sections[slot] && <Fragment key={slot}>{sections[slot]}</Fragment>,
        )}
      </Stack>
    </Box>
  );
}

// Each AEN opens on its first key line, the part worth reading; without one, at the top of
// its scroll box. Opened from "Go to line" (#65), it opens on the line the AI names instead.
// The frame waits for the popup's content to be in the page. `aen`: the AEN shown, or one of
// them (the comparison's popup, #20), so Previous and Next scroll again.
export function useOpenOnKeyLine(
  scrollRef: RefObject<HTMLElement | null>,
  aen: Aen | null,
  opened: boolean,
  atLookLine = false,
) {
  useEffect(() => {
    if (!opened) return;
    const frame = requestAnimationFrame(() => {
      const box = scrollRef.current;
      const first =
        (atLookLine ? box?.querySelector("[data-look-line]") : null) ??
        box?.querySelector("[data-key-line]");
      if (first) first.scrollIntoView({ block: "center" });
      else box?.scrollTo({ top: 0 });
    });
    return () => cancelAnimationFrame(frame);
  }, [scrollRef, aen, opened, atLookLine]);
}

// The centre step's AI hint (#65), as Full content and the card show it.
export interface WhereToLook {
  hint: HintState;
  onGoToLine: (line: number) => void;
  lookRequest?: number; // in the popup: the presses of its "Go to line" (OutputLines)
}

// The full content's sections, in this order. Two compared runs' sections (#20) line up by
// it, Reason beside Reason and output beside output.
export const SECTION_SLOTS = ["reason", "content", "output", "stderr"] as const;
export type SectionSlot = (typeof SECTION_SLOTS)[number];

// One AEN's sections by their slot, null where it has none: its reason, its content, its
// output and its stderr. With whereToLook (the run page, not the comparison: #65, Where to
// look decision 12), the output starts with the AI's answer and marks the line it names.
export function getFullContentSections(
  aen: Aen,
  diff: EditDiff | null,
  whereToLook?: WhereToLook,
): Record<SectionSlot, ReactNode> {
  // Only a step has a reason, a command, an output and a number.
  const step = isTask(aen) ? null : aen;
  const kind = KINDS[aen.kind];
  const reason = step && getReason(step);
  const output = step && getOutputKeyLines(step);
  // The same exit code as the output, so exit 0 overrides "exit code N" lines here too.
  const stderr = step?.stderr ? getKeyLines(step.stderr, step.exit_code) : null;
  // The answer's line is numbered from 1 over the output's lines; OutputLines counts from 0.
  const view = whereToLook?.hint.view;
  const lookLine = view?.kind === "done" ? view.hint.line - 1 : null;

  return {
    reason: reason && (
      <Section label="Reason" icon={IconBulb}>
        <Text size="sm" style={WRAP}>
          {reason}
        </Text>
      </Section>
    ),
    // The code sits straight on the section's surface: the border already encloses it.
    content: (
      <Section
        label={kind.contentLabel}
        icon={kind.icon}
        meta={
          diff && (
            <Text size="xs" lh={lineHeight} c="dimmed">
              {getEditSummary(diff)}
            </Text>
          )
        }
      >
        {diff ? (
          <DiffContent diff={diff} />
        ) : step?.kind === "function_call" && step.command != null ? (
          <FunctionCallContent command={step.command} />
        ) : step?.command != null ? (
          <Code {...CODE_PROPS}>{step.command}</Code>
        ) : (
          // The task and a message are prose, so their lines stop at a readable length.
          // A message shows whole here, never cut: the popup is the details on demand
          // (Message decisions #11, decision 5). Trimmed like the card's text, so blank
          // lines around it don't show as space here but not there (decision 6).
          <Text
            maw={!step || step.kind === "message" ? READING_WIDTH : undefined}
            style={WRAP}
          >
            {aen.text.trim()}
          </Text>
        )}
      </Section>
    ),
    output: step?.output != null && output && (
      <Section
        label={kind.outputLabel}
        icon={IconCornerDownRight}
        meta={<KeyLineSummary counts={output.counts} />}
      >
        <Stack gap="sm">
          {whereToLook && (
            <WhereToLookBox
              hint={whereToLook.hint}
              onGoToLine={whereToLook.onGoToLine}
            />
          )}
          {step.output === "" ? (
            <Text size="sm" c="dimmed">
              {kind.emptyOutput}
            </Text>
          ) : (
            // A new OutputLines per step, so Previous or Next starts it collapsed again, and
            // per answer, so a line the AI names in the collapsed middle opens it.
            <OutputLines
              key={`${step.position}:${lookLine ?? ""}`}
              lines={output.lines}
              byLine={output.byLine}
              lookLine={lookLine}
              lookRequest={whereToLook?.lookRequest}
            />
          )}
        </Stack>
      </Section>
    ),
    // Only when the source recorded stderr (decision 4); never guessed from the output.
    // Named as a stream, not a result: many tools write normal progress to stderr. The red
    // key-line summary in the header points out real errors.
    stderr: step && stderr && (
      <Section
        label="Standard error (stderr)"
        icon={IconCornerDownRightDouble}
        meta={<KeyLineSummary counts={stderr.counts} />}
      >
        <OutputLines
          key={step.position}
          lines={stderr.lines}
          byLine={stderr.byLine}
        />
      </Section>
    ),
  };
}

interface FullContentPopupProps {
  title: string;
  announcement: string; // read out on Previous or Next, in place of the whole content
  opened: boolean;
  onClose: () => void;
  returnFocusRef: RefObject<HTMLElement | null>; // focused again when the popup closes
  onPrevious: (() => void) | null; // null when there is no AEN that way
  onNext: (() => void) | null;
  // After it has closed and the focus is back, such as to forget the row it showed (#20).
  onClosed?: () => void;
  width: number; // in px, from sm up; a phone's popup fills the screen
  notice?: ReactNode; // a row under the title, such as "The runs diverge here" (#20)
  children: ReactNode; // the panel's content: one AEN's sections, or two runs' (#20)
}

// The full content popup's frame: its title and close button, Previous and Next (arrows
// beside the panel, buttons under it on a phone, ← and → on the keyboard). A popup, not a
// page: Esc, a click outside or the close button returns to the run.
export function FullContentPopup({
  title,
  announcement,
  opened,
  onClose,
  returnFocusRef,
  onPrevious,
  onNext,
  onClosed,
  width,
  notice,
  children,
}: FullContentPopupProps) {
  const { isPhone, closeButtonSize, motion } = usePopupSettings();

  // ← and → move between AENs while the popup is open.
  useWindowEvent("keydown", (event) => {
    if (
      !opened ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return;
    if (event.key === "ArrowLeft" && onPrevious) onPrevious();
    if (event.key === "ArrowRight" && onNext) onNext();
  });

  const panel = (
    <Paper
      radius={isPhone ? 0 : "lg"}
      // A fixed height, so the panel and the arrows don't jump between short and long steps.
      h={isPhone ? "100dvh" : "90dvh"}
      style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0 }}
    >
      <Group
        justify="space-between"
        wrap="nowrap"
        px="md"
        py="sm"
        style={{ borderBottom: HAIRLINE }}
      >
        <Modal.Title fw={WEIGHT.strong}>{title}</Modal.Title>
        <Modal.CloseButton
          size={closeButtonSize}
          aria-label="Close full content"
        />
      </Group>
      {notice && (
        <Box px="md" py="xs" style={{ borderBottom: HAIRLINE }}>
          {notice}
        </Box>
      )}
      {/* Only the title and what changed are announced on Previous or Next, not the whole
          output. */}
      <VisuallyHidden aria-live="polite">{announcement}</VisuallyHidden>
      {children}
      {/* The panel's last row, below the scroll box: the same bottom edge as the run
          screen's bar, so it stays put between short and long steps. */}
      {isPhone && (
        <Box
          p="md"
          style={{
            flexShrink: 0,
            borderTop: HAIRLINE,
          }}
        >
          <PreviousNextButtons onPrevious={onPrevious} onNext={onNext} />
        </Box>
      )}
    </Paper>
  );

  return (
    <Modal.Root
      opened={opened}
      onClose={onClose}
      // Mantine would return focus to the button that opened the popup, but after
      // Previous or Next that button is gone; the current step's button gets it (§1 keyboard).
      returnFocus={false}
      onExitTransitionEnd={() => {
        returnFocusRef.current?.focus();
        onClosed?.();
      }}
      size={isPhone ? "100%" : width}
      fullScreen={isPhone}
      transitionProps={motion}
    >
      <Modal.Overlay />
      {/* The content box is see-through, so the arrows can sit outside the white panel. */}
      <Modal.Content
        bg="transparent"
        style={{ overflow: "visible", maxHeight: "none", boxShadow: "none" }}
      >
        {isPhone ? (
          panel
        ) : (
          <Group wrap="nowrap" align="center" gap="md">
            <StepArrow direction="previous" onClick={onPrevious} onOverlay />
            {panel}
            <StepArrow direction="next" onClick={onNext} onOverlay />
          </Group>
        )}
      </Modal.Content>
    </Modal.Root>
  );
}

interface FullContentProps {
  aen: Aen;
  diff: EditDiff | null; // null when the AEN isn't an edit we can read
  total: number; // how many steps the run has; the task is not counted
  opened: boolean;
  onClose: () => void;
  returnFocusRef: RefObject<HTMLElement | null>; // focused again when the popup closes
  onPrevious: (() => void) | null; // null on the first AEN
  onNext: (() => void) | null; // null on the last AEN
  whereToLook?: WhereToLook; // the centre step's AI hint (#65)
  openAtLook?: boolean; // opened from "Go to line": open on the line the AI names
}

// One AEN's full content, on the run page.
export function FullContent({
  aen,
  diff,
  total,
  whereToLook,
  openAtLook = false,
  ...popup
}: FullContentProps) {
  const title = getFullContentTitle(aen, total);
  return (
    <FullContentPopup
      title={title}
      announcement={`${title}, ${KINDS[aen.kind].contentLabel}`}
      width={FULL_CONTENT_WIDTH.single}
      {...popup}
    >
      <FullContentBody
        aen={aen}
        diff={diff}
        opened={popup.opened}
        whereToLook={whereToLook}
        openAtLook={openAtLook}
      />
    </FullContentPopup>
  );
}
