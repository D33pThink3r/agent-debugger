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

**SWE-chat session**:
One coding session in the SWE-chat dataset (SALT-NLP/SWE-chat on Hugging Face, gated: the backend needs `HF_TOKEN`), a row of its `sessions` table with a transcript file. Only Claude Code sessions can be imported, each as one run: importing a session twice keeps one stored run. Its first prompt is the run's task, and its session id is the run's `instance_id`.
_Avoid_: Chat, conversation, dataset run (that is nebius's)

**Login session**:
What lets one browser change data (import runs, message agents) after logging in with the shared demo key, typed on the login page or carried in the poster's QR code. It lives in the `__Host-session` cookie and a row of our `sessions` table, and ends after a day without requests, three days after login, or at logout. Reading runs needs none.
_Avoid_: Session (alone: a SWE-chat session is something else), account, user

**Source**:
Where a stored run came from: `nebius` (a dataset run), `swe-chat` (a SWE-chat session) or `file` (a run file). Not stored: the backend reads it from the run's columns.
_Avoid_: Origin, provider, dataset (for a run file)

**Score**:
How well the source itself judged a run went, kept as a number: for a SWE-chat session, its `session_success` (0 to 100). A score of 70 or more counts as a solved run, less or none as a failed run. Runs from nebius and run files have none.
_Avoid_: Success rate, grade, rating

**Import popup**:
The popup that "Import runs" in the run library opens, with two tabs: the datasets (nebius's dataset runs or SWE-chat sessions, one list at a time, which loads more as you scroll), and an upload for run files.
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
A step in which the AI printed text. In a SWE-chat session, a prompt the person sent after the task is also a message, whose text starts with `User: `. It is never stored with the user input kind, because that kind marks the task.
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

**Rejected edit**:
An edit the editor refused because it would introduce a syntax error.

**Reason**:
The agent's own explanation of why it took a step: the step's text without its command block. Not every step has one.
_Avoid_: Thought, rationale, explanation

**Key line**:
A line in a step's output or stderr that a rule marks as important: a failing test, an error, or a non-zero exit. The centre AEN counts the output's key lines in badges, and the full content highlights them in both.
_Avoid_: Highlight (for the line itself), error line (when it can be a failing test or exit)

**Standard error (stderr)**:
The second stream a command writes to, shown in its own section of the full content, and only when the source recorded it separately. It is not the same as errors: many tools write normal progress there, and errors often go to the output. Never guessed from the output.
_Avoid_: Error output, errors (for the whole stream)

**Fold**:
The row in a long output or stderr that stands for the lines left out of the middle, and shows or hides them when clicked.
_Avoid_: Truncation (nothing is cut off), "show more" (that is the fold's label, not its name)

**Full content**:
Everything a step holds (reason, command or arguments, output), shown in a popup opened from the centre AEN.
_Avoid_: Details, expanded view

**Task**:
What the agent was asked to do in a run: the problem statement it starts from. On the run screen it is the first AEN, before step 1, shown with the user input kind.
_Avoid_: Prompt, issue (for the task itself)

**Timeline**:
The bar under the AENs on the run screen, and under the graph on the graph page: a wave with one segment per AEN, the task's first, and each step's in its result's colour. Clicking or dragging it moves the centre AEN.
_Avoid_: Scrubber, progress bar, slider (in the UI)

**Playhead**:
The timeline's position marker, a coral line with a grip, always on the centre AEN. With keyboard focus, the arrow keys move it.
_Avoid_: Thumb, cursor, handle

**Run overview**:
The two panels under the timeline on the run screen (not on the graph page): the run's steps counted by result, and its AENs counted by kind. Where the centre step sits in the run is on its card ("Step 62 of 155").
_Avoid_: Run summary, stats, dashboard

**Provenance graph**:
The graph page's view of a run (`/runs/<id>/graph`, reached with the run screen's "Graph" button): one node per AEN, left to right in run order, in one lane per file the run works on, plus a Run lane for the task and the steps that touch no file. Selecting a node makes it the centre AEN, which the address keeps as `?step=N` on both pages.
_Avoid_: Flow chart, DAG, tree

**Lane**:
A row of the provenance graph: one per file the run works on, in the order the run first touches them, and the Run lane on top for the task and the steps that touch no file. The lane names stay in a column on the left.
_Avoid_: Row, track, swimlane (in the UI)

**File link**:
An arrow in the provenance graph from the step that last changed a file (an applied edit, or a created file) to a later step that works on that file. It shows which change a step builds on.
_Avoid_: Dependency, data flow, edge (in the UI)

**Run sidebar**:
The panel left of the run screen and the graph page that lists every imported run, newest first, and marks the open one. Choosing a run opens it in place, on the same page. Its toggle sits at the far left of the navbar; closed, the sidebar takes no room. The run library has none, since it lists the runs itself.
_Avoid_: Navbar, drawer, run list (for the panel)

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

**Detector**:
A rule that reads a run's steps and returns the failure flags it finds, each with its evidence steps, such as the error streak detector (3 or more errors in a row).
_Avoid_: Checker, analyzer, linter

**Error cascade**:
A failure flag for one failed step and at least two later failed steps that repeat its error, matched by their key error lines (same error type, same identity, similar text). Successes may come between them.
_Avoid_: Error chain (for the flag), repeated error

**Key error line**:
The line of a failed step's output that names its error: pytest's last FAILED or ERROR line, a traceback's last exception line (also after pytest's E), or a "not found" line. Its identity is what it says failed: quoted names, HTTP status, URL, path, test, and the function that raised it. The error cascade detector compares these.
_Avoid_: Error message (the whole output)

**Verdict**:
A user's judgement on a failure flag: confirmed (a real problem) or rejected (a false alarm). It can be undone, and it stays when the detectors run again.
_Avoid_: Vote, rating, feedback (for the stored value)
