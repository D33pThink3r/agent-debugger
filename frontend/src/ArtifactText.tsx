import { useEffect, useRef, useState } from "react";
import { Button, Code, Group, Stack, Text } from "@mantine/core";
import { getArtifact, type ReadableArtifact } from "./api";
import { ErrorMessage } from "./ErrorMessage";
import { StatusLine } from "./StatusLine";
import { CODE_TEXT, SECONDARY_BUTTON, WRAP } from "./theme";

// Finding a test's log line reads the largest page the backend serves (MAX_ARTIFACT_CHARS),
// so a line near the end of a long log takes few requests. The page-line index (pageLines)
// is built and read only by findLine, so it always counts pages of this size.
const LINE_PAGE = 200_000;
// The raw viewer shows smaller pages, since it has no height limit (§4 browser performance).
const VIEW_PAGE = 20_000;
const CONTEXT_LINES = 2;

interface Passage {
  text: string;
  pageCount?: number;
}

// Python slices the stored artifact by Unicode code points. Each request spans a
// fixed number of those characters, regardless of the returned JS string length.
async function readPage(
  runId: number,
  name: ReadableArtifact,
  offset: number,
  signal: AbortSignal,
): Promise<Passage> {
  const page = await getArtifact(runId, name, offset, VIEW_PAGE, signal);
  return {
    text: page.text,
    pageCount: Math.ceil(page.total_chars / VIEW_PAGE),
  };
}

// The recorded line with CONTEXT_LINES on each side. pageLines[i] is the number of the
// line page i (of LINE_PAGE characters) starts in; later tests resume from it.
async function findLine(
  runId: number,
  name: ReadableArtifact,
  line: number,
  signal: AbortSignal,
  pageLines?: number[],
): Promise<Passage> {
  // A page may start midway through its first line. Resume strictly before
  // the first context line so its complete text is always available.
  const firstPage = pageLines
    ? Math.max(
        0,
        pageLines.findLastIndex((first) => first < line - CONTEXT_LINES),
      )
    : 0;
  let number = pageLines?.[firstPage] ?? 1;
  const context: string[] = [];
  let fragment = "";
  for (let start = firstPage * LINE_PAGE; ; start += LINE_PAGE) {
    const page = await getArtifact(runId, name, start, LINE_PAGE, signal);
    const nextOffset =
      start + LINE_PAGE < page.total_chars ? start + LINE_PAGE : undefined;
    const lines = page.text.split("\n");
    lines[0] = fragment + lines[0];
    fragment = nextOffset === undefined ? "" : lines.pop()!;
    for (const current of lines) {
      if (number >= line - CONTEXT_LINES) context.push(current);
      if (number === line + CONTEXT_LINES) return { text: context.join("\n") };
      number++;
    }
    if (nextOffset === undefined) {
      if (number <= line) throw new Error("Recorded line unavailable");
      return { text: context.join("\n") };
    }
    // Earlier lines can be counted without retaining their text across requests.
    if (number < line - CONTEXT_LINES) fragment = "";
    if (pageLines) pageLines[start / LINE_PAGE + 1] = number;
  }
}

export function RecordedText({ children }: { children: string }) {
  return (
    <Code block fz={CODE_TEXT.size} lh={CODE_TEXT.lineHeight} style={WRAP}>
      {children}
    </Code>
  );
}

interface ArtifactProps {
  runId: number;
  name: ReadableArtifact;
  line?: number;
  pageLines?: number[];
}

function PassageView({
  runId,
  name,
  line,
  pageLines,
  keepFocus,
}: ArtifactProps & { keepFocus: () => void }) {
  const [offset, setOffset] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [passage, setPassage] = useState<Passage | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setFailed(false);
    (line === undefined
      ? readPage(runId, name, offset, controller.signal)
      : findLine(runId, name, line, controller.signal, pageLines)
    ).then(
      (result) => {
        if (controller.signal.aborted) return;
        setPassage(result);
        setLoading(false);
      },
      () => {
        if (controller.signal.aborted) return;
        setFailed(true);
        setLoading(false);
      },
    );
    return () => controller.abort();
  }, [runId, name, offset, line, pageLines, attempt]);
  const pageNumber = offset / VIEW_PAGE + 1;
  const pageCount = passage?.pageCount ?? 1;
  const canAdvance = !loading && !failed && pageNumber < pageCount;
  return (
    <Stack gap="xs" aria-busy={loading}>
      {line !== undefined && (
        <Text size="sm">Evaluation log · Line {line}</Text>
      )}
      {loading && !passage && <StatusLine>Loading recorded text …</StatusLine>}
      {failed && (
        <ErrorMessage
          onRetry={() => {
            keepFocus();
            setAttempt((n) => n + 1);
          }}
        >
          Couldn’t load the recorded text.
        </ErrorMessage>
      )}
      {/* The page shown stays while the next one loads, and the pager's own status line
          says so, so the Previous and Next buttons don't move under the pointer (§4 CLS). */}
      {!failed && passage && <RecordedText>{passage.text}</RecordedText>}
      {pageCount > 1 && (
        <Group gap="xs">
          <Button
            {...SECONDARY_BUTTON}
            aria-disabled={!offset || loading}
            data-disabled={!offset || loading || undefined}
            onClick={() => offset && !loading && setOffset(offset - VIEW_PAGE)}
          >
            Previous page
          </Button>
          <Button
            {...SECONDARY_BUTTON}
            aria-disabled={!canAdvance}
            data-disabled={!canAdvance || undefined}
            onClick={() => canAdvance && setOffset(offset + VIEW_PAGE)}
          >
            Next page
          </Button>
          {/* After both buttons, so its changing width moves neither. */}
          <StatusLine size="sm">
            {loading
              ? "Loading page …"
              : !failed && `Page ${pageNumber} of ${pageCount}`}
          </StatusLine>
        </Group>
      )}
    </Stack>
  );
}

// A test id with a break opportunity after each separator (::, / and .), so on a narrow
// screen it wraps between its parts rather than inside a word, and its first part stays on
// the line of the disclosure triangle. It marks each break with a NUL rather than splitting
// with a lookbehind, which Safari before 16.4 can't parse.
export function breakAtSeparators(id: string) {
  return id
    .replace(/(::|\/|\.)/g, "$1\u0000")
    .split("\u0000")
    .flatMap((part, index) => (index ? [<wbr key={index} />, part] : [part]));
}

// id is the disclosure's, so the evidence list can open and scroll to it (RunEvaluation).
export function ArtifactText({
  label,
  id,
  ...props
}: ArtifactProps & { label: string; id?: string }) {
  const [open, setOpen] = useState(false);
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const summaryRef = useRef<HTMLElement>(null);
  // Try again goes away while the text loads again. A focus on it moves to the summary
  // first, which stays, so it doesn't drop to the page (§1 keyboard).
  function keepFocus() {
    if (detailsRef.current?.contains(document.activeElement))
      summaryRef.current?.focus();
  }
  return (
    <details
      ref={detailsRef}
      id={id}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary ref={summaryRef} style={WRAP}>
        <Text
          span
          size="sm"
          ff={props.line === undefined ? undefined : "monospace"}
        >
          {props.line === undefined ? label : breakAtSeparators(label)}
        </Text>
      </summary>
      {open && <PassageView {...props} keepFocus={keepFocus} />}
    </details>
  );
}
