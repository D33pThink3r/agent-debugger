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
import type { Step } from "../src/api";
import {
  AenNodeView,
  createSpotlight,
  GraphContext,
  type AenNode,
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

function makeStep(position: number): Step {
  return {
    position,
    kind: "command",
    text: `step ${position}`,
    command: "ls",
    output: null,
  };
}

function makeGraph(revealCentre: () => void, onSelect: () => void): GraphState {
  return {
    spotlight: createSpotlight({ centre: 3, hovered: null }),
    total: 10,
    onSelect,
    onHover: vi.fn(),
    onOpenFull: vi.fn(),
    centreNodeRef: { current: null },
    revealCentre,
    focusNext: { current: false },
    clusterOf: [],
    onToggle: vi.fn(),
  };
}

// The props React Flow passes a node. Only the ones AenNodeView reads matter.
function nodeProps(index: number): NodeProps<AenNode> {
  return {
    id: String(index),
    data: {
      aen: makeStep(index),
      index,
      label: `Step ${index + 1}`,
      chipDimmed: false,
    },
  } as unknown as NodeProps<AenNode>;
}

function renderNode(graph: GraphState, index: number) {
  render(
    <MantineProvider theme={theme} cssVariablesResolver={resolver}>
      <ReactFlowProvider>
        <GraphContext value={graph}>
          <AenNodeView {...nodeProps(index)} />
        </GraphContext>
      </ReactFlowProvider>
    </MantineProvider>,
  );
  return screen.getByRole("button", { name: `Step ${index + 1}` });
}

it("does not pan to the centre when a node that is not the centre gets focus", () => {
  const revealCentre = vi.fn();
  const onSelect = vi.fn();
  const button = renderNode(makeGraph(revealCentre, onSelect), 5);

  act(() => button.focus());

  // A press on this node focuses it first, so the old centre must not be revealed.
  expect(revealCentre).not.toHaveBeenCalled();
});

it("selects a node that is not the centre when it is clicked", () => {
  const revealCentre = vi.fn();
  const onSelect = vi.fn();
  const button = renderNode(makeGraph(revealCentre, onSelect), 5);

  fireEvent.click(button);

  expect(onSelect).toHaveBeenCalledWith(5);
});

it("moves the centre by an arrow key and asks for the focus to follow", () => {
  const onSelect = vi.fn();
  const graph = makeGraph(vi.fn(), onSelect);
  const button = renderNode(graph, 3);

  fireEvent.keyDown(button, { key: "ArrowRight" });

  expect(onSelect).toHaveBeenCalledWith(4);
  expect(graph.focusNext.current).toBe(true);
});

it("moves from the node's own index when a node that is not the centre gets an arrow key", () => {
  const onSelect = vi.fn();
  const button = renderNode(makeGraph(vi.fn(), onSelect), 5);

  fireEvent.keyDown(button, { key: "ArrowLeft" });

  expect(onSelect).toHaveBeenCalledWith(4);
});

it("leaves other keys to the caller", () => {
  const onSelect = vi.fn();
  const button = renderNode(makeGraph(vi.fn(), onSelect), 3);

  fireEvent.keyDown(button, { key: "a" });

  expect(onSelect).not.toHaveBeenCalled();
});

it("reveals the centre when the centre node gets focus, as Tab does", () => {
  const revealCentre = vi.fn();
  const button = renderNode(makeGraph(revealCentre, vi.fn()), 3);

  act(() => button.focus());

  expect(revealCentre).toHaveBeenCalledTimes(1);
});
