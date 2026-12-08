import { describe, expect, it } from "vitest";
import {
  getFitZoom,
  getViewCentre,
  getViewExtent,
  getViewportShowing,
  toGraph,
  toScreen as toScreenPoint,
} from "../src/graphShapes";
import { GRAPH } from "../src/theme";

describe("getFitZoom", () => {
  it("fits the whole run when it fits at or above the least fit zoom", () => {
    expect(
      getFitZoom({ width: 1000, height: 400 }, { width: 800, height: 400 }),
    ).toBe(0.8);
    // Height is the tighter side here.
    expect(
      getFitZoom({ width: 1000, height: 800 }, { width: 1000, height: 720 }),
    ).toBe(0.9);
  });

  it("fits exactly at the least fit zoom", () => {
    const run = { width: 1000, height: 300 };
    const frame = { width: 1000 * GRAPH.minFitZoom, height: 300 };
    expect(getFitZoom(run, frame)).toBe(GRAPH.minFitZoom);
  });

  it("opens at 75 %, not lower, when the run doesn't fit there", () => {
    expect(GRAPH.minFitZoom).toBe(0.75);
    // Fits at 50 %, which is above minZoom but below the fit's floor.
    expect(
      getFitZoom({ width: 2000, height: 400 }, { width: 1000, height: 400 }),
    ).toBe(GRAPH.minFitZoom);
    expect(
      getFitZoom({ width: 10000, height: 400 }, { width: 1000, height: 400 }),
    ).toBe(GRAPH.minFitZoom);
  });

  it("zooms a short run in no further than maxFillZoom", () => {
    expect(
      getFitZoom({ width: 300, height: 200 }, { width: 1000, height: 600 }),
    ).toBe(GRAPH.maxFillZoom);
  });
});

describe("getViewCentre", () => {
  const frame = { width: 1000, height: 400 };
  const gutter = 120;
  const pad = GRAPH.columnGap;

  // Where a graph point lands on screen, with (x, y) at the frame's middle.
  function toScreen(
    point: number,
    viewCentre: number,
    zoom: number,
    size: number,
  ) {
    return size / 2 + (point - viewCentre) * zoom;
  }

  it("keeps the centre AEN in view when the run doesn't fit", () => {
    const zoom = GRAPH.minFitZoom;
    const node = {
      left: 5000,
      top: 300,
      width: GRAPH.nodeWidth,
      height: GRAPH.nodeHeight,
    };
    const view = getViewCentre({
      zoom,
      frame,
      gutter,
      pad,
      runWidth: 10000,
      runHeight: 1200,
      node,
    });
    const left = toScreen(node.left, view.x, zoom, frame.width);
    const right = toScreen(node.left + node.width, view.x, zoom, frame.width);
    const top = toScreen(node.top, view.y, zoom, frame.height);
    const bottom = toScreen(node.top + node.height, view.y, zoom, frame.height);
    expect(left).toBeGreaterThanOrEqual(gutter);
    expect(right).toBeLessThanOrEqual(frame.width);
    expect(top).toBeGreaterThanOrEqual(0);
    expect(bottom).toBeLessThanOrEqual(frame.height);
    // In the middle of the room right of the lane names.
    expect((left + right) / 2).toBeCloseTo(gutter + (frame.width - gutter) / 2);
  });

  it("shows the whole run, starting at the left, when it fits", () => {
    const runWidth = 600;
    const runHeight = 300;
    const zoom = getFitZoom(
      { width: runWidth + 2 * pad, height: runHeight },
      { width: frame.width - gutter, height: frame.height },
    );
    const view = getViewCentre({
      zoom,
      frame,
      gutter,
      pad,
      runWidth,
      runHeight,
      node: { left: 0, top: 40, width: 100, height: 50 },
    });
    expect(toScreen(-pad, view.x, zoom, frame.width)).toBeCloseTo(gutter);
    expect(
      toScreen(runWidth + pad, view.x, zoom, frame.width),
    ).toBeLessThanOrEqual(frame.width + 1e-9);
    expect(toScreen(0, view.y, zoom, frame.height)).toBeGreaterThanOrEqual(0);
    expect(toScreen(runHeight, view.y, zoom, frame.height)).toBeLessThanOrEqual(
      frame.height,
    );
  });
});

describe("getViewExtent", () => {
  const frame = { width: 1000, height: 400 };
  const gutter = 120;
  const pad = GRAPH.columnGap;

  it("spans the run sideways and all its lanes when the run is long", () => {
    const [[x0, y0], [x1, y1]] = getViewExtent({
      zoom: 0.5,
      frame,
      gutter,
      pad,
      runWidth: 10000,
      runHeight: 1200,
    });
    expect(x0).toBe(-pad - gutter / 0.5);
    expect(x1).toBe(10000 + pad);
    expect(y0).toBe(0);
    expect(y1).toBe(1200);
  });

  it("is as wide as the view when the run is narrower, so it can't be dragged", () => {
    const [[x0], [x1]] = getViewExtent({
      zoom: 1,
      frame,
      gutter,
      pad,
      runWidth: 100,
      runHeight: 300,
    });
    expect(x1 - x0).toBe(frame.width);
  });

  it("stays centred on the run when all lanes fit the frame", () => {
    const [[, y0], [, y1]] = getViewExtent({
      zoom: 1,
      frame,
      gutter,
      pad,
      runWidth: 600,
      runHeight: 300,
    });
    expect(y1 - y0).toBe(frame.height);
    expect((y0 + y1) / 2).toBe(300 / 2);
  });

  it("allows the same view centres as getViewCentre clamps to", () => {
    const zoom = 0.5;
    const runWidth = 10000;
    const runHeight = 1200;
    const [[x0, y0], [x1, y1]] = getViewExtent({
      zoom,
      frame,
      gutter,
      pad,
      runWidth,
      runHeight,
    });
    const size = { width: frame.width, height: frame.height };
    const far = (left: number, top: number) =>
      getViewCentre({
        zoom,
        frame,
        gutter,
        pad,
        runWidth,
        runHeight,
        node: { left, top, width: GRAPH.nodeWidth, height: GRAPH.nodeHeight },
      });
    const lowest = far(-1e9, -1e9);
    const highest = far(1e9, 1e9);
    expect(lowest.x).toBeCloseTo(x0 + size.width / 2 / zoom);
    expect(highest.x).toBeCloseTo(x1 - size.width / 2 / zoom);
    expect(lowest.y).toBeCloseTo(y0 + size.height / 2 / zoom);
    expect(highest.y).toBeCloseTo(y1 - size.height / 2 / zoom);
  });
});

describe("toScreen and toGraph", () => {
  // Panned 100 px right and 40 px up, at half size.
  const viewport = { x: 100, y: -40, zoom: 0.5 };

  it("puts a graph point where the view shows it", () => {
    expect(toScreenPoint(viewport, { x: 200, y: 300 })).toEqual({
      x: 200,
      y: 110,
    });
  });

  it("finds the graph point at a place on screen", () => {
    expect(toGraph(viewport, { x: 200, y: 110 })).toEqual({ x: 200, y: 300 });
  });

  it("finds the view that shows a graph point at a place on screen", () => {
    expect(
      getViewportShowing({ x: 200, y: 300 }, { x: 200, y: 110 }, 0.5),
    ).toEqual(viewport);
  });
});
