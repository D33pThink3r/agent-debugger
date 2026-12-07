import { useId, useMemo, useRef, type PointerEvent } from "react";
import { Box } from "@mantine/core";
import { clamp } from "@mantine/hooks";
import { useReactFlow, useViewport } from "@xyflow/react";
import type { Aen } from "./aens";
import {
  getLaneTop,
  getNodeX,
  getRunWidth,
  getViewportShowing,
  toGraph,
} from "./graphShapes";
import { useRememberedOpen } from "./hooks";
import { foldedProps, PANEL_ICONS, PanelToggle } from "./PanelToggle";
import { getResult, getResultInk } from "./stepResults";
import { GRAPH, HAIRLINE_INK } from "./theme";
import classes from "./GraphMinimap.module.css";

interface GraphMinimapProps {
  aens: Aen[];
  laneOf: number[];
  laneCount: number;
  dimmed: boolean[]; // dimmed here too, so the highlight reads at a glance
  // The graph's frame in px, and the width of the lane names' column at its left.
  frame: { width: number; height: number; gutter: number };
}

// The graph's map (#51), in the bottom right corner: one row per lane and one tick per
// step in its result's colour, with time stretched to the map's width, so a run of
// hundreds of steps doesn't shrink to a line as it did in React Flow's own minimap, which
// scales both ways alike. A coral box shows the part of the run in view; pressing or
// dragging on the map moves the view there, at the zoom the user chose. "Hide map" folds it
// to its button, which stays in the same corner; the choice is kept between visits.
//
// Self-contained: to remove the map, delete this file and its CSS module, the import and
// the render in RunGraph.tsx, and GRAPH.minimap, GRAPH.minimapFrom and the "graphMap" key
// in hooks.ts.
export default function GraphMinimap({
  aens,
  laneOf,
  laneCount,
  dimmed,
  frame,
}: GraphMinimapProps) {
  const { open, toggle } = useRememberedOpen("graphMap");
  const viewport = useViewport();
  const { setViewport } = useReactFlow();
  const dragging = useRef(false);
  const mapId = useId();

  const {
    width: mapWidth,
    rowHeight: idealRow,
    minRowHeight,
    maxHeight,
    tickInset,
    minTick,
    minView,
  } = GRAPH.minimap;
  const rowHeight = Math.max(
    minRowHeight,
    Math.min(idealRow, maxHeight / laneCount),
  );
  const mapHeight = rowHeight * laneCount;
  // The graph's px to the map's, each way on its own.
  const runWidth = getRunWidth(aens.length);
  const scaleX = mapWidth / runWidth;
  const scaleY = rowHeight / GRAPH.laneHeight;
  const runTop = getLaneTop(0);
  const tickWidth = Math.max(minTick, GRAPH.nodeWidth * scaleX);

  // One tick per step, built again only when the run, the highlight or the map's rows
  // change; panning moves only the view's box (§4 browser performance).
  const ticks = useMemo(
    () =>
      aens.map((aen, index) => {
        const result = getResult(aen);
        return (
          <rect
            key={index}
            x={getNodeX(index) * scaleX}
            y={laneOf[index] * rowHeight + tickInset}
            width={tickWidth}
            height={rowHeight - 2 * tickInset}
            fill={result === null ? HAIRLINE_INK : getResultInk(result)}
            opacity={dimmed[index] ? GRAPH.dimmedOpacity : 1}
          />
        );
      }),
    [aens, laneOf, dimmed, scaleX, rowHeight, tickWidth, tickInset],
  );

  // A graph point on the map, and back.
  const toMap = (point: { x: number; y: number }) => ({
    x: point.x * scaleX,
    y: (point.y - runTop) * scaleY,
  });
  const fromMap = (point: { x: number; y: number }) => ({
    x: point.x / scaleX,
    y: point.y / scaleY + runTop,
  });
  // The part of the graph in view, right of the lane names, cut to the map.
  const viewStart = toMap(toGraph(viewport, { x: frame.gutter, y: 0 }));
  const viewEnd = toMap(toGraph(viewport, { x: frame.width, y: frame.height }));
  const viewLeft = clamp(viewStart.x, 0, mapWidth);
  const viewRight = clamp(viewEnd.x, 0, mapWidth);
  const viewTop = clamp(viewStart.y, 0, mapHeight);
  const viewBottom = clamp(viewEnd.y, 0, mapHeight);

  // Centres the view on the graph's point under the pointer, at the zoom the user chose.
  function moveViewTo(event: PointerEvent<SVGSVGElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const graphPoint = fromMap({
      x: event.clientX - box.left,
      y: event.clientY - box.top,
    });
    const middle = {
      x: frame.gutter + (frame.width - frame.gutter) / 2,
      y: frame.height / 2,
    };
    void setViewport(getViewportShowing(graphPoint, middle, viewport.zoom));
  }

  return (
    <Box className={classes.map} data-open={open || undefined}>
      <Box id={mapId} {...foldedProps(open)}>
        {/* Hidden from screen readers: ← → Home End and Fit already move through the run
            (§1). Rows are lanes in the graph's order, top to bottom. */}
        <svg
          width={mapWidth}
          height={mapHeight}
          className={classes.svg}
          aria-hidden
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            dragging.current = true;
            event.currentTarget.setPointerCapture(event.pointerId);
            moveViewTo(event);
          }}
          onPointerMove={(event) => {
            if (dragging.current) moveViewTo(event);
          }}
          onPointerUp={() => (dragging.current = false)}
          onPointerCancel={() => (dragging.current = false)}
        >
          {Array.from({ length: laneCount }, (_, lane) => (
            <rect
              key={lane}
              x={0}
              y={lane * rowHeight}
              width={mapWidth}
              height={rowHeight}
              className={classes.row}
            />
          ))}
          {ticks}
          <rect
            x={viewLeft}
            y={viewTop}
            width={Math.max(minView, viewRight - viewLeft)}
            height={Math.max(minView, viewBottom - viewTop)}
            className={classes.view}
          />
        </svg>
      </Box>
      {/* At the bottom in both states, so it stays in the same corner (controls don't
          move). The same button as "Hide step" and "Hide flags" (§2 consistency). */}
      <Box className={classes.toggle}>
        <PanelToggle
          open={open}
          onToggle={toggle}
          controls={mapId}
          label={{ hide: "Hide map", show: "Show map" }}
          icon={PANEL_ICONS.below}
          withLabel
        />
      </Box>
    </Box>
  );
}
