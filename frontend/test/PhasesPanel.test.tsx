// @vitest-environment jsdom
import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import PhasesPanel from "../src/PhasesPanel";
import type { PhasesView } from "../src/phasesView";

// The props the panel is given, with each callback a spy.
function handlers() {
  return {
    onCancel: vi.fn(),
    onShowProgress: vi.fn(),
    onRetry: vi.fn(),
    onStart: vi.fn(),
  };
}

function renderPanel(
  view: Exclude<PhasesView, { kind: "done" }>,
  spies = handlers(),
) {
  render(
    <MantineProvider env="test">
      <MemoryRouter initialEntries={["/runs/7/graph"]}>
        <PhasesPanel view={view} minHeight={300} {...spies} />
      </MemoryRouter>
    </MantineProvider>,
  );
  return spies;
}

// The frame is the element that holds the status region, and carries aria-busy.
function frame() {
  return screen.getByRole("status").closest("[aria-busy]") as HTMLElement;
}

beforeEach(() => {
  window.matchMedia = vi.fn().mockReturnValue({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("shows the text of the loading state", () => {
  renderPanel({ kind: "loading", text: "Loading phases …" });
  expect(screen.getByRole("status").textContent).toBe("Loading phases …");
});

it("shows the text of the starting state", () => {
  renderPanel({ kind: "starting", text: "Finding phases …" });
  expect(screen.getByRole("status").textContent).toBe("Finding phases …");
});

it("shows the text and the muted line of the waiting state", () => {
  renderPanel({ kind: "waiting", text: "Finding phases … step 80 of 155" });
  expect(screen.getByRole("status").textContent).toBe(
    "Finding phases … step 80 of 155",
  );
  expect(
    screen.getByText(
      "An AI model splits the run into phases. This takes up to a few minutes.",
    ),
  ).toBeTruthy();
});

it("shows the text of the stopped state", () => {
  renderPanel({
    kind: "stopped",
    text: "Stopped waiting. The phases are still being found.",
  });
  expect(screen.getByRole("status").textContent).toBe(
    "Stopped waiting. The phases are still being found.",
  );
});

it("shows the failed text in an alert, not in the status region", () => {
  renderPanel({ kind: "failed", text: "The AI service did not answer." });
  expect(screen.getByRole("alert").textContent).toBe(
    "The AI service did not answer.",
  );
  expect(screen.getByRole("status").textContent).toBe("");
});

it("shows the logged-out text as a link to the login page", () => {
  renderPanel({ kind: "logged-out", text: "Log in to find phases" });
  const link = screen.getByRole("link", { name: "Log in to find phases" });
  expect(link.getAttribute("href")).toBe("/login");
});

it("calls onCancel from the Cancel button while waiting", () => {
  const spies = renderPanel({
    kind: "waiting",
    text: "Finding phases … step 80 of 155",
  });
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(spies.onCancel).toHaveBeenCalledTimes(1);
});

it("has a Cancel button while starting, and none while loading", () => {
  renderPanel({ kind: "starting", text: "Finding phases …" });
  expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
  cleanup();
  renderPanel({ kind: "loading", text: "Loading phases …" });
  expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
});

it("calls onShowProgress from the Show progress button when stopped", () => {
  const spies = renderPanel({
    kind: "stopped",
    text: "Stopped waiting. The phases are still being found.",
  });
  fireEvent.click(screen.getByRole("button", { name: "Show progress" }));
  expect(spies.onShowProgress).toHaveBeenCalledTimes(1);
});

it("shows the unstarted text with a Find phases button that calls onStart", () => {
  const spies = renderPanel({
    kind: "unstarted",
    text: "This run has no phases yet",
  });
  expect(screen.getByRole("status").textContent).toBe(
    "This run has no phases yet",
  );
  fireEvent.click(screen.getByRole("button", { name: "Find phases" }));
  expect(spies.onStart).toHaveBeenCalledTimes(1);
});

it("calls onRetry from Try again when failed", () => {
  const spies = renderPanel({ kind: "failed", text: "Something went wrong." });
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(spies.onRetry).toHaveBeenCalledTimes(1);
});

it("is busy while loading, starting or waiting, and not otherwise", () => {
  renderPanel({ kind: "waiting", text: "Finding phases … step 80 of 155" });
  expect(frame().getAttribute("aria-busy")).toBe("true");
  cleanup();

  renderPanel({ kind: "loading", text: "Loading phases …" });
  expect(frame().getAttribute("aria-busy")).toBe("true");
  cleanup();

  renderPanel({ kind: "failed", text: "Something went wrong." });
  expect(frame().getAttribute("aria-busy")).toBe("false");
  cleanup();

  renderPanel({
    kind: "stopped",
    text: "Stopped waiting. The phases are still being found.",
  });
  expect(frame().getAttribute("aria-busy")).toBe("false");
});

it("sets the frame's least height from minHeight", () => {
  renderPanel({ kind: "loading", text: "Loading phases …" });
  expect(frame().style.getPropertyValue("--phases-min-height")).toBe("300px");
});

it("shows a spinner while busy, and a still dot under reduced motion", () => {
  // Mantine's spinner is a span inside the hidden wrapper; the still dot is an empty wrapper.
  const wrapper = () =>
    frame().querySelector("[aria-hidden]") as HTMLElement | null;
  renderPanel({ kind: "starting", text: "Finding phases …" });
  expect(wrapper()!.querySelector("span")).not.toBeNull();
  cleanup();

  window.matchMedia = vi.fn((query: string) => ({
    matches: query.includes("reduce"),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia;
  renderPanel({ kind: "starting", text: "Finding phases …" });
  expect(wrapper()!.children).toHaveLength(0);
});
