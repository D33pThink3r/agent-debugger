import { Stack } from "@mantine/core";
import { useParams } from "react-router";
import { getRun, isMissingRun } from "./api";
import { ErrorMessage } from "./ErrorMessage";
import { useLoad } from "./hooks";
import { NotFound } from "./NotFound";
import { parseRunId, type RunRoute } from "./routes";
import { RunView } from "./RunView";
import { StatusLine } from "./StatusLine";
import { BACKEND_DOWN_HINT } from "./text";
import { DISABLED_OPACITY } from "./theme";

// The run screen and the graph page: both routes render this at the same place in App, so
// moving between them keeps the loaded run instead of loading it again.
export default function RunPage({ route }: { route: RunRoute }) {
  const id = parseRunId(useParams().runId);
  return id === null ? <NotFound /> : <LoadedRun id={id} route={route} />;
}

function LoadedRun({ id, route }: { id: number; route: RunRoute }) {
  const { state, pending, reload } = useLoad(() => getRun(id), [id]);
  const run = state.data;

  // While another run loads, the status is still about the run before.
  if (!pending && state.status === "error" && isMissingRun(state.error)) {
    return <NotFound />;
  }
  const failed = !pending && state.status === "error";
  // The run before stays, faded and inert, until the next one arrives, so the page doesn't
  // empty and jump on every switch.
  const stale = run !== null && run.id !== id;

  return (
    // flex={1} down to RunView lets the card band and the graph fill the screen's height.
    <Stack component="section" gap="sm" flex={1} aria-busy={pending}>
      {failed && (
        <ErrorMessage onRetry={reload}>
          The run could not be loaded. {BACKEND_DOWN_HINT}
        </ErrorMessage>
      )}

      {!failed && run === null && <StatusLine>Loading run …</StatusLine>}

      {!failed && run !== null && (
        <Stack
          gap="sm"
          flex={1}
          inert={stale}
          style={stale ? { opacity: DISABLED_OPACITY } : undefined}
        >
          <RunView key={run.id} run={run} route={route} />
        </Stack>
      )}
    </Stack>
  );
}
