// PROTOTYPE (spike, never merge). Three cluster graph layouts on the real graph page,
// switched with ?variant=A|B|C and the floating bar at the bottom:
//   A  ELK nested: clusters are ELK boxes, open ones lay out their steps inside, and every
//      line (step to step, or to a closed cluster) is routed by ELK across box borders.
//   B  ELK overview + grid: ELK places only the cluster boxes (top to bottom); an open box
//      shows its steps in a fixed grid, joined in order by thin lines; between boxes only
//      the thick arrows.
//   C  Cluster lanes: no ELK. One row per cluster, x is time as in today's graph, so a
//      return shows as the line jumping back to an earlier row.
// Question: can ELK + React Flow draw clusters readably, fast and deterministically?
// Fake clusters come from clusterPrototype.ts (rules, no AI).

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { Box, Button, Group, Text } from "@mantine/core";
import {
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import ELK, {
  type ElkExtendedEdge,
  type ElkNode,
} from "elkjs/lib/elk.bundled.js";
import { useSearchParams } from "react-router";
import { getAenTitle, isTask, type Aen } from "./aens";
import {
  getClustering,
  shortFile,
  type Cluster,
  type Clustering,
} from "./clusterPrototype";

const VARIANTS = ["A", "B", "C"] as const;
type Variant = (typeof VARIANTS)[number];
const VARIANT_NAMES: Record<Variant, string> = {
  A: "ELK nested",
  B: "ELK overview + grid",
  C: "Cluster lanes, x = time",
};

export function readVariant(value: string | null): Variant | null {
  return VARIANTS.find((v) => v === value) ?? null;
}

const STEP_W = 124;
const STEP_H = 40;
const CLOSED_W = 230;
const CLOSED_H = 92;
const HEADER = 52;
const PAD = 14;

const elk = new ELK();

interface Props {
  aens: Aen[];
  centre: number;
  onSelect: (index: number) => void;
}

// ---------- shared pieces ----------

function resultColour(aen: Aen): string {
  if (isTask(aen)) return "var(--mantine-color-gray-5)";
  if (aen.result === "error") return "var(--mantine-color-negative-7)";
  if (aen.result === "success") return "var(--mantine-color-positive-7)";
  return "#8a8882";
}

function ranges(indexes: number[]): string {
  const out: string[] = [];
  let start = indexes[0];
  let prev = indexes[0];
  for (const i of [...indexes.slice(1), Infinity]) {
    if (i === prev + 1) {
      prev = i;
      continue;
    }
    out.push(start === prev ? `${start}` : `${start}–${prev}`);
    start = i;
    prev = i;
  }
  return out.join(", ");
}

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function clusterInfo(c: Cluster, clustering: Clustering) {
  const phases = c.phases.map((p) => clustering.phases[p]);
  return {
    title: capital(c.kind),
    file: shortFile(c.file),
    steps: `Steps ${ranges(c.aens)}`,
    returns: phases.filter((p) => p.returnTo !== null).length,
    loops: phases.filter((p) => p.loop).length,
  };
}

type StepData = { aen: Aen; index: number; centre: boolean; onSelect: (i: number) => void };
type ClusterData = {
  cluster: Cluster;
  clustering: Clustering;
  open: boolean;
  centre: boolean;
  onToggle: (id: number) => void;
};
type LaneData = { label: string };
type ThickData = { points: { x: number; y: number }[]; width: number; loops: number; count: number };

const hidden: CSSProperties = { opacity: 0, pointerEvents: "none" };

function StepNode({ data }: NodeProps<Node<StepData>>) {
  const { aen, index, centre, onSelect } = data;
  return (
    <button
      type="button"
      onClick={() => onSelect(index)}
      style={{
        width: STEP_W,
        height: STEP_H,
        boxSizing: "border-box",
        border: `2px solid ${resultColour(aen)}`,
        outline: centre ? "3px solid var(--mantine-color-coral-6)" : "none",
        outlineOffset: 1,
        borderRadius: 6,
        background: "#fff",
        font: "inherit",
        fontSize: 12,
        textAlign: "left",
        padding: "2px 6px",
        cursor: "pointer",
        overflow: "hidden",
      }}
    >
      <Handle type="target" position={Position.Left} style={hidden} />
      <div style={{ fontWeight: 600 }}>{getAenTitle(aen)}</div>
      <div style={{ color: "#5f5d58", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
        {isTask(aen) ? "Task" : aen.kind.replace("_", " ")}
      </div>
      <Handle type="source" position={Position.Right} style={hidden} />
    </button>
  );
}

function ClusterNode({ data, width, height }: NodeProps<Node<ClusterData>>) {
  const { cluster, clustering, open, centre, onToggle } = data;
  const info = clusterInfo(cluster, clustering);
  return (
    <div
      style={{
        width,
        height,
        boxSizing: "border-box",
        border: info.loops > 0 ? "5px double #141413" : "1.5px solid #5f5d58",
        outline: centre && !open ? "3px solid var(--mantine-color-coral-6)" : "none",
        borderRadius: 14,
        background: open ? "rgba(255,255,255,0.6)" : "#fff",
        padding: "8px 12px",
        fontSize: 12,
      }}
    >
      <Handle type="target" position={Position.Left} style={hidden} />
      <button
        type="button"
        onClick={() => onToggle(cluster.id)}
        aria-expanded={open}
        style={{ all: "unset", cursor: "pointer", display: "block", width: "100%" }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
          <b style={{ fontSize: 14 }}>
            {open ? "▾" : "▸"} {info.title}
          </b>
          <span style={{ color: "#5f5d58" }}>{cluster.aens.length} steps</span>
        </div>
        <div style={{ color: "#5f5d58", fontFamily: "monospace", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {info.file || "no file"} · {info.steps}
        </div>
        {!open && (
          <div style={{ marginTop: 4 }}>
            {cluster.phases.length} phase{cluster.phases.length > 1 ? "s" : ""}
            {info.returns > 0 && ` · ${info.returns} return${info.returns > 1 ? "s" : ""}`}
            {info.loops > 0 && <b> · {info.loops} loop{info.loops > 1 ? "s" : ""}</b>}
          </div>
        )}
      </button>
      <Handle type="source" position={Position.Right} style={hidden} />
    </div>
  );
}

function LaneNode({ data }: NodeProps<Node<LaneData>>) {
  return (
    <div style={{ width: 200, fontSize: 13, fontWeight: 600, textAlign: "right" }}>
      <Handle type="target" position={Position.Left} style={hidden} />
      {data.label}
      <Handle type="source" position={Position.Right} style={hidden} />
    </div>
  );
}

// A thick arrow along the points ELK routed, its width from the number of passes; the
// arrowhead is drawn here, as SVG markers would grow with the stroke.
function ThickEdge({ data }: EdgeProps<Edge<ThickData>>) {
  if (!data || data.points.length < 2) return null;
  const pts = data.points;
  const w = data.width;
  const a = pts[pts.length - 2];
  const b = pts[pts.length - 1];
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const ux = (b.x - a.x) / len;
  const uy = (b.y - a.y) / len;
  const head = Math.max(10, w * 2);
  const end = { x: b.x - ux * head, y: b.y - uy * head };
  const line = [...pts.slice(0, -1), end].map((p) => `${p.x},${p.y}`).join(" ");
  const half = Math.max(6, w * 1.2);
  const tri = `${b.x},${b.y} ${end.x - uy * half},${end.y + ux * half} ${end.x + uy * half},${end.y - ux * half}`;
  // Dashed and dark only when every pass along it is a loop; otherwise the label counts them.
  const allLoops = data.loops > 0 && data.loops === data.count;
  const colour = data.loops > 0 ? "#141413" : "#8a8882";
  const mid = pts[Math.floor(pts.length / 2)];
  const label =
    data.loops > 0
      ? `×${data.count} · ${data.loops} loop${data.loops > 1 ? "s" : ""}`
      : `×${data.count}`;
  return (
    <g>
      <polyline
        points={line}
        fill="none"
        stroke={colour}
        strokeWidth={w}
        strokeLinejoin="round"
        strokeDasharray={allLoops ? "14 8" : undefined}
        opacity={0.85}
      />
      <polygon points={tri} fill={colour} />
      {(data.count > 1 || data.loops > 0) && (
        <text x={mid.x + 6} y={mid.y - 6} fontSize={12} fontWeight={700} fill="#141413"
          stroke="#faf9f5" strokeWidth={4} paintOrder="stroke">
          {label}
        </text>
      )}
    </g>
  );
}

const nodeTypes = { step: StepNode, cluster: ClusterNode, lane: LaneNode };
const edgeTypes = { thick: ThickEdge };

function widthFor(count: number): number {
  return Math.min(18, 2 + 3 * Math.sqrt(count));
}

// The run's moves between visible things: a step of an open cluster, a closed cluster, or
// the task. Moves inside one closed cluster are hidden; the rest are counted per pair.
function getMoves(aens: Aen[], clustering: Clustering, visible: (i: number) => string) {
  const moves = new Map<string, Move>();
  const loopStarts = new Set(
    clustering.phases.filter((p) => p.loop).map((p) => p.aens[0]),
  );
  for (let i = 0; i + 1 < aens.length; i++) {
    const from = visible(i);
    const to = visible(i + 1);
    if (from === to) continue;
    const key = `${from}>${to}`;
    const move = moves.get(key) ?? { from, to, count: 0, loops: 0 };
    move.count++;
    if (loopStarts.has(i + 1)) move.loops++;
    moves.set(key, move);
  }
  return [...moves.values()];
}

type Move = { from: string; to: string; count: number; loops: number };
type LayoutResult = { result: ElkNode; moves: Move[] };

// ---------- variant A: ELK nested ----------

async function layoutA(aens: Aen[], clustering: Clustering, open: Set<number>) {
  const visible = (i: number) => {
    const c = clustering.clusterOf[i];
    if (c < 0) return "task";
    return open.has(c) ? `s${i}` : `c${c}`;
  };
  const moves = getMoves(aens, clustering, visible);
  const graph: ElkNode = {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "RIGHT",
      "elk.hierarchyHandling": "INCLUDE_CHILDREN",
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.randomSeed": "1",
      "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
      "elk.spacing.nodeNode": "40",
      "elk.layered.spacing.nodeNodeBetweenLayers": "70",
      "elk.spacing.edgeEdge": "18",
      "elk.layered.spacing.edgeEdgeBetweenLayers": "18",
    },
    children: [
      { id: "task", width: STEP_W, height: STEP_H },
      ...clustering.clusters.map((c): ElkNode =>
        open.has(c.id)
          ? {
              id: `c${c.id}`,
              layoutOptions: {
                "elk.padding": `[top=${HEADER},left=${PAD},bottom=${PAD},right=${PAD}]`,
                // Wrap a long chain of steps into rows instead of one long line.
                "elk.layered.wrapping.strategy": "MULTI_EDGE",
                "elk.aspectRatio": "1.4",
              },
              children: c.aens.map((i) => ({ id: `s${i}`, width: STEP_W, height: STEP_H })),
            }
          : { id: `c${c.id}`, width: CLOSED_W, height: CLOSED_H },
      ),
    ],
    edges: moves.map(
      (m, k): ElkExtendedEdge => ({ id: `e${k}`, sources: [m.from], targets: [m.to] }),
    ),
  };
  const result = await elk.layout(graph);
  return { result, moves };
}

// ---------- variant B: ELK overview + grid ----------

const GRID_COLS = 4;
function gridSize(n: number) {
  const cols = Math.min(GRID_COLS, n);
  const rows = Math.ceil(n / cols);
  return {
    width: PAD * 2 + cols * STEP_W + (cols - 1) * 10,
    height: HEADER + PAD + rows * STEP_H + (rows - 1) * 10,
  };
}

async function layoutB(aens: Aen[], clustering: Clustering, open: Set<number>) {
  const visible = (i: number) => {
    const c = clustering.clusterOf[i];
    return c < 0 ? "task" : `c${c}`;
  };
  const moves = getMoves(aens, clustering, visible);
  const graph: ElkNode = {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "DOWN",
      "elk.edgeRouting": "SPLINES",
      "elk.randomSeed": "1",
      "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
      "elk.spacing.nodeNode": "50",
      "elk.layered.spacing.nodeNodeBetweenLayers": "80",
      "elk.spacing.edgeEdge": "20",
    },
    children: [
      { id: "task", width: STEP_W, height: STEP_H },
      ...clustering.clusters.map((c): ElkNode => {
        const size = open.has(c.id) ? gridSize(c.aens.length) : { width: CLOSED_W, height: CLOSED_H };
        return { id: `c${c.id}`, ...size };
      }),
    ],
    edges: moves.map(
      (m, k): ElkExtendedEdge => ({ id: `e${k}`, sources: [m.from], targets: [m.to] }),
    ),
  };
  const result = await elk.layout(graph);
  return { result, moves };
}

// ---------- ELK result to React Flow ----------

type Point = { x: number; y: number };

function edgePoints(edge: ElkExtendedEdge, offsets: Map<string, Point>): Point[] {
  const container = (edge as { container?: string }).container ?? "root";
  const o = offsets.get(container) ?? { x: 0, y: 0 };
  const pts: Point[] = [];
  for (const s of edge.sections ?? []) {
    pts.push(s.startPoint, ...(s.bendPoints ?? []), s.endPoint);
  }
  return pts.map((p) => ({ x: p.x + o.x, y: p.y + o.y }));
}

function toFlow(
  result: ElkNode,
  moves: Move[],
  props: Props,
  clustering: Clustering,
  open: Set<number>,
  onToggle: (id: number) => void,
  grid: boolean,
) {
  const { aens, centre, onSelect } = props;
  const nodes: Node[] = [];
  const offsets = new Map<string, Point>([["root", { x: 0, y: 0 }]]);
  const centreCluster = clustering.clusterOf[centre];
  for (const child of result.children ?? []) {
    const x = child.x ?? 0;
    const y = child.y ?? 0;
    offsets.set(child.id, { x, y });
    if (child.id === "task") {
      nodes.push({
        id: "task", type: "step", position: { x, y },
        data: { aen: aens[0], index: 0, centre: centre === 0, onSelect },
      });
      continue;
    }
    const id = Number(child.id.slice(1));
    const cluster = clustering.clusters[id];
    nodes.push({
      id: child.id, type: "cluster", position: { x, y },
      width: child.width, height: child.height,
      style: { width: child.width, height: child.height },
      data: { cluster, clustering, open: open.has(id), centre: centreCluster === id, onToggle },
      zIndex: 0,
    });
    if (!open.has(id)) continue;
    const kids = grid
      ? cluster.aens.map((i, k) => ({
          id: `s${i}`,
          x: PAD + (k % GRID_COLS) * (STEP_W + 10),
          y: HEADER + Math.floor(k / GRID_COLS) * (STEP_H + 10),
        }))
      : (child.children ?? []).map((k) => ({ id: k.id, x: k.x ?? 0, y: k.y ?? 0 }));
    for (const k of kids) {
      const i = Number(k.id.slice(1));
      nodes.push({
        id: k.id, type: "step", parentId: child.id, position: { x: k.x, y: k.y },
        data: { aen: aens[i], index: i, centre: centre === i, onSelect },
        zIndex: 1,
      });
    }
  }
  const edges: Edge[] = (result.edges ?? []).map((edge, k) => {
    const m = moves[k];
    return {
      id: edge.id, source: m.from, target: m.to, type: "thick", zIndex: 2,
      data: { points: edgePoints(edge, offsets), width: widthFor(m.count), loops: m.loops, count: m.count },
    };
  });
  if (grid) {
    // Thin lines between consecutive steps of the same open cluster.
    for (let i = 1; i + 1 < aens.length; i++) {
      const c = clustering.clusterOf[i];
      if (c >= 0 && open.has(c) && clustering.clusterOf[i + 1] === c) {
        edges.push({ id: `in${i}`, source: `s${i}`, target: `s${i + 1}`, type: "straight", zIndex: 1 });
      }
    }
  }
  return { nodes, edges };
}

// ---------- variant C: cluster lanes, x = time ----------

function lanesFlow(props: Props, clustering: Clustering) {
  const { aens, centre, onSelect } = props;
  const nodes: Node[] = [];
  const edges: Edge[] = [];
  const rowH = STEP_H + 24;
  clustering.clusters.forEach((c) => {
    const info = clusterInfo(c, clustering);
    nodes.push({
      id: `lane${c.id}`, type: "lane", position: { x: -230, y: (c.id + 1) * rowH + 10 },
      data: { label: `${info.title}${info.file ? ` · ${info.file}` : ""}` },
      draggable: false, selectable: false,
    });
  });
  aens.forEach((aen, i) => {
    const row = clustering.clusterOf[i] + 1;
    nodes.push({
      id: `s${i}`, type: "step", position: { x: i * (STEP_W + 20), y: row * rowH },
      data: { aen, index: i, centre: centre === i, onSelect },
    });
    if (i > 0) {
      const jumpBack = row < clustering.clusterOf[i - 1] + 1;
      edges.push({
        id: `o${i}`, source: `s${i - 1}`, target: `s${i}`, type: "smoothstep",
        style: { stroke: jumpBack ? "#141413" : "#8a8882", strokeWidth: jumpBack ? 2.5 : 1.5 },
      });
    }
  });
  return { nodes, edges };
}

// ---------- the page ----------

export default function ClusterGraphPrototype(props: Props) {
  const [params, setParams] = useSearchParams();
  const variant = readVariant(params.get("variant")) ?? "A";
  const byKind = params.get("by") === "kind";
  const clustering = useMemo(() => getClustering(props.aens, byKind), [props.aens, byKind]);
  const [open, setOpen] = useState<Set<number>>(new Set());
  const [flow, setFlow] = useState<{ nodes: Node[]; edges: Edge[] } | null>(null);
  const [stats, setStats] = useState("");

  const toggle = (id: number) =>
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // The layout runs only when the variant or the open clusters change; the centre only
  // changes which node has the ring.
  const [layout, setLayout] = useState<LayoutResult | null>(null);
  useEffect(() => {
    let cancelled = false;
    if (variant === "C") {
      setLayout(null);
      setStats("no layout engine");
      return;
    }
    const run = variant === "A" ? layoutA : layoutB;
    const t0 = performance.now();
    void run(props.aens, clustering, open).then(async (first) => {
      const ms = performance.now() - t0;
      const again = await run(props.aens, clustering, open);
      // ELK adds its own ids ($H) that differ between calls; positions are what matter.
      const strip = (k: string, v: unknown) => (k.startsWith("$") ? undefined : v);
      const same =
        JSON.stringify(again.result, strip) === JSON.stringify(first.result, strip);
      if (cancelled) return;
      setLayout(first);
      setStats(`ELK layout ${ms.toFixed(0)} ms · same picture twice: ${same ? "yes" : "NO"}`);
    });
    return () => {
      cancelled = true;
    };
  }, [variant, clustering, open, props.aens]);

  useEffect(() => {
    if (variant === "C") setFlow(lanesFlow(props, clustering));
    else if (layout)
      setFlow(toFlow(layout.result, layout.moves, props, clustering, open, toggle, variant === "B"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, props.centre, variant]);

  const returns = clustering.phases.filter((p) => p.returnTo !== null).length;
  const loops = clustering.phases.filter((p) => p.loop).length;
  const setVariant = (v: Variant) => {
    const next = new URLSearchParams(params);
    next.set("variant", v);
    setParams(next, { replace: true });
    setFlow(null);
  };

  return (
    <Box style={{ position: "relative" }}>
      <Group gap="sm" mb="xs" wrap="wrap">
        <Text size="sm" fw={600}>
          PROTOTYPE · fake clusters by rule
        </Text>
        <Text size="sm" c="dimmed">
          {props.aens.length - 1} steps · {clustering.phases.length} phases · {clustering.clusters.length} clusters ·{" "}
          {returns} returns · {loops} loops · {stats}
        </Text>
        {variant !== "C" && (
          <>
            <Button size="xs" variant="default" onClick={() => setOpen(new Set(clustering.clusters.map((c) => c.id)))}>
              Open all
            </Button>
            <Button size="xs" variant="default" onClick={() => setOpen(new Set())}>
              Close all
            </Button>
          </>
        )}
      </Group>
      <Box style={{ height: "72vh", border: "1px solid var(--mantine-color-gray-3)", borderRadius: 8, background: "#faf9f5" }}>
        {flow && (
          <ReactFlowProvider>
            <ReactFlow
              key={variant}
              nodes={flow.nodes}
              edges={flow.edges}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              fitView
              minZoom={0.1}
              nodesDraggable={false}
              nodesConnectable={false}
            />
            <FitOnChange fitKey={layout} />
          </ReactFlowProvider>
        )}
      </Box>
      <PrototypeSwitcher current={variant} onChange={setVariant} />
    </Box>
  );
}

// Fits the whole graph again after a new layout (a cluster opened or closed). The real page
// would keep the clicked cluster still instead (research: anchor the viewport).
function FitOnChange({ fitKey }: { fitKey: unknown }) {
  const { fitView } = useReactFlow();
  useEffect(() => {
    const timer = window.setTimeout(() => void fitView({ duration: 300 }), 50);
    return () => window.clearTimeout(timer);
  }, [fitKey, fitView]);
  return null;
}

function PrototypeSwitcher({ current, onChange }: { current: Variant; onChange: (v: Variant) => void }) {
  const index = VARIANTS.indexOf(current);
  const step = (d: number) => onChange(VARIANTS[(index + d + VARIANTS.length) % VARIANTS.length]);
  if (!import.meta.env.DEV) return null;
  return (
    <div
      style={{
        position: "fixed", bottom: 16, left: "50%", transform: "translateX(-50%)", zIndex: 1000,
        background: "#141413", color: "#fff", borderRadius: 999, padding: "6px 10px",
        display: "flex", gap: 10, alignItems: "center", boxShadow: "0 4px 16px rgba(0,0,0,.3)", fontSize: 14,
      }}
    >
      <button type="button" onClick={() => step(-1)} style={{ all: "unset", cursor: "pointer", padding: "0 8px" }} aria-label="Previous variant">
        ←
      </button>
      <span>
        {current} ({VARIANT_NAMES[current]})
      </span>
      <button type="button" onClick={() => step(1)} style={{ all: "unset", cursor: "pointer", padding: "0 8px" }} aria-label="Next variant">
        →
      </button>
    </div>
  );
}
