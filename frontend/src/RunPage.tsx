import { Stack, Title } from "@mantine/core";
import { useParams } from "react-router";
import { getRun, isMissingRun } from "./api";
import { ErrorMessage } from "./ErrorMessage";
import { useLoad } from "./hooks";
import { NotFound } from "./NotFound";
import { parseRunId } from "./routes";
import { RunView } from "./RunView";
import { StatusLine } from "./StatusLine";
import { BACKEND_DOWN_HINT } from "./text";
import { DISABLED_OPACITY, WRAP } from "./theme";

// One run, by the id in its address (/runs/<id>).
export default function RunPage() {
  const id = parseRunId(useParams().runId);
  return id === null ? <NotFound /> : <LoadedRun id={id} />;
}

function LoadedRun({ id }: { id: number }) {
  const { state, pending, reload } = useLoad(() => getRun(id), [id]);
  const run = state.data;

  // While another run loads, the status is still about the run before.
  if (!pending && state.status === "error" && isMissingRun(state.error)) {
    return <NotFound />;
  }
  const failed = !pending && state.status === "error";
  // The run before stays, faded and out of reach, until the next one arrives, so the page
  // doesn't empty and jump on every switch (§4 CLS). Faded, it doesn't read as this
  // address's run.
  const stale = run !== null && run.id !== id;

  return (
    // flex={1} down to RunView lets the card band fill the screen's height (#13).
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
          {/* The page's heading at the h2 size, so a long id fits a phone's width and
              leaves the cards their room. */}
          <Title order={1} fz="h2" ff="monospace" style={WRAP}>
            {run.instance_id}
          </Title>
          <RunView key={run.id} run={run} />
        </Stack>
      )}
    </Stack>
  );
}
