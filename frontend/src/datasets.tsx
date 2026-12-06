// The datasets the import popup lists (DatasetRuns), each with its store, its words and how
// its rows look. The popup's dataset choice offers them in this order.
import type { ReactNode } from "react";
import type { DatasetRun, RunSource, SweChatSession } from "./api";
import { nebiusStore, sweChatStore } from "./datasetRunsStore";
import { IconCircleDashed } from "@tabler/icons-react";
import { DatasetRuns, type DatasetList } from "./DatasetRuns";
import { ResultLabel } from "./ResultLabel";
import { RunResultLabel, TaskCell } from "./RunTableParts";
import type { ResultLabelStyle } from "./stepResults";
import {
  DETAIL_SEPARATOR,
  formatDate,
  formatScore,
  plural,
  RUN_SOURCES,
} from "./text";
import { UNKNOWN_INK } from "./theme";

// nebius's runs: the task's name and title, and whether the agent solved it.
const nebius: DatasetList<DatasetRun> = {
  store: nebiusStore,
  name: `${RUN_SOURCES.nebius.inSentence} runs`,
  noun: "run",
  mainHeader: "Task",
  MainCell: ({ row, children }) => (
    <TaskCell instanceId={row.instance_id} title={row.task_title}>
      {children}
    </TaskCell>
  ),
  Result: ({ row }) => <RunResultLabel solved={row.solved} />,
  whyNotImportable: () => null, // every nebius run can be imported
};

// SWE-chat has no task title, so the line below the repo says when the session ran, how
// many tool calls it made and its score, whichever the dataset has. Not the agent: the list
// holds only sessions of the one agent that can be imported (backend/main.py).
function describeSession(session: SweChatSession): string {
  const parts = [
    formatDate(session.created_at),
    session.tool_call_count === null
      ? null
      : plural(session.tool_call_count, "tool call"),
    session.score === null ? null : formatScore(session.score),
  ];
  return parts.filter((part) => part !== null).join(DETAIL_SEPARATOR);
}

function SessionCell({
  row,
  children,
}: {
  row: SweChatSession;
  children: ReactNode;
}) {
  return (
    // The repo names the session; a session without one shows its id.
    <TaskCell
      instanceId={row.repo ?? row.session_id}
      title={describeSession(row)}
    >
      {children}
    </TaskCell>
  );
}

// A session without a score has no result, rather than a failed one. It has an icon too, in
// the unknown result's quiet ink, so its word lines up with "Solved" and "Failed" in the
// column (§2 Gestalt alignment) and its state doesn't rest on colour alone (§1).
const NO_SCORE: ResultLabelStyle = {
  label: "No score",
  icon: IconCircleDashed,
  color: UNKNOWN_INK,
};

function SessionResult({ row }: { row: SweChatSession }) {
  if (row.score === null) {
    return <ResultLabel result={NO_SCORE} c="dimmed" />;
  }
  return <RunResultLabel solved={row.solved} />;
}

const sweChat: DatasetList<SweChatSession> = {
  store: sweChatStore,
  name: `${RUN_SOURCES["swe-chat"].inSentence} sessions`,
  noun: "session",
  mainHeader: "Session",
  MainCell: SessionCell,
  Result: SessionResult,
  whyNotImportable: (row) => row.why_not_importable,
};

type ListProps = { onImported: () => void };

// The popup's dataset choice: its value, its label, and its list.
// The values are the sources their runs get (RunSource), so the labels are the run
// library's too.
export const DATASETS = [
  {
    value: "nebius",
    label: RUN_SOURCES.nebius.label,
    List: (props: ListProps) => <DatasetRuns dataset={nebius} {...props} />,
  },
  {
    value: "swe-chat",
    label: RUN_SOURCES["swe-chat"].label,
    List: (props: ListProps) => <DatasetRuns dataset={sweChat} {...props} />,
  },
] as const satisfies readonly {
  value: RunSource;
  label: string;
  List: (props: ListProps) => ReactNode;
}[];

export type DatasetChoice = (typeof DATASETS)[number]["value"];
