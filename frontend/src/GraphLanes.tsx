import { useRef, useState, type KeyboardEvent, type Ref } from "react";
import { Box, Text } from "@mantine/core";
import { useViewport } from "@xyflow/react";
import { getLaneTop, toScreen } from "./graphShapes";
import type { Lane } from "./provenance";
import { plural } from "./text";
import { GRAPH } from "./theme";
import classes from "./GraphLanes.module.css";

// Where a lane's row starts on screen and how tall it is: the lane's node with half the
// gap above and below it, so the rows tile without a gap.
function useLaneRow(lane: number): { top: number; height: number } {
  const viewport = useViewport();
  return {
    top: toScreen(viewport, { x: 0, y: getLaneTop(lane) }).y,
    height: GRAPH.laneHeight * viewport.zoom,
  };
}

// The highlighted lane (#51), decided by the graph (the pointer wins over the focus), and
// what the names report as the pointer and the focus move over them.
export interface LaneHighlight {
  highlighted: number | null;
  onHover: (lane: number | null) => void;
  onFocus: (lane: number | null) => void;
}

interface LaneLabelsProps {
  lanes: Lane[];
  stepCounts: number[];
  width: number;
  centreLane: number; // the first Tab lands on the centre AEN's lane
  highlight: LaneHighlight;
  onEscape: () => void; // returns the focus to the centre node
}

// The lane names, in a column at the left edge that the graph slides under, like a frozen
// first column. They follow the graph up and down and with the zoom. Hovering or focusing
// one highlights its lane (#51). They are one tab stop, before the nodes as they are left
// of them: ↑ ↓ move between them and Esc returns to the centre node (§1 keyboard). A
// list, not buttons, since a click does nothing else.
export function LaneLabels({
  lanes,
  stepCounts,
  width,
  centreLane,
  highlight,
  onEscape,
}: LaneLabelsProps) {
  // The lane name in the tab order: the focused one while the focus is in the list.
  const [focused, setFocused] = useState<number | null>(null);
  const tabStop = focused ?? centreLane;
  const items = useRef<(HTMLDivElement | null)[]>([]);

  function focusLane(lane: number) {
    setFocused(lane);
    highlight.onFocus(lane);
  }

  function onKeyDown(event: KeyboardEvent, index: number) {
    if (event.key === "Escape") {
      event.preventDefault();
      onEscape();
      return;
    }
    let target: number | null = null;
    if (event.key === "ArrowUp") target = Math.max(index - 1, 0);
    if (event.key === "ArrowDown")
      target = Math.min(index + 1, lanes.length - 1);
    if (target === null) return;
    event.preventDefault();
    items.current[target]?.focus();
  }

  return (
    <Box
      className={classes.laneLabels}
      style={{ "--lane-label-width": `${width}px` }}
      role="list"
      aria-label="Lanes"
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget)) return;
        setFocused(null);
        highlight.onFocus(null);
      }}
    >
      {lanes.map((lane, index) => (
        <LaneLabel
          key={lane.key}
          index={index}
          lane={lane}
          ref={(element) => {
            items.current[index] = element;
          }}
          accessibleName={`${lane.label}, ${plural(stepCounts[index], "step")}`}
          tabStop={index === tabStop}
          highlighted={index === highlight.highlighted}
          onFocus={() => focusLane(index)}
          onKeyDown={(event) => onKeyDown(event, index)}
          onMouseEnter={() => highlight.onHover(index)}
          onMouseLeave={() => highlight.onHover(null)}
        />
      ))}
    </Box>
  );
}

interface LaneLabelProps {
  index: number;
  lane: Lane;
  ref: Ref<HTMLDivElement>;
  accessibleName: string; // "memset.py, 4 steps"
  tabStop: boolean;
  highlighted: boolean;
  onFocus: () => void;
  onKeyDown: (event: KeyboardEvent) => void;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
}

function LaneLabel({
  index,
  lane,
  ref,
  accessibleName,
  tabStop,
  highlighted,
  ...events
}: LaneLabelProps) {
  const { top, height } = useLaneRow(index);
  return (
    <div
      ref={ref}
      role="listitem"
      tabIndex={tabStop ? 0 : -1}
      aria-label={accessibleName}
      className={classes.laneLabel}
      data-highlighted={highlighted || undefined}
      style={{ top, height }}
      {...events}
    >
      {/* A file's path in mono, as in the cards; the run's own lane in the normal font. */}
      <Text
        span
        size="xs"
        c="dimmed"
        ff={lane.path !== null ? "monospace" : undefined}
        truncate
        aria-hidden
      >
        {lane.label}
      </Text>
    </div>
  );
}

// The highlighted lane's row, tinted across the whole graph behind its nodes (#51), so it
// reads as one band also where the lane is empty.
export function LaneBand({ lane }: { lane: number }) {
  const { top, height } = useLaneRow(lane);
  return <div className={classes.laneBand} style={{ top, height }} />;
}
