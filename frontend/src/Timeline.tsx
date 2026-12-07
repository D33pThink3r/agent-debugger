import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type SyntheticEvent,
} from "react";
import { Box, Slider, Tooltip, UnstyledButton } from "@mantine/core";
import { clamp, useElementSize } from "@mantine/hooks";
import { IconFlag, IconFlagFilled } from "@tabler/icons-react";
import { getAenTitle, isTask, stepNumber, type Aen } from "./aens";
import type { Flag } from "./api";
import { describeFlagSteps, firstFlagStep, flagLabel } from "./flags";
import { useHovered, type HoverStore } from "./hoverStore";
import { KINDS } from "./stepKinds";
import { getResult } from "./stepResults";
import { HAIRLINE, ICON, TARGET_SIZE, TIMELINE, WEIGHT } from "./theme";
import classes from "./Timeline.module.css";
import { getTimelineRows, waveBarHeight } from "./wave";
import { ResultStrip } from "./WaveMarks";

interface TimelineProps {
  aens: Aen[];
  centre: number; // the centre AEN's index
  hover: HoverStore; // the AEN under the pointer, here or on the graph
  onChange: (index: number) => void;
  flags: Flag[];
  onSelectFlag: (flag: Flag) => void;
}

// The room at each end of the bar, so the playhead's grip stays inside it.
// It is also half a target wide, so the first and last AEN, whose segments stop at the
// track's ends, still get a 24 px target with half a step's room (§1 Targets).
const INSET = Math.max(TIMELINE.grip, TARGET_SIZE) / 2;
// The wave, the strip and the notches under it.
const { stripTop: STRIP_TOP, height: DRAWING_HEIGHT } = getTimelineRows(0);

// How far a flag marker's target slides left so that all of it is inside the shown part
// of the timeline, [start, end] in the content's px, while its pole stays on the step at
// x. Its real span is x − flagPole to x − flagPole + 24. Null where it can't fit, so the
// marker is hidden rather than clipped (§1 Targets: 24 px). It slides at most as far as
// keeps the flag's cloth inside the target.
const FLAG_MAX_SHIFT = TARGET_SIZE - TIMELINE.flagPole - TIMELINE.flagCloth;
function getFlagShift(x: number, start: number, end: number): number | null {
  const left = x - TIMELINE.flagPole;
  const shift = Math.max(0, left + TARGET_SIZE - end);
  if (shift > FLAG_MAX_SHIFT || left - shift < start) return null;
  return shift;
}

// "Task", or a step's title and kind: what screen readers hear from the playhead.
function getTimelineLabel(aen: Aen): string {
  if (isTask(aen)) return getAenTitle(aen);
  return `${getAenTitle(aen)} · ${KINDS[aen.kind].label}`;
}

// Step numbers on the axis come every 1, 2, 5, 10, 20, 50 … steps: the smallest interval
// that leaves at least tickSpacing between two numbers.
function getTickInterval(pxPerAen: number): number {
  for (let magnitude = 1; ; magnitude *= 10) {
    for (const base of [1, 2, 5]) {
      if (base * magnitude * pxPerAen >= TIMELINE.tickSpacing) {
        return base * magnitude;
      }
    }
  }
}

