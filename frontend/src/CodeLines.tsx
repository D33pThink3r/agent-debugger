import type { CSSProperties, ReactNode } from "react";
import { VisuallyHidden } from "@mantine/core";
import { KEY_LINE_KINDS, type KeyLineKind } from "./aenDetails";
import {
  CODE_TEXT,
  ICON,
  ICON_AT_FIRST_LINE,
  RESULT_COLOR,
  RESULT_WASH,
  TABULAR,
  WRAP,
} from "./theme";

// Lines of code and output as the Full content popup shows them, in their own module so the
// homepage's drawing of a failing step (#44) marks its error line the same way.

// Code in the popup is for reading at length (CODE_TEXT in theme.ts), with tabular figures so
// line numbers in tracebacks line up. Props for Mantine's Code.
export const CODE_PROPS = {
  block: true,
  bg: "transparent",
  p: 0,
  fz: CODE_TEXT.size,
  lh: CODE_TEXT.lineHeight,
  style: { ...WRAP, ...TABULAR },
} as const;

// A space keeps an empty line from collapsing to zero height.
function showEmpty(line: string) {
  return line === "" ? " " : line;
}

interface CodeRowProps {
  marker: ReactNode; // the fixed first column: an icon or a diff sign
  word?: string; // hidden text that says what the row is, for screen readers
  text: string;
  children?: ReactNode; // shown instead of text, such as a diff line with marked words
  style: CSSProperties; // the row's padding, tint and gap
  keyLine?: boolean; // the popup scrolls to the first key line
}

// A flex row, so a wrapped line hangs under its own text, not under the marker.
// Shared by key output lines and diff lines.
export function CodeRow({
  marker,
  word,
  text,
  children,
  style,
  keyLine,
}: CodeRowProps) {
  return (
    <span
      data-key-line={keyLine || undefined}
      style={{ display: "flex", ...style }}
    >
      {marker}
      <span style={{ minWidth: 0 }}>
        {word && <VisuallyHidden component="span">{word}</VisuallyHidden>}
        {text === "" ? showEmpty(text) : (children ?? text)}
      </span>
    </span>
  );
}

// One output line. A key line gets the badge's icon, a red bar and tint, and its kind as
// hidden text, so it never relies on colour alone (§1).
export function OutputLine({
  line,
  kind,
}: {
  line: string;
  kind?: KeyLineKind;
}) {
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
