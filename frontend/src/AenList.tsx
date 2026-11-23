import { useState } from "react";
import { Button, List, Stack, Text, Title } from "@mantine/core";
import { getRun, importNebiusRun, type AenKind, type Run } from "./api";

const KIND_LABELS: Record<AenKind, string> = {
  edit: "Edit",
  function_call: "Function call",
  command: "Command",
  message: "Message",
};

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
        {!loading && !failed && run && `${run.aens.length} AENs imported`}
      </Text>

      {failed && (
        <Text role="alert" c="var(--mantine-color-error)">
          The run could not be imported. Check that the backend is running, then
          try again.
        </Text>
      )}

      {run && (
        <>
          <Title order={2}>{run.instance_id}</Title>
          <List type="ordered">
            {run.aens.map((aen) => (
              <List.Item key={aen.position}>
                <Text
                  span
                  style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
                >
                  {KIND_LABELS[aen.kind]}: {aen.command ?? aen.text}
                </Text>
              </List.Item>
            ))}
          </List>
        </>
      )}
    </Stack>
  );
}
