import { useParams } from "react-router";
import { LoadedRuns, loadRuns } from "./LoadedRuns";
import { NotFound } from "./NotFound";
import { parseRunId, type RunRoute } from "./routes";
import { RunView } from "./RunView";

// The run screen and the graph page: both routes render this at the same place in App, so
// moving between them keeps the loaded run instead of loading it again.
export default function RunPage({ route }: { route: RunRoute }) {
  const id = parseRunId(useParams().runId);
  if (id === null) return <NotFound />;
  return (
    <LoadedRuns ids={[id]} load={loadRuns}>
      {([run]) => <RunView key={run.id} run={run} route={route} />}
    </LoadedRuns>
  );
}
