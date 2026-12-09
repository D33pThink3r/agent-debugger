import {
  type Ref,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Button,
  Group,
  px,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Text,
  Title,
  useMantineTheme,
} from "@mantine/core";
import { useElementSize, useMergedRef } from "@mantine/hooks";
import {
  defaultRangeExtractor,
  useWindowVirtualizer,
} from "@tanstack/react-virtual";
import { AenCard } from "./AenCard";
import type { Comparison, Run, Step, StepPair } from "./api";
import { useLocation, useSearchParams } from "react-router";
import { ComparedFullContent } from "./ComparedFullContent";
import {
  Columns,
  DivergeHere,
  TaskHeading,
  DivergenceLabel,
  EmptySlot,
  Mark,
  MissingItem,
} from "./ComparisonParts";
import {
  describeMissingStep,
  describePair,
  findStepRow,
  getPairPosition,
  getRunName,
  isDifference,
  RUN_SIDES,
  type RunSide,
} from "./comparison";
import { useMotion } from "./hooks";
import { readCompareStep } from "./routes";
import { Panel } from "./RunOverview";
import { OpenRunLink, RunMark, RunResultLine } from "./RunTableParts";
import { StatusLine } from "./StatusLine";
import { plural } from "./text";
import {
  ALIGN_START,
  COMPARISON,
  LIST_OVERSCAN,
  SIDE_BY_SIDE,
  TABULAR,
  WEIGHT,
} from "./theme";
import classes from "./ComparisonView.module.css";

type PairFilter = "all" | "differences";

const PAIR_FILTERS: { value: PairFilter; label: string }[] = [
  { value: "all", label: "All steps" },
  { value: "differences", label: "Differences only" },
];

// One run's side of a row: its step's card, with the run page's "Full content" button,
// which opens both runs' full content on this row; or the empty slot across from a step
// only the other run has.
function Side({
  step,
  side,
  onOpenFull,
  fullContentRef,
}: {
  step: Step | null;
  side: RunSide;
  onOpenFull: () => void;
  fullContentRef?: Ref<HTMLButtonElement>;
}) {
  return step ? (
    <AenCard
      aen={step}
      faded={false}
      withSummary
      onOpenFull={onOpenFull}
      fullContentRef={fullContentRef}
    />
  ) : (
    <EmptySlot>
      <MissingItem side={side} />
    </EmptySlot>
  );
}

// One column's header: the run's name, its result and step count, and a link to its run
// page.
function ColumnHeader({ run, side }: { run: Run; side: RunSide }) {
  return (
    <Stack gap="xxs" miw={0} align="flex-start">
      <Group gap="xs">
        <RunMark side={side} />
        <OpenRunLink runId={run.id} hiddenLabel={getRunName(side)} />
      </Group>
      <RunResultLine solved={run.solved} stepCount={run.steps.length} />
    </Stack>
  );
}

// The comparison before both runs are chosen (ComparePage): Run A's and Run B's columns with
// empty slots where their steps will be, so the page shows what choosing the runs brings.
// Decorative only (aria-hidden): the dropdowns above say what to do.
export function EmptyComparison() {
  return (
    <Stack gap="sm" aria-hidden>
      <Columns
        header
        a={
          <div>
            <RunMark side={0} />
          </div>
        }
        b={
          <div>
            <RunMark side={1} />
          </div>
        }
      />
      {Array.from({ length: COMPARISON.placeholderRows }, (_, row) => (
        <Columns
          key={row}
          a={<EmptySlot />}
          b={<EmptySlot />}
          minHeight={COMPARISON.rowEstimate}
        />
      ))}
    </Stack>
  );
}

// How many frames a jump may take to set its row under the column headers (about half a
// second), as rows drawn on the way are measured and move it.
const JUMP_FRAMES = 30;

// Each run's steps by their position, as the pairs name them.
function byPosition(run: Run): Map<number, Step> {
  return new Map(run.steps.map((step) => [step.position, step]));
}

