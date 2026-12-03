# Agent Run Debugger

The Agent Run Debugger shows what an AI agent did during an attempt at a task, so a person can find the step where the attempt went wrong and compare it with a successful attempt.

## Language

**Run**:
One complete attempt by an agent at one task, from start to finish.
_Avoid_: Trajectory, trace, session, attempt log

**Trajectory**:
The name of a run in the ATIF file format. Used only when talking about that format.
_Avoid_: Using it for the run in the UI or in our own discussion

**Import**:
To store a run in our database, from a dataset run or a run file, so the app can show it.
_Avoid_: Load, add, ingest

**Dataset run**:
A run in the nebius dataset (nebius/SWE-agent-trajectories on Hugging Face), numbered from 1 in the UI by its row. Importing a dataset run twice keeps one stored run.
_Avoid_: Row (in the UI), remote run

**Run file**:
A `.json` file that holds one run, in the same shape as a dataset run. Uploading the same run file twice stores two runs.
_Avoid_: Trajectory file, upload (for the file)

**Import popup**:
The popup that "Import runs" in the navbar opens, with two tabs: the dataset runs, one page at a time, and an upload for run files.
_Avoid_: Import dialog, import modal

**Step**:
One thing the agent did during a run, together with its result.
_Avoid_: Event, action, turn

**Step label**:
A short name for what a step did, made from its command: the command word and its first argument, without options, line numbers or quotes (`open src/widget.py 120` becomes `open src/widget.py`, `edit 1:4` becomes `edit`). A step without a command is labelled `message`. When the steps of two runs are aligned, steps with the same step label count as having done the same thing.
_Avoid_: Step name, signature, key

**First divergence**:
The first place where two aligned runs of the same task stop doing the same thing: the first pair of steps whose step labels differ, or a step only one of the runs has.
_Avoid_: Fork point, split, first difference

**AEN (agent execution node)**:
The on-screen card for one step, or any other piece of a run we need to show as its own unit: a message, function call, command, edit, agent output, or user input. The unit of display in the run and comparison views.
_Avoid_: Node (alone), card (alone), block

**Message**:
A step in which the AI printed text.
_Avoid_: Response, output

**Function call**:
A step in which the AI called a tool, with its arguments and what the tool returned.
_Avoid_: Tool use, invocation

**Command**:
A step in which the AI ran a shell command, with its output and exit code.
_Avoid_: Bash call, terminal step

**Edit**:
A step in which a file was changed, with the diff.
_Avoid_: Patch, write

**Reason**:
The agent's own explanation of why it took a step: the step's text without its command block. Not every step has one.
_Avoid_: Thought, rationale, explanation

**Key line**:
An output line that a rule marks as important: a failing test, an error, or a non-zero exit. The centre AEN counts them in badges, and the full content highlights them.
_Avoid_: Highlight (for the line itself), error line (when it can be a failing test or exit)

**Full content**:
Everything a step holds (reason, command or arguments, output), shown in a popup opened from the centre AEN.
_Avoid_: Details, expanded view

**Solved run**:
A run whose task was completed successfully.
_Avoid_: Passing run, success

**Failed run**:
A run whose task was not completed.
_Avoid_: Broken run, unsuccessful run

**Live run**:
A run that is still being written, shown step by step as its steps arrive.
_Avoid_: Streaming run

**Failure flag**:
A detector's finding that a step or a group of steps looks like a failure, with its evidence and the user's confirmation or rejection.
_Avoid_: Alert, error, warning
