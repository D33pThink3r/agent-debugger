import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import {
  Box,
  Code,
  Group,
  Modal,
  Paper,
  Stack,
  Text,
  VisuallyHidden,
  useMantineTheme,
} from "@mantine/core";
import {
  useMediaQuery,
  useReducedMotion,
  useWindowEvent,
} from "@mantine/hooks";
import {
  IconAlertTriangle,
  IconBulb,
  IconCornerDownRight,
  type TablerIcon,
} from "@tabler/icons-react";
import {
  getOutputKeyLines,
  getReason,
  KEY_LINE_KINDS,
  type KeyLineKind,
} from "./aenDetails";
import { getAenTitle, type Aen, type AenKind } from "./aens";
import { getEditSummary, type DiffLine, type EditDiff } from "./editDiff";
import { KIND_ICONS } from "./stepKinds";
import { PhoneNav, StepArrow } from "./StepNav";
import { CODE_TEXT, HAIRLINE, ICON, READING_WIDTH, WRAP } from "./theme";

const { size: codeSize, lineHeight } = CODE_TEXT;

// What the main block holds for each kind. A message has no command, so it shows its text.
const CONTENT_LABELS: Record<AenKind, string> = {
  command: "Command",
  function_call: "Arguments",
  edit: "Change",
  message: "Message",
  user_input: "User input",
};

// Code in the popup is for reading at length (CODE_TEXT in theme.ts), with tabular figures so
// line numbers in tracebacks line up.
const CODE_PROPS = {
  block: true,
  bg: "transparent",
  p: 0,
  fz: codeSize,
  lh: lineHeight,
  style: { ...WRAP, fontVariantNumeric: "tabular-nums" },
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
        <Icon {...ICON} color="var(--mantine-color-dimmed)" aria-hidden />
        <Text component="h3" size="sm" fw={500} lh={lineHeight} m={0}>
          {label}
        </Text>
        {meta && <Box ml="auto">{meta}</Box>}
      </Group>
      <Box p="sm">{children}</Box>
    </Box>
  );
}

// One output line. A key line gets the badge's icon, a red bar and tint, and its kind as
// hidden text, so it never relies on colour alone (§1).
function OutputLine({ line, kind }: { line: string; kind?: KeyLineKind }) {
  // A space keeps an empty line from collapsing to zero height.
  const text = line === "" ? " " : line;
  const badge = kind && KEY_LINE_KINDS.find((k) => k.kind === kind);
  if (!badge) return <span style={{ display: "block" }}>{text}</span>;

  return (
    <span
      data-key-line
      // A flex row, so a wrapped key line hangs under its text, not under the icon.
      style={{
        display: "flex",
        gap: "var(--mantine-spacing-xs)",
        alignItems: "flex-start",
        padding: "2px var(--mantine-spacing-xs)",
        backgroundColor: "var(--mantine-color-negative-0)",
        boxShadow: "inset 3px 0 0 var(--mantine-color-negative-7)",
      }}
    >
      <badge.icon
        {...ICON}
        color="var(--mantine-color-negative-7)"
        style={{ flexShrink: 0, marginTop: 2 }}
        aria-hidden
      />
      <span style={{ minWidth: 0 }}>
        <VisuallyHidden component="span">{badge.lineLabel}: </VisuallyHidden>
        {text}
      </span>
    </span>
  );
}

// How a diff line looks and reads. The sign and the hidden word carry the meaning, and the
// tint only supports them (§1 never colour alone). A line that didn't change has none.
const DIFF_STYLES: Record<
  DiffLine["sign"],
  { background?: string; color?: string; word?: string }
> = {
  "+": {
    background: "var(--mantine-color-positive-0)",
    color: "var(--mantine-color-positive-8)",
    word: "Added: ",
  },
  "-": {
    background: "var(--mantine-color-negative-0)",
    color: "var(--mantine-color-negative-8)",
    word: "Removed: ",
  },
  " ": {},
};

// One diff line: a fixed column for the sign, so a wrapped line hangs under its own text.
// No red bar or icon, so removed code doesn't look like a key line.
function DiffRow({ line }: { line: DiffLine }) {
  const { background, color, word } = DIFF_STYLES[line.sign];
  // A space keeps an empty line from collapsing to zero height.
  const text = line.text === "" ? " " : line.text;

  return (
    <span
      style={{
        display: "flex",
        padding: "0 4px",
        backgroundColor: background,
      }}
    >
      <span aria-hidden style={{ width: "2ch", flexShrink: 0, color }}>
        {line.sign}
      </span>
      <span style={{ minWidth: 0 }}>
        {word && <VisuallyHidden component="span">{word}</VisuallyHidden>}
        {text}
      </span>
    </span>
  );
}

