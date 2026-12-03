import {
  Fragment,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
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
import { getAenTitle, isTask, type Aen } from "./aens";
import { getEditSummary, type DiffLine, type EditDiff } from "./editDiff";
import classes from "./FullContent.module.css";
import { getArgLabel, parseFunctionCall } from "./functionCall";
import { usePopupSettings } from "./hooks";
import { KINDS } from "./stepKinds";
import { PreviousNextButtons, StepArrow } from "./StepNav";
import { plural } from "./text";
import {
  CODE_TEXT,
  ERROR_TEXT_COLOR,
  HAIRLINE,
  ICON,
  ICON_AT_FIRST_LINE,
  MUTED_COLOR,
  READING_WIDTH,
  RESULT_COLOR,
  RESULT_WASH,
  SUCCESS_TEXT_COLOR,
  TABULAR,
  WEIGHT,
  WRAP,
} from "./theme";

const { size: codeSize, lineHeight } = CODE_TEXT;

// Code in the popup is for reading at length (CODE_TEXT in theme.ts), with tabular figures so
// line numbers in tracebacks line up.
const CODE_PROPS = {
  block: true,
  bg: "transparent",
  p: 0,
  fz: codeSize,
  lh: lineHeight,
  style: { ...WRAP, ...TABULAR },
} as const;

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

// A space keeps an empty line from collapsing to zero height.
function showEmpty(line: string) {
  return line === "" ? " " : line;
}

interface CodeRowProps {
  marker: ReactNode; // the fixed first column: an icon or a diff sign
  word?: string; // hidden text that says what the row is, for screen readers
  text: string;
  style: CSSProperties; // the row's padding, tint and gap
  keyLine?: boolean; // the popup scrolls to the first key line
}

// A flex row, so a wrapped line hangs under its own text, not under the marker.
// Shared by key output lines and diff lines.
function CodeRow({ marker, word, text, style, keyLine }: CodeRowProps) {
  return (
    <span
      data-key-line={keyLine || undefined}
      style={{ display: "flex", ...style }}
    >
      {marker}
      <span style={{ minWidth: 0 }}>
        {word && <VisuallyHidden component="span">{word}</VisuallyHidden>}
        {showEmpty(text)}
      </span>
    </span>
  );
}

// One output line. A key line gets the badge's icon, a red bar and tint, and its kind as
// hidden text, so it never relies on colour alone (§1).
function OutputLine({ line, kind }: { line: string; kind?: KeyLineKind }) {
  const badge = kind && KEY_LINE_KINDS.find((k) => k.kind === kind);
  if (!badge)
    return <span style={{ display: "block" }}>{showEmpty(line)}</span>;

  return (
    <CodeRow
      keyLine
      marker={
        <badge.icon
          {...ICON}
          color={RESULT_COLOR.error}
          style={ICON_AT_FIRST_LINE}
          aria-hidden
        />
      }
      word={`${badge.lineLabel}: `}
      text={line}
      style={{
        gap: "var(--mantine-spacing-xs)",
        alignItems: "flex-start",
        padding: "2px var(--mantine-spacing-xs)",
        backgroundColor: RESULT_WASH.error,
        boxShadow: `inset 3px 0 0 ${RESULT_COLOR.error}`,
      }}
    />
  );
}

// Long output collapses its middle behind a fold row (Command AEN decisions #8).
// It starts expanded when the middle has a key line, so the popup still opens on it.
function OutputLines({
  lines,
  byLine,
}: {
  lines: string[];
  byLine: Map<number, KeyLineKind>;
}) {
  const hidden = getHiddenRange(lines.length);
  const hidesKeyLine =
    hidden != null &&
    [...byLine.keys()].some((i) => i >= hidden.start && i < hidden.end);
  const [expanded, setExpanded] = useState(hidden == null || hidesKeyLine);
  const restId = useId();

  // i is the line's number in the whole output, so byLine finds its kind.
  const row = (line: string, i: number) => (
    <OutputLine key={i} line={line} kind={byLine.get(i)} />
  );

  if (hidden == null) return <Code {...CODE_PROPS}>{lines.map(row)}</Code>;

  const count = hidden.end - hidden.start;
  // Below the fold: the hidden middle and the end, or only the end.
  const restFrom = expanded ? hidden.start : hidden.end;
  const Chevron = expanded ? IconChevronUp : IconChevronDown;
  return (
    // The fold row's hairlines group the lines, so the gap stays small (§2, not spacing alone).
    <Stack gap={4}>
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
    background: RESULT_WASH.success,
    color: SUCCESS_TEXT_COLOR,
  },
  "-": {
    background: RESULT_WASH.error,
    color: ERROR_TEXT_COLOR,
    word: "Removed: ",
  },
  " ": {},
};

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
    />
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

interface FullContentProps {
  aen: Aen;
  diff: EditDiff | null; // null when the AEN isn't an edit we can read
  total: number; // how many steps the run has; the task is not counted
  opened: boolean;
  onClose: () => void;
  returnFocusRef: RefObject<HTMLElement | null>; // focused again when the popup closes
  onPrevious: (() => void) | null; // null on the first AEN
  onNext: (() => void) | null; // null on the last AEN
}

// A popup, not a page: Esc, a click outside or the close button returns to the run.
export function FullContent({
  aen,
  diff,
  total,
  opened,
  onClose,
  returnFocusRef,
  onPrevious,
  onNext,
}: FullContentProps) {
  const { isPhone, closeButtonSize, motion } = usePopupSettings();
  // Only a step has a reason, a command, an output and a number.
  const step = isTask(aen) ? null : aen;
  const kind = KINDS[aen.kind];
  const title = step ? `${getAenTitle(step)} of ${total}` : getAenTitle(aen);
  const reason = step && getReason(step);
  const output = step && getOutputKeyLines(step);
  // The same exit code as the output, so exit 0 overrides "exit code N" lines here too.
  const stderr = step?.stderr ? getKeyLines(step.stderr, step.exit_code) : null;
  const scrollRef = useRef<HTMLDivElement>(null);

  // Each AEN opens on its first key line, the part worth reading; without one, at the top.
  // The frame waits for the popup's content to be in the page.
  useEffect(() => {
    if (!opened) return;
    const frame = requestAnimationFrame(() => {
      const first = scrollRef.current?.querySelector("[data-key-line]");
      if (first) first.scrollIntoView({ block: "center" });
      else scrollRef.current?.scrollTo({ top: 0 });
    });
    return () => cancelAnimationFrame(frame);
  }, [step?.position, opened]);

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

      <Box ref={scrollRef} p="md" style={{ overflowY: "auto", flex: 1 }}>
        {/* Announce only the title and kind on Previous or Next, not the whole output. */}
        <VisuallyHidden aria-live="polite">
          {title}, {kind.contentLabel}
        </VisuallyHidden>
        <Stack gap="md">
          {reason && (
            <Section label="Reason" icon={IconBulb}>
              <Text size="sm" style={WRAP}>
                {reason}
              </Text>
            </Section>
          )}
          {/* The code sits straight on the section's surface: the border already encloses it. */}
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
                maw={
                  !step || step.kind === "message" ? READING_WIDTH : undefined
                }
                style={WRAP}
              >
                {aen.text.trim()}
              </Text>
            )}
          </Section>
          {step?.output != null && output && (
            <Section
              label={kind.outputLabel}
              icon={IconCornerDownRight}
              meta={<KeyLineSummary counts={output.counts} />}
            >
              {step.output === "" ? (
                <Text size="sm" c="dimmed">
                  {kind.emptyOutput}
                </Text>
              ) : (
                // A new OutputLines per step, so Previous or Next starts it collapsed again.
                <OutputLines
                  key={step.position}
                  lines={output.lines}
                  byLine={output.byLine}
                />
              )}
            </Section>
          )}
          {/* Only when the source recorded stderr (decision 4); never guessed from the output.
              Named as a stream, not a result: many tools write normal progress to stderr.
              The red key-line summary in the header points out real errors. */}
          {step && stderr && (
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
          )}
        </Stack>
      </Box>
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
      onExitTransitionEnd={() => returnFocusRef.current?.focus()}
      size={isPhone ? "100%" : 920}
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
