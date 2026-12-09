import { Select, SimpleGrid } from "@mantine/core";
import { useLocation, useNavigate } from "react-router";
import type { RunSummary } from "./api";
import {
  arrangeForPicking,
  getPickable,
  getRunName,
  sameTask,
  type RunSide,
} from "./comparison";
import { useMotion } from "./hooks";
import { compareViewPath, matchCompareView } from "./routes";
import { describeRun, RunLines } from "./RunTableParts";
import { CHOOSE, NO_OTHER_RUN } from "./text";
import { SIDE_BY_SIDE } from "./theme";

// One run's dropdown. Each option shows the run as the run sidebar does (RunLines), and the
// chosen run shows in words (describeRun). Searchable, so a long list can be narrowed by
// typing a task's name, and a real combobox, so the keyboard and screen readers work with
// it (§1 keyboard, semantics).
function RunSelect({
  side,
  runs,
  value,
  placeholder,
  onChange,
}: {
  side: RunSide;
  runs: RunSummary[];
  value: number | undefined;
  placeholder: string;
  onChange: (runId: number) => void;
}) {
  const motion = useMotion();
  const byId = new Map(runs.map((run) => [String(run.id), run]));
  return (
    <Select
      label={getRunName(side)}
      placeholder={placeholder}
      data={runs.map((run) => ({
        value: String(run.id),
        label: describeRun(run),
      }))}
      value={value === undefined ? null : String(value)}
      onChange={(id) => id !== null && onChange(Number(id))}
      renderOption={({ option }) => {
        const run = byId.get(option.value);
        return run && <RunLines run={run} />;
      }}
      disabled={runs.length === 0}
      searchable
      allowDeselect={false}
      comboboxProps={{ transitionProps: motion }}
    />
  );
}

// The comparison's two dropdowns (#20), with the runs (empty while they load) and the runs
// chosen so far (the address's, A first). Run A can be any run whose task has another run;
// Run B only another run of Run A's task, since the backend compares only runs of one task
// (arrangeForPicking, §2 error prevention). The runs that can't be chosen are left out of
// the list, but a run the address holds always shows in its dropdown, so the dropdowns
// agree with the run sidebar's marks, even for the only run of its task or a Run B of
// another task. Choosing a run changes the address, so the comparison opens once both are
// chosen, in the view shown. A new Run A keeps Run B if it is of the same task.
export function RunPickers({
  runs,
  chosen,
}: {
  runs: RunSummary[];
  chosen: number[];
}) {
  const navigate = useNavigate();
  // The view shown, read from the address as the run sidebar does: a new pair opens in it too.
  const view = matchCompareView(useLocation().pathname);
  const [runA, runB] = chosen;
  const findRun = (id: number | undefined) => runs.find((run) => run.id === id);
  // The dropdown's runs, with the run the address holds for it first if it isn't one.
  const withChosen = (options: RunSummary[], id: number | undefined) => {
    const run = findRun(id);
    return run && !options.includes(run) ? [run, ...options] : options;
  };
  const others = getPickable(
    arrangeForPicking(runs, runA ?? null),
    runA ?? null,
  );
  const firsts = withChosen(getPickable(arrangeForPicking(runs, null)), runA);
  const seconds = runA === undefined ? [] : withChosen(others, runB);

  function chooseA(id: number) {
    const a = findRun(id);
    const b = findRun(runB);
    const keepB = a && b && a !== b && sameTask(a, b);
    navigate(
      keepB ? compareViewPath(view, id, b.id) : compareViewPath(view, id),
    );
  }

  return (
    <SimpleGrid {...SIDE_BY_SIDE}>
      <RunSelect
        side={0}
        runs={firsts}
        value={runA}
        placeholder={`${CHOOSE} a run`}
        onChange={chooseA}
      />
      {/* Empty until Run A is chosen; its placeholder says why, so the disabled dropdown
          doesn't leave the reader guessing (§2 error prevention). */}
      <RunSelect
        side={1}
        runs={seconds}
        value={runB}
        placeholder={
          runA === undefined
            ? `${CHOOSE} ${getRunName(0)} first`
            : others.length > 0
              ? `${CHOOSE} a run of the same task`
              : NO_OTHER_RUN
        }
        onChange={(id) =>
          runA !== undefined && navigate(compareViewPath(view, runA, id))
        }
      />
    </SimpleGrid>
  );
}
