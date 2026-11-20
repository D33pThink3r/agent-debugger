# Agent Run Debugger

The Agent Run Debugger shows what an AI agent did during an attempt at a task, so a person can find the step where the attempt went wrong and compare it with a successful attempt.

## Language

**Run**:
One complete attempt by an agent at one task, from start to finish.
_Avoid_: Trajectory, trace, session, attempt log

**Trajectory**:
The name of a run in the ATIF file format. Used only when talking about that format.
_Avoid_: Using it for the run in the UI or in our own discussion

**Step**:
One thing the agent did during a run, together with its result.
_Avoid_: Event, action, turn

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
