import type { ReactNode } from "react";
import { Stack } from "@mantine/core";
import { getRun, isMissingRun, type Run } from "./api";
import { ErrorMessage } from "./ErrorMessage";
import { useLoad } from "./hooks";
import { NotFound } from "./NotFound";
import { StatusLine } from "./StatusLine";
import {
  LOADING_RUN,
  LOADING_RUNS,
  RUN_NOT_LOADED,
  RUNS_NOT_LOADED,
} from "./text";
import { outOfReach } from "./theme";

// The runs with these ids, in this order.
export function loadRuns(ids: number[]): Promise<Run[]> {
  return Promise.all(ids.map(getRun));
}

// The one way a page loads and shows runs by their ids: the run page (one run, loadRuns)
// and the comparison (two runs and their comparison, #20). A run that doesn't exist shows
// "Page not found", with its way back to the run library (#37). `children` shows what
// `load` gave.
export function LoadedRuns<T>({
  ids,
  load,
  children,
}: {
  ids: number[];
  load: (ids: number[]) => Promise<T>;
  children: (data: T) => ReactNode;
}) {
  const { state, pending, reload } = useLoad(() => load(ids), ids);
  const data = state.data;
  const singleRun = ids.length === 1;

  // While other runs load, the status is still about the runs before.
  if (!pending && state.status === "error" && isMissingRun(state.error)) {
    return <NotFound />;
  }
  const failed = !pending && state.status === "error";
  // The runs before stay, faded and inert, until the next ones arrive, so the page doesn't
  // empty and jump on every switch (§4 CLS).
  const stale = pending && data !== null;

  return (
    // flex={1} down to the page's view lets the run page's card band fill the screen.
    <Stack component="section" gap="sm" flex={1} aria-busy={pending}>
      {failed && (
        <ErrorMessage onRetry={reload}>
          {singleRun ? RUN_NOT_LOADED : RUNS_NOT_LOADED}
        </ErrorMessage>
      )}

      {!failed && data === null && (
        <StatusLine>{singleRun ? LOADING_RUN : LOADING_RUNS}</StatusLine>
      )}

      {!failed && data !== null && (
        <Stack gap="sm" flex={1} {...outOfReach(stale)}>
          {children(data)}
        </Stack>
      )}
    </Stack>
  );
}
