# Layout engines for a clustered, weighted agent-run graph

Researched 2026-12-08. Question: redraw the run graph as 8-25 collapsible cluster boxes (non-consecutive steps, cycles, width-encoded aggregated edges), expandable in place to up to ~150 step nodes, in React Flow (`@xyflow/react ^13.0.3` per `frontend/package.json`), with deterministic layout.

Statements marked **(inference)** are my reading, not something a source states. Statements marked **(not documented)** mean the primary source was checked and is silent.

## Summary

| Need | Pick | Why |
|---|---|---|
| (a) Collapsed overview: cycles, weighted edges | **elkjs `layered`** over cluster boxes (flat graph, no hierarchy), edges drawn by our own custom edge | Handles cycles by reversing edges; dagre also can, but ELK has more control over ordering/spacing |
| (b) Expanded view | **elkjs `layered` with `hierarchyHandling: INCLUDE_CHILDREN`**, run once per expand, with positions of unaffected clusters kept (see "Stability") | Only mainstream engine documented to route edges across compound borders |
| Edges | Custom React Flow edge, `stroke-width` from `data.count` | Documented extension point; no Sankey library needed |
| Avoid | dagre for compound, d3-sankey, fcose | See below |

## 1. elkjs with React Flow

**Layered + hierarchy.** ELK Layered "full layout of compound graphs with cross-hierarchy edges is supported" when the hierarchy option is set on the top level ([ELK layered](https://eclipse.dev/elk/reference/algorithms/org-eclipse-elk-layered.html)). `INCLUDE_CHILDREN` lays out a compound node and all descendants in one run; including several levels in one run "can help lay out edges that cross hierarchy boundaries". The default is `INHERIT`, which at the root means `SEPARATE_CHILDREN` ([hierarchyHandling](https://eclipse.dev/elk/reference/options/org-eclipse-elk-hierarchyHandling.html)). So the option must be set on the root node explicitly.

**Cycles.** Layered does cycle breaking: it "looks for cycles in the graph and determines which edges to reverse". Default `GREEDY`; other values include `DEPTH_FIRST`, `MODEL_ORDER`, `GREEDY_MODEL_ORDER`, `DFS_NODE_ORDER`, `BFS_NODE_ORDER` ([cycleBreaking.strategy](https://eclipse.dev/elk/reference/options/org-eclipse-elk-layered-cycleBreaking-strategy.html)). The page does not describe each value. **(inference)** the `*_MODEL_ORDER` and `DFS/BFS_NODE_ORDER` variants use input order, so feeding clusters sorted by first step index should give a stable "forward" direction that matches run time. Verify in a spike.

**Edge routing.** `elk.edgeRouting` takes `UNDEFINED`, `POLYLINE`, `ORTHOGONAL`, `SPLINES` ([edgeRouting](https://eclipse.dev/elk/reference/options/org-eclipse-elk-edgeRouting.html)). Layered defaults to orthogonal and supports ports ([ELK layered](https://eclipse.dev/elk/reference/algorithms/org-eclipse-elk-layered.html)). ELK returns bend points per edge section. React Flow's own comparison table marks ELK as the only one of Dagre / d3-hierarchy / d3-force / ELK with edge routing ([React Flow layouting](https://reactflow.dev/learn/layouting/layouting)).

**React Flow's official material.**
- The ELK example is a flat tree; it sets `elk.algorithm: layered`, `nodeNodeBetweenLayers: 100`, `nodeNode: 80`, uses `elkjs/lib/elk.bundled.js`, does not mention web workers, and does not cover sub-flows ([ELK example](https://reactflow.dev/examples/layout/elkjs)).
- Sub-flows: set `parentId`; child positions are relative to the parent; `extent: 'parent'` confines dragging; the parent is just another node whose children are not nested in the DOM ([Sub Flows](https://reactflow.dev/learn/layouting/sub-flows)). Edges connected to a node with a parent render above nodes by default; override with `zIndex` in `defaultEdgeOptions` (same page). The page does not say whether the parent must precede its children in the `nodes` array **(not documented)**; put parents first anyway.
- The layouting overview lists ELK as the most configurable but "most complex", with the largest bundle, async layout needing a custom hook, and says maintainers rarely recommend it because it is hard to support ([React Flow layouting](https://reactflow.dev/learn/layouting/layouting)). There is also an "Elkjs Multiple Handles" example linked from the ELK page.
- The "Expand and Collapse" example is **Pro** and uses Dagre ([example](https://reactflow.dev/examples/layout/expand-collapse)). It does not explain how re-layout is triggered.

**Web worker.** elkjs runs in a worker if you load `elk-api.js` and set `workerUrl` to `elk-worker.js` (default: no worker); `elk.bundled.js` runs without one; `terminateWorker()` exists ([elkjs README](https://github.com/kieler/elkjs)). The README lists recurring issues with GWT, "unresolved web-worker imports, and use with React or webpack", and says dynamic and incremental layout are recurring requests (same page). **(inference)** with Vite, `new Worker(new URL(...), import.meta.url)` or `?worker` import is the likely route; spike it.

**Bundle size.** npm unpacked size 8.2 MB for 0.12.2 ([npm registry](https://registry.npmjs.org/elkjs/latest)). Bundlephobia measures the main file at 1.46 MB minified, 447 kB gzip ([bundlephobia](https://bundlephobia.com/api/size?package=elkjs)); React Flow's page shows a similar figure ([layouting](https://reactflow.dev/learn/layouting/layouting)). Load it with dynamic `import()` on the graph page only.

**License.** `EPL-2.0 OR GPL-3.0-or-later` ([npm registry](https://registry.npmjs.org/elkjs/latest)). Check this against the course's licence expectations.

**Determinism.** ELK has a `randomSeed` option, "used for pseudo-random number generators to control the layout algorithm"; 0 means pseudo-random from system time ([randomSeed](https://eclipse.dev/elk/reference/options/org-eclipse-elk-randomSeed.html)). The layered page lists the seed with default 1 and makes no determinism claim ([ELK layered](https://eclipse.dev/elk/reference/algorithms/org-eclipse-elk-layered.html)). **(inference)** set `elk.randomSeed` to a fixed non-zero value and feed nodes/edges in a canonical order; then confirm with a test that two runs give identical JSON. Note ELK's model-order options also make the result depend on input order.

**Known weak spots.**
- Interactive/incremental mode can tangle edges ([elkjs #157](https://github.com/kieler/elkjs/issues/157), open).
- Repository README: incremental adds and standalone edge routing are recurring asks ([elkjs README](https://github.com/kieler/elkjs)).

## 2. dagre (`@dagrejs/dagre`)

- Current 3.1.4, MIT; bundlephobia 47 kB min, 16 kB gzip ([registry](https://registry.npmjs.org/@dagrejs/dagre/latest), [bundlephobia](https://bundlephobia.com/api/size?package=%40dagrejs%2Fdagre)).
- Options: `ranker` default `network-simplex` (also `tight-tree`, `longest-path`); `acyclicer: "greedy"` breaks cycles by a greedy feedback-arc-set heuristic, default undefined ([dagre wiki](https://github.com/dagrejs/dagre/wiki)). The wiki says nothing about determinism **(not documented)**.
- Compound graphs: the wiki only credits Sander's work for clustering and gives no usage ([dagre wiki](https://github.com/dagrejs/dagre/wiki)). React Flow says sub-flow layouting is supported "with a caveat": an open issue breaks layouts when sub-flow nodes connect to nodes outside the sub-flow ([React Flow layouting](https://reactflow.dev/learn/layouting/layouting)). That is exactly our expanded case (edges crossing cluster borders).
- Edges to or from a cluster node itself fail: [dagre #238](https://github.com/dagrejs/dagre/issues/238) is still open; commenters say it is not supported.
- No edge routing (React Flow table, above). Fine for collapsed clusters, a poor fit for crossing borders.
- **Use for:** a fallback for the flat collapsed overview if ELK's size or worker setup becomes a problem.

## 3. Alternatives

| Library | Version, last publish | Compound/groups | Cycles | Deterministic? | Verdict |
|---|---|---|---|---|---|
| d3-force | 3.0.1 ([registry](https://registry.npmjs.org/d3-force/latest)) | None (React Flow table: no sub-flow) | n/a, force | Yes: phyllotaxis start and fixed-seed LCG by default; `tick(n)` has no random input ([d3-force simulation](https://d3js.org/d3-force/simulation)) | Poor: no layers, no direction, no routing |
| WebCola | 3.4.0, 2019 ([registry](https://registry.npmjs.org/webcola/latest)) | README shows a "simple groups" demo only ([repo](https://github.com/tgdwyer/WebCola)) | n/a | Not documented | Stale; skip |
| cytoscape fcose | 2.2.0, Jan 2023, MIT ([registry](https://registry.npmjs.org/cytoscape-fcose/latest)) | "Full support for compound graphs"; `fixedNodeConstraint`, `relativePlacementConstraint`, incremental constraints ([fcose README](https://github.com/iVis-at-Bilkent/cytoscape.js-fcose)) | Not covered | `randomize` defaults true; with `randomize:false` quality must be `"proof"`; no determinism claim ([fcose README](https://github.com/iVis-at-Bilkent/cytoscape.js-fcose)) | Needs Cytoscape; force look loses time direction. Skip |
| d3-sankey | 0.12.3, 2019 ([registry](https://registry.npmjs.org/d3-sankey/latest)) | None | **No.** Source throws `"circular link"` ([sankey.js](https://raw.githubusercontent.com/d3/d3-sankey/master/src/sankey.js)) | `nodeSort`/`linkSort` null fixes input order; default auto ([README](https://github.com/d3/d3-sankey)) | Unusable directly: our graph is cyclic |
| d3-sankey-circular | 0.34.0, 2019 ([registry](https://registry.npmjs.org/d3-sankey-circular/latest)) | None | Yes: circular links routed above or below, `circularLinkPathData` provided ([repo](https://github.com/tomshanley/d3-sankey-circular)) | Not documented | Unmaintained fork; no clusters. Skip |
| libavoid-js | 0.5.0, Nov 2026, LGPL-2.1-or-later ([registry](https://registry.npmjs.org/libavoid-js/latest)) | Router only (not a layout) | n/a | Not documented | Optional later; see below |

**libavoid-js** is a WebAssembly port of libavoid; orthogonal routing via `RouterFlag.OrthogonalRouting`; the `.wasm` is loaded with `AvoidLib.load(path)`; maintained by one person in spare time ([Aksem/libavoid-js](https://github.com/Aksem/libavoid-js)). A mapbox URL I tried does not exist; other forks exist, so pin the exact package. LGPL applies to the Adaptagrams upstream ([libavoid docs](https://www.adaptagrams.org/documentation/libavoid.html)). **(inference)** with ELK already routing edges, libavoid adds a second WASM payload for little gain. Only consider it if ELK's routes around thick edges look bad.

## 4. Width-encoded, arrow-headed edges in React Flow

Documented building blocks:
- A custom edge is a React component receiving `sourceX/Y`, `targetX/Y`, `sourcePosition`, `targetPosition`, `data`, `markerEnd`, `interactionWidth`, `selected`, etc. ([EdgeProps](https://reactflow.dev/api-reference/types/edge-props)). Register it in `edgeTypes` defined outside the component ([Custom edges](https://reactflow.dev/learn/customization/custom-edges)).
- `<BaseEdge path=... markerEnd=... />` renders the path; extra SVG attributes go through; `interactionWidth` (default 20) is the invisible hit area ([BaseEdge](https://reactflow.dev/api-reference/components/base-edge)). A custom path is any SVG path string starting at `sourceX, sourceY` ([Custom edges](https://reactflow.dev/learn/customization/custom-edges)).
- Path helpers: `getBezierPath`, `getSimpleBezierPath`, `getSmoothStepPath`, `getStraightPath` (same page).

I found no official React Flow example of width-encoded (Sankey-style) edges, and no mempool.space source for its Flow diagram in the pages I fetched **(not documented)**. Plan from the building blocks **(inference)**:
1. Edge `data: { count, maxCount }`. Stroke width `w = clamp(2 + 14 * sqrt(count / maxCount), 2, 16)` px; sqrt keeps rare edges visible. Show `count` as a label via `EdgeLabelRenderer`.
2. Arrowheads: SVG `marker` scales with stroke width by default (`markerUnits=strokeWidth`), so a 16 px stroke gives a huge head. Either draw our own arrowhead polygon at the end of the path, sized from `w`, or end the stroke before the node and add a fixed-size head. Draw the head ourselves so it is controllable.
3. Hit area: `interactionWidth = max(24, w + 8)` to meet the 24 px target rule.
4. Ribbons: for a true Sankey look, offset each edge's endpoints along the node side so edges do not overlap, using ELK ports or by stacking `sourceY` offsets sorted by target position. Start with plain strokes.
5. Backward edges: ELK reverses cyclic edges internally but returns the route in the original direction, so draw its sections. **(inference)** verify with a change-to-verify-to-change loop in a spike.
6. Two edges between the same pair (A to B and B to A) must be distinct curves; give each ordered pair its own id and offset perpendicular by `w/2`.
7. Keyboard: React Flow edges are not focusable by default; node focus is what we keep. Put the count in the edge `aria-label` and in an off-canvas list **(inference)**.

## 5. Recommendation

**(a) Collapsed overview.** Build one ELK node per cluster and one edge per ordered pair. Use `elk.algorithm: layered`, `elk.direction: RIGHT`, a fixed `elk.randomSeed`, and `cycleBreaking.strategy: GREEDY_MODEL_ORDER` or `DFS_NODE_ORDER`. Sort nodes by first-step index and edges by (source, target). Set cluster size from a fixed formula (label width, count badge); it must be at least 24 px. Render with the custom edge above. ELK on 25 nodes is trivial in cost **(inference)**, so the main-thread `elk.bundled.js` is enough here.

**(b) Expanded view.** One ELK graph where expanded clusters are compound nodes with children and collapsed ones are leaves, `hierarchyHandling: INCLUDE_CHILDREN` on the root, edges between the step nodes (or the leaf cluster) at their true endpoints, and `elk.algorithm: layered` inside. Convert to React Flow with `parentId` and child positions relative to the parent (ELK also returns child coordinates relative to the parent **(inference; check)**). Edges between collapsed clusters keep the aggregate form; edges that touch an expanded cluster become one edge per original step transition, optionally merged by count for identical pairs.

**Stability on expand.** Neither the React Flow nor the ELK docs describe a "stable re-layout" feature; ELK lists incremental layout as a known gap ([elkjs README](https://github.com/kieler/elkjs)). Options **(all inference)**:
1. Re-run the whole layout (deterministic, simple). The picture will shift because layers grow. Mitigate by animating positions (CSS transition on `transform`, off with `prefers-reduced-motion`) and keeping the expanded cluster centred under the viewport anchor: compute the old and new position of the clicked cluster and pan by the difference with `setCenter`/`setViewport`.
2. Pin the others: ELK has `interactive` layered strategies, but they are reported to tangle edges ([elkjs #157](https://github.com/kieler/elkjs/issues/157)), so do not rely on them.
3. Hybrid: lay out the expanded cluster's interior alone (ELK on just its children), then re-run the overview layout with that cluster given its new width and height. Others move only by the growth amount. This is cheap and keeps interior layouts cached per cluster. Edges crossing the border then connect to the box edge, not to inner steps, until the second pass routes them.
Start with option 1 plus anchored viewport; move to option 3 if the jumping is unpleasant.

**Cost.** 150 steps and 25 clusters is small for layered **(inference; measure)**. Budget: run in a worker if one layout exceeds about 100 ms on a mid laptop. The ELK layout is async, so wrap it in a hook and cancel stale results.

## Main risks

1. **Bundle and worker setup in Vite.** 1.4 MB min / 447 kB gzip; the worker URL setup is a documented pain point ([elkjs README](https://github.com/kieler/elkjs)). Mitigation: lazy-load; spike first; fallback to the non-worker bundle.
2. **Determinism is assumed, not guaranteed.** ELK documents the seed but no determinism contract. Mitigation: fixed seed, canonical input order, a unit test that lays out a fixture twice and compares output (and across Node and browser).
3. **Routes through hierarchy.** `INCLUDE_CHILDREN` has open issues in the wild; converting ELK bend points to React Flow paths needs care with coordinates relative to parents.
4. **Thick edges and arrowheads** need our own geometry (section 4); ELK does not know the edge width, so it will overlap neighbours. Mitigation: give ELK a larger `spacing.edgeEdge` / `edgeNode` proportional to the max width.
5. **Licence.** elkjs is `EPL-2.0 OR GPL-3.0-or-later`; fine for a course project, but record it.
6. **Keyboard and a11y** of a nested graph: tab order should follow run order, not DOM order **(inference)**. Test with the real focus order after each layout.
7. **Fallback plan.** If ELK compound routing disappoints, use dagre for the collapsed overview (cycles via `acyclicer: greedy`), and for the expanded view draw the expanded cluster's steps in a fixed-size grid inside the box with no cross-border routing, accepting straight edges to the border.

## Suggested spike (half a day)

1. `npm i elkjs`; lay out a fixture of 12 clusters with a change/verify cycle; check direction, reversed-edge routing and identical output across 10 runs.
2. Expand one cluster with `INCLUDE_CHILDREN`; render with `parentId`; check border crossings.
3. Measure layout time at 25 clusters / 150 steps, with and without a worker.
