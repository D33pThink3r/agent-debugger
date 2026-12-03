import { useState } from "react";
import { Button, Stack, Text, Title } from "@mantine/core";
import { getRun, importNebiusRun, type Run } from "./api";
import { RunView } from "./RunView";
import { BACKEND_DOWN_HINT } from "./text";
import { ERROR_TEXT_COLOR } from "./theme";

// The dataset row to import. Choosing a run comes with #40.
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
    // flex={1} down to RunView lets the card band fill the screen's height (#13).
    <Stack align="flex-start" gap="md" mt="md" flex={1} aria-busy={loading}>
      <Button onClick={handleImport} loading={loading}>
        Import run
      </Button>

      <Text role="status">
        {loading && "Importing run …"}
        {!loading && !failed && !run && "No runs yet"}
        {!loading && !failed && run && `${run.steps.length} steps imported`}
      </Text>

      {failed && (
        <Text role="alert" c={ERROR_TEXT_COLOR}>
          The run could not be imported. {BACKEND_DOWN_HINT}
        </Text>
      )}

      {run && (
        <Stack gap="xl" w="100%" flex={1}>
          <Stack component="section" gap="sm" flex={1}>
            <Title
              order={2}
              ff="monospace"
              style={{ overflowWrap: "anywhere" }}
            >
              {run.instance_id}
            </Title>
            <RunView key={run.id} run={run} />
          </Stack>
        </Stack>
      )}
    </Stack>
  );
}