// What else a reader must know before trusting a diff (§3 honesty). Missing old lines are
// already in the section's header.
function getDiffNotes(diff: EditDiff): string[] {
  const notes: string[] = [];
  if (diff.noOutput) {
    notes.push("No output recorded, so the edit may not have been applied");
  }
  if (diff.origin === "reconstructed") {
    notes.push(
      "Old lines come from an earlier step, so they may be out of date",
    );
  }
  return notes;
}

// An edit's file, notes and lines. The notes come first, so they are read first.
function DiffContent({ diff }: { diff: EditDiff }) {
  return (
    <Stack gap="sm">
      <Stack gap={4}>
        {diff.path === null ? (
          <Text size="sm">File not recorded</Text>
        ) : (
          <Text ff="monospace" size="sm" style={WRAP}>
            {diff.path}
          </Text>
        )}
        {/* The loudest note: without it, the tinted rows look like a real change
            (§2 visual hierarchy, §1 icon with text). */}
        {diff.rejected && (
          <Group gap={4} wrap="nowrap">
            <IconAlertTriangle
              {...ICON}
              color="var(--mantine-color-negative-7)"
              style={{ flexShrink: 0 }}
              aria-hidden
            />
            <Text size="sm" fw={500}>
              The edit was rejected, so the file didn't change
            </Text>
          </Group>
        )}
        {getDiffNotes(diff).map((note) => (
          <Text key={note} size="sm" c="dimmed">
            {note}
          </Text>
        ))}
      </Stack>
      {diff.lines.length === 0 ? (
        <Text size="sm" c="dimmed">
          No changed lines
        </Text>
      ) : (
        <Code {...CODE_PROPS}>
          {diff.lines.map((line, i) => (
            <DiffRow key={i} line={line} />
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
        <Group key={badge.kind} gap={4} wrap="nowrap">
          <badge.icon
            {...ICON}
            color="var(--mantine-color-negative-8)"
            aria-hidden
          />
          <Text size="xs" lh={lineHeight} c="negative.8">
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
  const theme = useMantineTheme();
  const isPhone = useMediaQuery(`(max-width: ${theme.breakpoints.sm})`);
  const reduceMotion = useReducedMotion();
  // Only a step has a reason, a command, an output and a number.
  const step = aen.kind === "user_input" ? null : aen;
  const title = step ? `${getAenTitle(step)} of ${total}` : getAenTitle(aen);
  const reason = step && getReason(step);
  const output = step && getOutputKeyLines(step);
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
        <Modal.Title fw={600}>{title}</Modal.Title>
        {/* 44 px on a phone, where it is the only way out of the full-screen popup. */}
        <Modal.CloseButton
          size={isPhone ? "xl" : "md"}
          aria-label="Close full content"
        />
      </Group>

      <Box ref={scrollRef} p="md" style={{ overflowY: "auto", flex: 1 }}>
        {/* Announce only the title and kind on Previous or Next, not the whole output. */}
        <VisuallyHidden aria-live="polite">
          {title}, {CONTENT_LABELS[aen.kind]}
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
            label={CONTENT_LABELS[aen.kind]}
            icon={KIND_ICONS[aen.kind]}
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
            ) : step?.command != null ? (
              <Code {...CODE_PROPS}>{step.command}</Code>
            ) : (
              // The task is long prose, so its lines stop at a readable length.
              <Text maw={step ? undefined : READING_WIDTH} style={WRAP}>
                {aen.text}
              </Text>
            )}
          </Section>
          {step?.output != null && output && (
            <Section
              label="Output"
              icon={IconCornerDownRight}
              meta={<KeyLineSummary counts={output.counts} />}
            >
              {step.output === "" ? (
                <Text c="dimmed">No output</Text>
              ) : (
                <Code {...CODE_PROPS}>
                  {output.lines.map((line, i) => (
                    <OutputLine
                      key={i}
                      line={line}
                      kind={output.byLine.get(i)}
                    />
                  ))}
                </Code>
              )}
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
          <PhoneNav onPrevious={onPrevious} onNext={onNext} />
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
      // The app's one easing curve (theme.ts); no motion when the user asks.
      transitionProps={{
        duration: reduceMotion ? 0 : 200,
        timingFunction: theme.other.easing,
      }}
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