// The timeline bar (#13). A wave of thin bars peaks at the playhead (Slider's thumb, the
// centre AEN); a strip under it shows each step's result. Clicking or dragging moves the
// centre, and so do ← → Home End on the playhead. When the run doesn't fit, the timeline
// is a window that slides to keep the playhead in the middle.
export function Timeline({
  aens,
  centre,
  hover,
  onChange,
  flags,
  onSelectFlag,
}: TimelineProps) {
  // Sets the hovered AEN; reading it is left to HoverMark and StepName.
  const onHover = hover.set;
  const { ref: viewportRef, width } = useElementSize<HTMLDivElement>();
  const contentRef = useRef<HTMLDivElement>(null);
  // In a window, dragging pans the wave under the playhead: where the pointer went down,
  // which AEN was the centre then, and whether it has moved since (else it's a tap).
  const pan = useRef<{ x: number; centre: number; moved: boolean } | null>(
    null,
  );
  const [panning, setPanning] = useState(false);
  // Whether the playhead has focus from the keyboard, not from a click.
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  // Whether a pointer is pressed on the timeline right now.
  const pressing = useRef(false);

  const last = aens.length - 1;
  // Each AEN's room if the whole run fits in the bar.
  const pxPerAenFitted = (width - 2 * INSET) / last;
  const windowed = width > 0 && pxPerAenFitted < TIMELINE.stepMin;
  const pxPerAen = windowed ? TIMELINE.stepMin : Math.max(0, pxPerAenFitted);
  const trackWidth = pxPerAen * last;
  const contentWidth = trackWidth + 2 * INSET;
  const playhead = centre * pxPerAen; // from the track's start
  // In a window the playhead stays in the middle on every step, even at the ends, and
  // the wave slides under it.
  const offset = windowed ? INSET + playhead - width / 2 : 0;
  const flagMarks = useMemo(() => {
    const starts = new Map<number, Flag[]>();
    const ticks = new Set<number>();
    let rows = 0;
    for (const flag of flags) {
      const step = firstFlagStep(flag);
      const stack = starts.get(step) ?? [];
      stack.push(flag);
      starts.set(step, stack);
      rows = Math.max(rows, stack.length);
      for (const position of flag.step_positions.slice(1))
        ticks.add(stepNumber(position));
    }
    return { starts, ticks: [...ticks], rows };
  }, [flags]);

  // Until the bar is measured there is nothing to draw; its height is fixed, so nothing
  // moves when the drawing appears.
  const barCount =
    trackWidth > TIMELINE.barPitch
      ? Math.floor(trackWidth / TIMELINE.barPitch) + 1
      : 0;
  // In a window, only the bars on screen are drawn, plus one screen on each side so a
  // jump's slide shows no gap (§4 browser performance). Without a window they all fit.
  const pitch = barCount > 1 ? trackWidth / (barCount - 1) : 0;
  const shownStart = offset - INSET - width; // in the track's px
  const shownEnd = offset - INSET + 2 * width;
  const firstBar = windowed ? Math.max(0, Math.floor(shownStart / pitch)) : 0;
  const lastBar = windowed
    ? Math.min(barCount - 1, Math.ceil(shownEnd / pitch))
    : barCount - 1;
  const bars = Array.from(
    { length: Math.max(0, lastBar - firstBar + 1) },
    (_, i) => {
      const barIndex = firstBar + i;
      const x = barIndex * pitch;
      const height = waveBarHeight(x - playhead);
      return {
        barIndex,
        x,
        scale: height / TIMELINE.waveHeight,
        played: x <= playhead,
      };
    },
  );
  // The strip, its notches and the marks are one per step and don't depend on the centre,
  // so they are built again only when the run or the scale changes (§4 browser performance).
  // A segment fills its step's room, cut at both ends of the track.
  const strip = useMemo(
    () => (
      <ResultStrip
        results={aens.map((aen) => getResult(aen))}
        centreOf={(index) => index * pxPerAen}
        perAen={pxPerAen}
        width={trackWidth}
        top={STRIP_TOP}
      />
    ),
    [aens, pxPerAen, trackWidth],
  );
  // Only the numbered marks: Slider draws every mark again on each move of the playhead,
  // and an unnumbered one shows nothing (.mark is hidden), so a long run's hundreds of
  // marks only slowed a drag (§4 browser performance). step={1} keeps the playhead on
  // whole AENs.
  const marks = useMemo(() => {
    if (pxPerAen <= 0) return [];
    const tickInterval = getTickInterval(pxPerAen);
    const numbered = [];
    for (let index = 0; index <= last; index += tickInterval) {
      // Step numbers are indexes: the task is 0, step N is N. A number too close to
      // either end would be cut in half, so it is left out.
      if (Math.min(index, last - index) * pxPerAen >= TIMELINE.tickSpacing / 2)
        numbered.push({ value: index, label: index });
    }
    return numbered;
  }, [pxPerAen, last]);

  // Whether a pointer is over the timeline. The hovered AEN can also come from the graph
  // (#15), which the timeline must leave alone.
  const pointerOver = useRef(false);

  // In a window the wave slides under a still pointer whenever the centre changes, so the
  // AEN under it is no longer the hovered one. The next pointer move sets it again.
  useEffect(() => {
    if (windowed && pointerOver.current) onHover(null);
  }, [centre, windowed, onHover]);

  // A pointer's x from the start of the whole run's content, or null before it is shown.
  function getContentX(clientX: number): number | null {
    const content = contentRef.current;
    return content ? clientX - content.getBoundingClientRect().left : null;
  }

  // The AEN at a pointer's place, or null before the bar is measured.
  function getIndexAt(clientX: number): number | null {
    const x = getContentX(clientX);
    if (x === null || pxPerAen <= 0) return null;
    return clamp(Math.round((x - INSET) / pxPerAen), 0, last);
  }

  // In a window, Slider's own drag would chase the sliding wave, so the window takes the
  // press before Slider sees it (capture phase) and pans instead.
  function blockSliderDrag(event: SyntheticEvent) {
    if (windowed) event.stopPropagation();
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    // The pointer takes over from the keyboard, so the playhead's name stops showing.
    setKeyboardFocus(false);
    // The press ends wherever the pointer is released, even off the timeline, where this
    // element doesn't hear it (Slider ends its own drag on the document too).
    pressing.current = true;
    const endPress = () => {
      pressing.current = false;
      document.removeEventListener("pointerup", endPress);
      document.removeEventListener("pointercancel", endPress);
    };
    document.addEventListener("pointerup", endPress);
    document.addEventListener("pointercancel", endPress);
    if (!windowed) {
      // Slider takes presses only on its track, so a press in the room at either end
      // lands on the first or last AEN here.
      const x = getContentX(event.clientX);
      const pressedIndex = getIndexAt(event.clientX);
      if (
        x !== null &&
        (x < INSET || x > contentWidth - INSET) &&
        pressedIndex !== null
      ) {
        onChange(pressedIndex);
      }
      return;
    }
    pan.current = { x: event.clientX, centre, moved: false };
    setPanning(true);
    onHover(null);
    event.currentTarget.setPointerCapture(event.pointerId);
    // Keep the keyboard on the timeline, as a press on Slider would.
    event.currentTarget.querySelector<HTMLElement>("[role=slider]")?.focus();
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    pointerOver.current = true;
    const start = pan.current;
    if (!start) {
      onHover(getIndexAt(event.clientX));
      return;
    }
    // The wave follows the pointer: dragging left brings later steps under the playhead.
    const steps = Math.round((start.x - event.clientX) / pxPerAen);
    if (steps !== 0) start.moved = true;
    onChange(clamp(start.centre + steps, 0, last));
  }

  function handlePointerUp(event: PointerEvent<HTMLDivElement>) {
    const start = pan.current;
    if (!start) return;
    pan.current = null;
    setPanning(false);
    // A tap without a drag jumps to the tapped step, like a click on the wave.
    const tapped = getIndexAt(event.clientX);
    if (!start.moved && tapped !== null) onChange(tapped);
  }

  function handlePointerCancel() {
    pan.current = null;
    setPanning(false);
  }

  return (
    <Box
      ref={viewportRef}
      className={classes.viewport}
      mod={{
        windowed,
        panning,
        "more-start": windowed && offset > 0,
        "more-end": windowed && offset + width < contentWidth,
      }}
      onMouseDownCapture={blockSliderDrag}
      onTouchStartCapture={blockSliderDrag}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onPointerLeave={() => {
        pointerOver.current = false;
        onHover(null);
      }}
      // A press moves focus into Slider too (its root, which hands arrow keys to the
      // playhead), and the browser can still call that focus visible when the last input
      // was a key, so focus during a press doesn't count.
      onFocus={(event) =>
        setKeyboardFocus(
          !pressing.current &&
            event.target.matches(":focus-visible:not(button)"),
        )
      }
      onKeyDown={(event) => {
        if (
          event.target instanceof HTMLElement &&
          !event.target.closest("button")
        ) {
          setKeyboardFocus(true);
        }
      }}
      onBlur={() => setKeyboardFocus(false)}
      style={{
        "--timeline-inset": `${INSET}px`,
        "--timeline-wave-height": `${TIMELINE.waveHeight}px`,
        "--timeline-drawing-height": `${DRAWING_HEIGHT}px`,
        "--timeline-axis-height": `${TIMELINE.axisHeight}px`,
        "--timeline-axis": HAIRLINE,
        "--timeline-playhead-width": `${TIMELINE.playheadWidth}px`,
        "--timeline-grip": `${TIMELINE.grip}px`,
        "--timeline-fade": `${TIMELINE.fade}px`,
        "--timeline-name-weight": WEIGHT.medium,
        "--timeline-flag-target": `${TARGET_SIZE}px`,
        "--timeline-flag-pole": `${TIMELINE.flagPole}px`,
        // One row is kept even before the flags load, so the timeline doesn't grow when
        // they arrive (§4 CLS). Only findings that share a start add rows.
        "--timeline-flag-height": `${Math.max(1, flagMarks.rows) * TARGET_SIZE}px`,
        "--timeline-tick-width": `${TIMELINE.evidenceTick.width}px`,
        "--timeline-tick-height": `${TIMELINE.evidenceTick.height}px`,
        "--timeline-tick-lift": `${TIMELINE.evidenceTick.lift}px`,
      }}
    >
      <div
        ref={contentRef}
        className={classes.content}
        style={{
          width: windowed ? contentWidth : undefined,
          translate: `${-offset}px 0`,
        }}
      >
        {flagMarks.rows > 0 && (
          <div className={classes.flags}>
            {flagMarks.ticks.map((step) => (
              <span
                key={step}
                className={classes.evidenceTick}
                style={{ left: INSET + step * pxPerAen }}
                aria-hidden
              />
            ))}
            {[...flagMarks.starts].map(([step, findings]) => {
              const x = INSET + step * pxPerAen;
              // Keyboard users can pan to the next window with the playhead or flag
              // buttons. Show a marker only where its whole target fits.
              const shift = getFlagShift(x, offset, offset + width);
              return (
                <div
                  className={classes.flagStack}
                  key={step}
                  style={
                    {
                      left: x,
                      "--flag-shift": `${shift ?? 0}px`,
                    } as CSSProperties
                  }
                  hidden={shift === null}
                >
                  {findings.map((flag) => {
                    const range = describeFlagSteps(flag);
                    const rejected = flag.verdict === "rejected";
                    const label = `Failure flag: ${flagLabel(flag).toLowerCase()}, ${range}${rejected ? ", rejected" : ""}`;
                    const FlagIcon = rejected ? IconFlag : IconFlagFilled;
                    return (
                      <Tooltip
                        key={flag.id}
                        label={label}
                        events={{ hover: true, focus: true, touch: false }}
                      >
                        <UnstyledButton
                          className={classes.flagMarker}
                          mod={{ rejected }}
                          aria-label={label}
                          onPointerDown={(event) => event.stopPropagation()}
                          onClick={() => onSelectFlag(flag)}
                        >
                          <FlagIcon {...ICON} aria-hidden />
                        </UnstyledButton>
                      </Tooltip>
                    );
                  })}
                </div>
              );
            })}
          </div>
        )}
        <svg
          className={classes.drawing}
          width={trackWidth}
          height={DRAWING_HEIGHT}
          aria-hidden
        >
          {bars.map((bar) => (
            <rect
              key={bar.barIndex}
              className={classes.waveBar}
              data-played={bar.played || undefined}
              x={bar.x - TIMELINE.barWidth / 2}
              y={0}
              width={TIMELINE.barWidth}
              height={TIMELINE.waveHeight}
              style={{ scale: `1 ${bar.scale}` }}
            />
          ))}
          {strip}
          <HoverMark hover={hover} pxPerAen={pxPerAen} />
        </svg>

        <Slider
          min={0}
          max={last}
          step={1}
          marks={marks}
          value={centre}
          onChange={onChange}
          // Slider's floating label would sit over the cards; the step's name shows in the
          // row of step numbers instead (below). Screen readers hear it from the playhead.
          label={null}
          thumbLabel="Timeline"
          thumbValueText={(index) => getTimelineLabel(aens[index])}
          classNames={{
            root: classes.root,
            trackContainer: classes.trackContainer,
            track: classes.track,
            bar: classes.fill,
            markWrapper: classes.markWrapper,
            mark: classes.mark,
            markLabel: classes.markLabel,
            thumb: classes.playhead,
          }}
        />

        <StepName
          hover={hover}
          aens={aens}
          // The playhead's AEN is named while a keyboard has it focused.
          focused={keyboardFocus ? centre : null}
          pxPerAen={pxPerAen}
          offset={offset}
          width={width}
        />
      </div>
    </Box>
  );
}