// Two runs of one task side by side (#20): A on the left, B on the right, their steps
// aligned by the backend (#19), one pair per row, and the first divergence marked. Overview
// first, the rows below (§2 dashboards).
export function ComparisonView({
  runs,
  comparison,
}: {
  runs: Run[];
  comparison: Comparison;
}) {
  const theme = useMantineTheme();
  const motion = useMotion();
  const steps = useMemo(() => runs.map(byPosition), [runs]);
  const { pairs, first_divergence } = comparison;
  const divergence = first_divergence === null ? null : pairs[first_divergence];
  const differing = pairs.filter(isDifference).length;
  const [filter, setFilter] = useState<PairFilter>("all");
  const shown = filter === "all" ? pairs : pairs.filter(isDifference);
  const divergenceIndex = divergence === null ? -1 : shown.indexOf(divergence);
  // The row the last jump landed on (jumpTo): it takes the focus.
  const [landing, setLanding] = useState<StepPair | null>(null);
  const landingIndex = landing === null ? -1 : shown.indexOf(landing);
  // Both runs' full content (#20): the row it shows, and the side whose card opened it, so
  // the focus returns to that card's "Full content" button when it closes. The row stays
  // through the popup's closing transition, then is forgotten, so a later filter doesn't
  // keep an unrelated row rendered.
  const [full, setFull] = useState<{ index: number; side: RunSide } | null>(
    null,
  );
  const [fullOpen, setFullOpen] = useState(false);
  // A new address closes the popup: while the next runs load, this view stays faded and
  // out of reach, and the popup, outside it, must not stay open over it (§2 error
  // prevention).
  const { key: locationKey } = useLocation();
  useEffect(() => {
    setFullOpen(false);
  }, [locationKey]);
  const fullContentRef = useRef<HTMLButtonElement>(null);
  const fullPair = full === null ? undefined : shown[full.index];

  // The rows' place in the page, measured again whenever what is above them changes height
  // (a panel wraps, a font arrives), so the window's scroll finds the rows. The column
  // headers' height, so a jump puts a row just under them.
  const overview = useElementSize();
  const listRef = useRef<HTMLOListElement>(null);
  const [scrollMargin, setScrollMargin] = useState(0);
  useLayoutEffect(() => {
    const list = listRef.current;
    if (list)
      setScrollMargin(list.getBoundingClientRect().top + window.scrollY);
  }, [overview.height]);
  const header = useElementSize();
  // The column headers' element itself, so a jump can measure where they end on screen.
  const headerRef = useRef<HTMLDivElement>(null);
  const headerRefs = useMergedRef(header.ref, headerRef);
  const rowGap = px(theme.spacing.sm) as number;

  const virtualizer = useWindowVirtualizer({
    count: shown.length,
    estimateSize: () => COMPARISON.rowEstimate,
    gap: rowGap,
    overscan: LIST_OVERSCAN,
    scrollMargin,
    // Under the navbar and the column headers, with a row's gap above it.
    scrollPaddingStart: theme.other.headerHeight + header.height + rowGap,
    // The divergence's row, the row a jump landed on and the row whose full content is open
    // stay rendered off screen too, so the focus a jump moved there isn't lost when it
    // scrolls away, and the focus can return to the card when the popup closes (§1 keyboard).
    rangeExtractor: (range) => {
      const indexes = defaultRangeExtractor(range);
      const kept = [divergenceIndex, landingIndex, full?.index ?? -1].filter(
        (index) =>
          index >= 0 && index < range.count && !indexes.includes(index),
      );
      return [...indexes, ...kept].sort((x, y) => x - y);
    },
  });

  // A jump ("Jump to divergence", or choosing a phase, #63) scrolls its row into view, then
  // moves the focus to it once it is rendered, so a keyboard continues from there (§1
  // keyboard). If "Differences only" hides that row, all rows are shown first, so the jump
  // never fails.
  const [jumpPending, setJumpPending] = useState(false);
  const [focusPending, setFocusPending] = useState(false);
  useEffect(() => {
    if (!jumpPending || landingIndex === -1) return;
    virtualizer.scrollToIndex(landingIndex, { align: "start" });
    setJumpPending(false);
    setFocusPending(true);
  }, [jumpPending, landingIndex, virtualizer]);
  //
  // The first scroll lands where the rows' guessed heights put the row (COMPARISON.rowEstimate),
  // but rows above it that were never drawn can be much taller, so it can land rows short. So
  // once the row is drawn, each frame measures where its top is against the column headers'
  // bottom and scrolls by the difference, until it sits there, can't get closer (the page's
  // end) or JUMP_FRAMES pass. Then the focus moves to it.
  const items = virtualizer.getVirtualItems();
  useEffect(() => {
    if (!focusPending) return;
    let frame = 0;
    let frames = 0;
    let lastOff: number | null = null;
    // A touch, the wheel or a key while it settles hands the scroll back to the visitor, so a
    // jump never pulls against a finger on a phone (§2 user control): it stops where it is.
    let interrupted = false;
    const interrupt = () => {
      interrupted = true;
    };
    const INTERRUPTS = ["touchstart", "wheel", "keydown"] as const;
    for (const type of INTERRUPTS) {
      window.addEventListener(type, interrupt, { passive: true });
    }
    const finish = (row: HTMLElement | null | undefined) => {
      row?.focus({ preventScroll: true });
      setFocusPending(false);
    };
    const settle = () => {
      frames += 1;
      const row = listRef.current?.querySelector<HTMLElement>("[data-landing]");
      const headerBottom = headerRef.current?.getBoundingClientRect().bottom;
      if (row && headerBottom !== undefined) {
        const off = row.getBoundingClientRect().top - (headerBottom + rowGap);
        const settled =
          interrupted ||
          Math.abs(off) <= 1 ||
          (lastOff !== null && Math.abs(off - lastOff) <= 1) ||
          frames >= JUMP_FRAMES;
        if (settled) return finish(row);
        lastOff = off;
        // The list's own scroll stops, so it doesn't pull back to where its guess was.
        virtualizer.cancelScroll();
        window.scrollBy({ top: off });
      } else if (interrupted || frames >= JUMP_FRAMES) {
        // The row never came: the jump ends without a focus, so the next one can start.
        return finish(null);
      }
      frame = window.requestAnimationFrame(settle);
    };
    frame = window.requestAnimationFrame(settle);
    return () => {
      window.cancelAnimationFrame(frame);
      for (const type of INTERRUPTS) {
        window.removeEventListener(type, interrupt);
      }
    };
    // One measuring loop per jump: the rows it draws on the way don't start it again.
  }, [focusPending]);

  function jumpTo(pair: StepPair) {
    if (filter === "differences" && !isDifference(pair)) setFilter("all");
    setLanding(pair);
    setJumpPending(true);
  }

  function jumpToDivergence() {
    if (divergence !== null) jumpTo(divergence);
  }

  // The phases view opens this view at a run's step (?run=B&step=12, #63): its row, with the
  // focus on it, once for each address, also after a reload. Only a new address jumps, so
  // nothing else can take the focus away or turn "Differences only" off. Steps count from 1,
  // positions from 0. A step the run doesn't have (an address typed or kept from older phases)
  // leaves the view at its top and says so (§2 visibility of system status).
  const [searchParams] = useSearchParams();
  const asked = readCompareStep(searchParams);
  const askedRow =
    asked === null ? -1 : findStepRow(pairs, asked.side, asked.step - 1);
  const missingStep =
    asked !== null && askedRow === -1
      ? describeMissingStep(asked.side, asked.step)
      : null;
  const jumpedFor = useRef<string | null>(null);
  useEffect(() => {
    if (jumpedFor.current === locationKey) return;
    jumpedFor.current = locationKey;
    if (askedRow !== -1) jumpTo(pairs[askedRow]);
  });

  function getStep(pair: StepPair, side: RunSide): Step | null {
    const position = getPairPosition(pair, side);
    return position === null ? null : (steps[side].get(position) ?? null);
  }

  function openFull(index: number, side: RunSide) {
    setFull({ index, side });
    setFullOpen(true);
  }

  // Previous or Next in the popup: the next row keeps the side that opened it, unless that
  // run has no step there.
  function moveFull(index: number) {
    if (full === null) return;
    const side =
      getStep(shown[index], full.side) !== null
        ? full.side
        : (RUN_SIDES.find((other) => other !== full.side) ?? full.side);
    setFull({ index, side });
  }

  return (
    <Stack gap="sm">
      <Stack ref={overview.ref} gap="lg">
        <TaskHeading run={runs[0]} />

        <SimpleGrid {...SIDE_BY_SIDE}>
          <Panel title="First divergence">
            {divergence === null ? (
              <Text size="xl" fw={WEIGHT.strong}>
                {pairs.length === 0
                  ? "None: neither run has steps"
                  : "None: the runs do the same steps"}
              </Text>
            ) : (
              <Group justify="space-between" gap="sm">
                <Text component="div" size="xl">
                  <DivergenceLabel>{describePair(divergence)}</DivergenceLabel>
                </Text>
                {/* Neutral, so the coral is left to the divergence it jumps to (§2 visual
                    hierarchy). */}
                <Button variant="default" onClick={jumpToDivergence}>
                  Jump to divergence
                </Button>
              </Group>
            )}
          </Panel>
          <Panel title="Rows that differ">
            <Text size="xl" fw={WEIGHT.strong} style={TABULAR}>
              {differing} of {pairs.length}
            </Text>
          </Panel>
        </SimpleGrid>

        {/* Named as the phases view is, so the view shown is said, not only the other one on
            the button (§2 visibility of system status). */}
        <Stack gap="sm">
          <Title order={2} fz="h3">
            Steps
          </Title>
          <SegmentedControl
            aria-label="Show rows"
            data={PAIR_FILTERS}
            value={filter}
            onChange={(value) => setFilter(value as PairFilter)}
            transitionDuration={motion.duration}
            transitionTimingFunction={motion.timingFunction}
            style={ALIGN_START}
          />
          {/* How many rows are listed; "Rows that differ" above already counts them against
              the whole. */}
          <StatusLine>{plural(shown.length, "row")}</StatusLine>
          {/* Always in the page, so its words are announced when they come (§1 live
              updates). */}
          <StatusLine size="sm">{missingStep ?? ""}</StatusLine>
        </Stack>
      </Stack>

      <div ref={headerRefs} className={classes.header}>
        <Columns
          header
          a={<ColumnHeader run={runs[0]} side={0} />}
          b={<ColumnHeader run={runs[1]} side={1} />}
        />
      </div>

      {/* One list of rows, A beside B, so both columns scroll together and stay lined up.
          Only the rows on screen are in the page (§4 long lists), so each says where it is
          in the whole list. */}
      <ol
        ref={listRef}
        aria-label="Steps of both runs, side by side"
        className={classes.list}
        style={{ height: virtualizer.getTotalSize() }}
      >
        {items.map((item) => {
          const pair = shown[item.index];
          const isDivergence = item.index === divergenceIndex;
          const isLanding = item.index === landingIndex;
          const renderSide = (side: RunSide) => (
            <Side
              step={getStep(pair, side)}
              side={side}
              onOpenFull={() => openFull(item.index, side)}
              fullContentRef={
                full?.index === item.index && full.side === side
                  ? fullContentRef
                  : undefined
              }
            />
          );
          return (
            <li
              key={item.key}
              data-index={item.index}
              data-landing={isLanding || undefined}
              ref={virtualizer.measureElement}
              tabIndex={isDivergence || isLanding ? -1 : undefined}
              aria-setsize={shown.length}
              aria-posinset={item.index + 1}
              className={classes.row}
              style={{
                transform: `translateY(${item.start - virtualizer.options.scrollMargin}px)`,
              }}
            >
              <div className={isDivergence ? classes.divergence : undefined}>
                {isDivergence && (
                  <DivergeHere className={classes.divergenceLabel} />
                )}
                <Columns
                  a={renderSide(0)}
                  mark={<Mark match={pair.match} />}
                  b={renderSide(1)}
                />
              </div>
            </li>
          );
        })}
      </ol>

      {full !== null && fullPair && (
        <ComparedFullContent
          runs={runs}
          pair={fullPair}
          steps={RUN_SIDES.map((side) => getStep(fullPair, side))}
          opened={fullOpen}
          onClose={() => setFullOpen(false)}
          returnFocusRef={fullContentRef}
          onClosed={() => setFull(null)}
          onPrevious={full.index > 0 ? () => moveFull(full.index - 1) : null}
          onNext={
            full.index < shown.length - 1
              ? () => moveFull(full.index + 1)
              : null
          }
        />
      )}
    </Stack>
  );
}
