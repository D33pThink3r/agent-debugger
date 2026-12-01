import { useState } from "react";
import { Button, Stack, Text, Title } from "@mantine/core";
import { getRun, importNebiusRun, type Run } from "./api";
import { RunView } from "./RunView";

// The dataset row to import. Choosing a run comes with #5.
const ROW = 0;

export default function AenList() {
  const [run, setRun] = useState<Run | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  async function handleImport() {
    setLoading(true);
    setFailed(false);
    try {
      const id = await importNebiusRun(ROW);
      setRun(await getRun(id));
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <Stack align="flex-start" gap="md" mt="md" aria-busy={loading}>
      <Button onClick={handleImport} loading={loading}>
        Import run
      </Button>

      <Text role="status">
        {loading && "Importing run …"}
        {!loading && !failed && !run && "No runs yet"}
        {!loading && !failed && run && `${run.steps.length} steps imported`}
      </Text>

      {failed && (
        <Text role="alert" c="var(--mantine-color-error)">
          The run could not be imported. Check that the backend is running, then
          try again.
        </Text>
      )}

      {run && (
        <Stack gap="xl" w="100%">
          <Stack component="section" gap="sm">
            <Title
              order={2}
              ff="monospace"
              style={{ overflowWrap: "anywhere" }}
            >
              {run.instance_id}
            </Title>
            <RunView key={run.id} steps={run.steps} />
          </Stack>
        </Stack>
      )}
    </Stack>
  );
}