// The parts of the timeline that show the hovered AEN, each reading it on its own, so a
// move of the pointer re-renders them and not the wave, the flags and the playhead's
// marks (§4 browser performance).

// A darker bar on the hovered AEN; on the centre AEN the playhead covers it.
function HoverMark({
  hover,
  pxPerAen,
}: {
  hover: HoverStore;
  pxPerAen: number;
}) {
  const hovered = useHovered(hover);
  if (hovered === null) return null;
  return (
    <rect
      className={classes.hoverMark}
      x={hovered * pxPerAen - TIMELINE.playheadWidth / 2}
      y={0}
      width={TIMELINE.playheadWidth}
      height={TIMELINE.waveHeight}
    />
  );
}

// The AEN named at the marker: the one under the pointer, or else the playhead's while a
// keyboard has it focused (§1: timeline markers show a label on hover and focus).
function StepName({
  hover,
  aens,
  focused,
  pxPerAen,
  offset,
  width,
}: {
  hover: HoverStore;
  aens: Aen[];
  focused: number | null;
  pxPerAen: number;
  offset: number;
  width: number;
}) {
  const named = useHovered(hover) ?? focused;
  if (named === null) return null;
  // Near an edge of the bar the name lines up with that edge, so it isn't cut off.
  const namedX = INSET + named * pxPerAen - offset;
  const nameShift =
    namedX < TIMELINE.nameRoom
      ? "0"
      : namedX > width - TIMELINE.nameRoom
        ? "-100%"
        : "-50%";
  return (
    <div
      className={classes.stepName}
      style={{
        insetInlineStart: INSET + named * pxPerAen,
        translate: `${nameShift} 0`,
      }}
      aria-hidden
    >
      {getAenTitle(aens[named])}
    </div>
  );
}
