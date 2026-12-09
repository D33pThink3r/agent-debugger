// @vitest-environment jsdom

import { MantineProvider } from "@mantine/core";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { ReactFlowProvider, type NodeProps } from "@xyflow/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import type { ClusterInfo, PhaseInfo } from "../src/clusters";
import type {
  ClusterBoxData,
  ClusterBoxNode,
  PhaseBoxNode,
} from "../src/clusterFlow";
import { ClusterBoxView, PhaseBoxView } from "../src/ClusterNodes";
import {
  createSpotlight,
  GraphContext,
  type GraphState,
} from "../src/GraphNodes";
import { resolver, theme } from "../src/theme";
import { stubMatchMedia } from "./matchMedia";

beforeAll(() => {
  // jsdom has no matchMedia, and MantineProvider reads the colour scheme with it.
  stubMatchMedia(() => false);
});

afterEach(() => {
  cleanup();
});

function makeCluster(): ClusterInfo {
  return {
    id: 2,
    phases: [0],
    kind: "explore",
    kindLabel: "Explore",
    summary: "Looks through the code",
    files: ["src/app.ts"],
    steps: [4, 5],
    returns: 0,
    loops: 0,
    concerns: [],
    label: "Explore, 2 steps",
  };
}

// The steps of the cluster made by makeCluster (steps 4 and 5), per AEN index of a 10-step run.
const CLUSTER_OF = [-1, -1, -1, -1, 2, 2, -1, -1, -1, -1];

function makeGraph(
  onToggle: () => void,
  centre = 0,
  clusterOf: number[] = [],
): GraphState {
  return {
    spotlight: createSpotlight({ centre, hovered: null }),
    total: 10,
    onSelect: vi.fn(),
    onHover: vi.fn(),
    onOpenFull: vi.fn(),
    centreNodeRef: { current: null },
    revealCentre: vi.fn(),
    focusNext: { current: false },
    clusterOf,
    onToggle,
  };
}

// The props React Flow passes a cluster box node. Only the ones the view reads matter.
function nodeProps(open: boolean): NodeProps<ClusterBoxNode> {
  const cluster = makeCluster();
  const data: ClusterBoxData = {
    cluster,
    open,
    label: cluster.label,
    chipDimmed: false,
  };
  return {
    id: "cluster-2",
    data,
    width: 264,
    height: 128,
  } as unknown as NodeProps<ClusterBoxNode>;
}

// Renders the box for this graph and returns its header button and the outer box element
// around it.
function renderBox(graph: GraphState, open: boolean) {
  render(
    <MantineProvider theme={theme} cssVariablesResolver={resolver}>
      <ReactFlowProvider>
        <GraphContext value={graph}>
          <ClusterBoxView {...nodeProps(open)} />
        </GraphContext>
      </ReactFlowProvider>
    </MantineProvider>,
  );
  const button = screen.getByRole("button", { name: "Explore, 2 steps" });
  const box = button.parentElement;
  if (box === null) throw new Error("The button has no box around it");
  return { button, box };
}

it("toggles an open box when its coral area is clicked", () => {
  const onToggle = vi.fn();
  const { box } = renderBox(makeGraph(onToggle), true);

  fireEvent.click(box);

  expect(onToggle).toHaveBeenCalledTimes(1);
  expect(onToggle).toHaveBeenCalledWith(2);
});

it("toggles an open box once when its header button is clicked", () => {
  const onToggle = vi.fn();
  const { button } = renderBox(makeGraph(onToggle), true);

  fireEvent.click(button);

  expect(onToggle).toHaveBeenCalledTimes(1);
  expect(onToggle).toHaveBeenCalledWith(2);
});

it("opens a closed box once when its button is clicked", () => {
  const onToggle = vi.fn();
  const { button } = renderBox(makeGraph(onToggle), false);

  act(() => fireEvent.click(button));

  expect(onToggle).toHaveBeenCalledTimes(1);
  expect(onToggle).toHaveBeenCalledWith(2);
});

it("hands the focus to the box when a coral click closes it with the centre step inside", () => {
  const graph = makeGraph(vi.fn(), 4, CLUSTER_OF);
  const { box } = renderBox(graph, true);

  fireEvent.click(box);

  // The centre step unmounts on close, so the box must take the focus.
  expect(graph.focusNext.current).toBe(true);
});

it("leaves the focus alone when a coral click closes the box and the centre is outside it", () => {
  const graph = makeGraph(vi.fn(), 0, CLUSTER_OF);
  const { box } = renderBox(graph, true);

  fireEvent.click(box);

  expect(graph.focusNext.current).toBe(false);
});

// A box whose phases have the given concerns, each line as the cluster info lists it.
function renderConcernBox(concerns: string[]) {
  const cluster = { ...makeCluster(), concerns };
  const data: ClusterBoxData = {
    cluster,
    open: false,
    label: `${cluster.label}, needs checking`,
    chipDimmed: false,
  };
  render(
    <MantineProvider theme={theme} cssVariablesResolver={resolver}>
      <ReactFlowProvider>
        <GraphContext value={makeGraph(vi.fn())}>
          <ClusterBoxView
            {...({
              id: "cluster-2",
              data,
              width: 264,
              height: 128,
            } as unknown as NodeProps<ClusterBoxNode>)}
          />
        </GraphContext>
      </ReactFlowProvider>
    </MantineProvider>,
  );
  return screen.getByRole("button", {
    name: `${cluster.label}, needs checking`,
  });
}

it("points a box with concerns to all of their lines for screen readers", () => {
  const button = renderConcernBox([
    "Phase 1: Reads the wrong file.",
    "Phase 3: Tests were skipped.",
  ]);

  const described = document.getElementById(
    button.getAttribute("aria-describedby")!,
  );
  expect(described?.textContent).toBe(
    "Phase 1: Reads the wrong file. Phase 3: Tests were skipped.",
  );
});

it("shows each concern line on hover of a box with concerns", async () => {
  const button = renderConcernBox([
    "Phase 1: Reads the wrong file.",
    "Phase 3: Tests were skipped.",
  ]);

  fireEvent.mouseEnter(button);

  expect(
    await screen.findByText("Phase 3: Tests were skipped.", undefined, {
      timeout: 2000,
    }),
  ).toBeTruthy();
});

// A phase box for the given concern (null for none), with the phase's heading and no return.
function renderPhase(concern: string | null) {
  const phase: PhaseInfo = {
    index: 0,
    number: 2,
    kind: "change",
    kindLabel: "Change",
    steps: [4, 5],
    summary: "Edits the file",
    concern,
    returnsTo: null,
    loop: false,
    loopReason: null,
    cluster: 2,
    heading: "Phase 2 · Change · steps 4–5",
    returnLabel: null,
    label: "Phase 2, Change, steps 4–5",
  };
  const props = {
    id: "phase-0",
    data: { phase },
    width: 240,
    height: 80,
  } as unknown as NodeProps<PhaseBoxNode>;
  render(
    <MantineProvider theme={theme} cssVariablesResolver={resolver}>
      <PhaseBoxView {...props} />
    </MantineProvider>,
  );
}

it("marks a phase with a concern as needing checking on its heading", () => {
  renderPhase("Edits the wrong file.");

  expect(screen.getByText("Needs checking")).toBeTruthy();
});

it("shows no 'needs checking' on a phase without a concern", () => {
  renderPhase(null);

  expect(screen.queryByText("Needs checking")).toBeNull();
});
