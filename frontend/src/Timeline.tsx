import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type SyntheticEvent,
} from "react";
import { Box, Slider } from "@mantine/core";
import { clamp, useElementSize } from "@mantine/hooks";
import { getAenTitle, isTask, type Aen } from "./aens";
import { KINDS } from "./stepKinds";
import { getResult, getResultInk } from "./stepResults";
import { HAIRLINE, HAIRLINE_INK, TARGET_SIZE, TIMELINE, WEIGHT } from "./theme";
import classes from "./Timeline.module.css";

interface TimelineProps {
  aens: Aen[];
  centre: number; // the centre AEN's index
  hovered: number | null; // the AEN under the pointer
  onChange: (index: number) => void;
  onHover: (index: number | null) => void;
}

// The room at each end of the bar, so the playhead's grip stays inside it.
// It is also half a target wide, so the first and last AEN, whose segments stop at the
// track's ends, still get a 24 px target with half a step's room (§1 Targets).
const INSET = Math.max(TIMELINE.grip, TARGET_SIZE) / 2;
const STRIP_TOP = TIMELINE.waveHeight + TIMELINE.stripGap;
const STRIP_BOTTOM = STRIP_TOP + TIMELINE.stripHeight;
// The wave, the strip and the notches under it.
const DRAWING_HEIGHT = STRIP_BOTTOM + TIMELINE.notch;

// "Task", or a step's title and kind: what screen readers hear from the playhead.
function getTimelineLabel(aen: Aen): string {
  if (isTask(aen)) return getAenTitle(aen);
  return `${getAenTitle(aen)} · ${KINDS[aen.kind].label}`;
}

// The Gaussian over a distance in px from the playhead: 1 there, near 0 far away.
function gaussian(distance: number): number {
  return Math.exp(-(distance ** 2) / (2 * TIMELINE.sigma ** 2));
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
  hovered,
  onChange,
  onHover,
}: TimelineProps) {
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
      const height =
        TIMELINE.barMin +
        gaussian(x - playhead) * (TIMELINE.waveHeight - TIMELINE.barMin);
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
  const strip = useMemo(() => {
    // A segment fills its step's room, cut at both ends of the track, with a gap between.
    const segments = aens.map((aen, index) => {
      const start = Math.max(0, (index - 0.5) * pxPerAen);
      const end = Math.min(trackWidth, (index + 0.5) * pxPerAen);
      return {
        x: start + TIMELINE.segmentGap / 2,
        width: Math.max(0, end - start - TIMELINE.segmentGap),
        result: getResult(aen),
      };
    });
    return (
      <g>
        {segments.map((segment, index) => (
          <rect
            key={index}
            x={segment.x}
            y={STRIP_TOP}
            width={segment.width}
            height={TIMELINE.stripHeight}
            fill={segment.result ? getResultInk(segment.result) : HAIRLINE_INK}
          />
        ))}
        {/* A notch under each error, so an error reads apart without its colour. */}
        {segments.map((segment, index) => {
          if (segment.result !== "error") return null;
          const x = index * pxPerAen;
          return (
            <polygon
              key={index}
              points={`${x - TIMELINE.notch},${STRIP_BOTTOM} ${x + TIMELINE.notch},${STRIP_BOTTOM} ${x},${DRAWING_HEIGHT}`}
              fill={getResultInk("error")}
            />
          );
        })}
      </g>
    );
  }, [aens, pxPerAen, trackWidth]);
  const marks = useMemo(() => {
    const tickInterval = pxPerAen > 0 ? getTickInterval(pxPerAen) : 0;
    return aens.map((_, index) => ({
      value: index,
      // Step numbers are indexes: the task is 0, step N is N. A number too close to
      // either end would be cut in half, so it is left out.
      label:
        tickInterval > 0 &&
        index % tickInterval === 0 &&
        Math.min(index, last - index) * pxPerAen >= TIMELINE.tickSpacing / 2
          ? index
          : undefined,
    }));
  }, [aens, pxPerAen, last]);

  // The AEN named at the marker: the one under the pointer, or else the playhead's while
  // a keyboard has it focused (§1: timeline markers show a label on hover and focus).
  const named = hovered ?? (keyboardFocus ? centre : null);
  // Near an edge of the bar the name lines up with that edge, so it isn't cut off.
  const namedX = named === null ? 0 : INSET + named * pxPerAen - offset;
  const nameShift =
    namedX < TIMELINE.nameRoom
      ? "0"
      : namedX > width - TIMELINE.nameRoom
        ? "-100%"
        : "-50%";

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
          !pressing.current && event.target.matches(":focus-visible"),
        )
      }
      onKeyDown={() => setKeyboardFocus(true)}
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
          {/* On the centre AEN the playhead covers it. */}
          {hovered !== null && (
            <rect
              className={classes.hoverMark}
              x={hovered * pxPerAen - TIMELINE.playheadWidth / 2}
              y={0}
              width={TIMELINE.playheadWidth}
              height={TIMELINE.waveHeight}
            />
          )}
        </svg>

        <Slider
          min={0}
          max={last}
          step={1}
          marks={marks}
          restrictToMarks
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

        {named !== null && (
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
        )}
      </div>
    </Box>
  );
}
