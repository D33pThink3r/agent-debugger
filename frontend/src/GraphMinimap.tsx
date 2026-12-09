import { useId, type CSSProperties } from "react";
import { Box } from "@mantine/core";
import { MiniMap, Panel } from "@xyflow/react";
import type { ClusterFlowNode } from "./clusterFlow";
import { useRememberedOpen } from "./hooks";
import { foldedProps, PANEL_ICONS, PanelToggle } from "./PanelToggle";
import { getResult, getResultInk } from "./stepResults";
import { GRAPH, HAIRLINE_INK, PHASE_KIND_INK } from "./theme";
import classes from "./GraphMinimap.module.css";

// A box is coloured by its phase kind, so different clusters read apart (#59). A phase has no
// colour or outline; a step is its result's ink. The task has no result: hairline.
function mapNodeColor(node: ClusterFlowNode): string {
  if (node.type === "cluster") return PHASE_KIND_INK[node.data.cluster.kind];
  if (node.type === "phase") return "transparent";
  const result = getResult(node.data.aen);
  return result === null ? HAIRLINE_INK : getResultInk(result);
}

// A box is outlined in its kind's colour; a phase and a step have no outline.
function mapNodeStroke(node: ClusterFlowNode): string {
  if (node.type === "cluster") return PHASE_KIND_INK[node.data.cluster.kind];
  return "transparent";
}

// What is inside a box (a phase, or a step on one, which has a parentId) is not drawn: the open
// box is one solid block on the map, at its new size (#59). A step or box the chips leave out
// is dimmed, as in the graph itself (GRAPH.dimmedOpacity).
function mapNodeClass(node: ClusterFlowNode): string {
  const names: string[] = [];
  if (node.parentId !== undefined) names.push(classes.inBox);
  if (node.type === "cluster" && node.data.open) names.push(classes.openBox);
  if (node.data.chipDimmed) names.push(classes.dimmed);
  return names.join(" ");
}

// The graph's map (#51), in the bottom right corner: a small picture of the whole graph, as
// React Flow's own minimap draws it (its boxes and their steps, the task), with a coral box for
// the part of the graph in view. Pressing or dragging on it moves the view there; the wheel
// over it zooms the graph, as over the rest of the frame. An open box is one solid block, its
// contents not drawn (mapNodeClass). "Hide map" folds it to its button, which stays in the
// same corner; the choice is kept between visits.
//
// Self-contained: to remove the map, delete this file and its CSS module, the import and
// the render in RunGraph.tsx, and GRAPH.minimap, GRAPH.minimapFrom and the "graphMap" key
// in hooks.ts.
export default function GraphMinimap() {
  const { open, toggle } = useRememberedOpen("graphMap");
  const mapId = useId();

  return (
    <Panel position="bottom-right" className={classes.panel}>
      <Box
        className={classes.map}
        data-open={open || undefined}
        style={
          { "--minimap-dimmed-opacity": GRAPH.dimmedOpacity } as CSSProperties
        }
      >
        {/* Hidden from screen readers: ← → Home End and Fit already move through the run
            (§1). An empty ariaLabel drops the minimap's own name, which would be read. */}
        <Box id={mapId} aria-hidden {...foldedProps(open)}>
          {open && (
            <MiniMap<ClusterFlowNode>
              pannable
              // A wheel over the map zooms the graph, as anywhere else in the frame
              // (Demir, #59).
              zoomable
              ariaLabel=""
              style={
                {
                  width: GRAPH.minimap.width,
                  height: GRAPH.minimap.height,
                } as CSSProperties
              }
              nodeColor={mapNodeColor}
              nodeStrokeColor={mapNodeStroke}
              nodeStrokeWidth={1}
              nodeClassName={mapNodeClass}
            />
          )}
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
    </Panel>
  );
}
