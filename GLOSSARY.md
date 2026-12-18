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
To store a run in our database, from a dataset run, a SWE-chat session, a run file or a Claude Code transcript, so the app can show it.
_Avoid_: Load, add, ingest

**Dataset run**:
A run in the nebius dataset (nebius/SWE-agent-trajectories on Hugging Face), numbered from 1 in the UI by its row. Importing a dataset run twice keeps one stored run.
_Avoid_: Row (in the UI), remote run

**Run file**:
A `.json` file that holds one run, in the same shape as a dataset run. Uploading the same run file twice stores two runs.
_Avoid_: Trajectory file, upload (for the file)

**Claude Code transcript**:
A `.jsonl` file in which Claude Code records one session, uploaded like a run file and read as a SWE-chat session's transcript is. It is stored as one run with no score and no hidden tests, so it counts as a failed run. Its session id (or, without one, the file's name) is the run's `instance_id`. Uploading the same transcript twice stores two runs.
_Avoid_: Run file (that is the `.json` shape), Claude Code session (a SWE-chat session is something else), log

**SWE-chat session**:
One coding session in the SWE-chat dataset (SALT-NLP/SWE-chat on Hugging Face, gated: the backend needs `HF_TOKEN`), a row of its `sessions` table with a transcript file. Only Claude Code sessions can be imported, each as one run: importing a session twice keeps one stored run. Its first prompt is the run's task, and its session id is the run's `instance_id`.
_Avoid_: Chat, conversation, dataset run (that is nebius's)

**Login session**:
What lets one browser change data (import runs, message agents) after logging in with the shared demo key, typed on the login page or carried in the poster's QR code. It lives in the `__Host-session` cookie and a row of our `sessions` table, and ends after a day without requests, three days after login, or at logout. Reading runs needs none.
_Avoid_: Session (alone: a SWE-chat session is something else), account, user

**Source**:
Where a stored run came from: `nebius` (a dataset run), `swe-chat` (a SWE-chat session), `claude-code` (a Claude Code transcript) or `file` (a run file). Not stored: the backend reads it from the run's columns.
_Avoid_: Origin, provider, dataset (for a run file)

**Score**:
How well the source itself judged a run went, kept as a number: for a SWE-chat session, its `session_success` (0 to 100). A score of 70 or more counts as a solved run, less or none as a failed run. Runs from nebius, run files and Claude Code transcripts have none.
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

**Phase**:
A stretch of consecutive steps in a run that together do one kind of work, such as finding the code to change or checking a change. A run's phases follow each other without gaps or overlaps and cover every step. Each has one kind: explore, reproduce, change, verify, wrap up, other, or unclear when the kind of work can't be told. Proposed by an AI model, so it is a reading of the run, not a fact.
_Avoid_: Cluster (that is a phase with its returns), segment, stage, group

**Phase search**:
One request to the AI model to find a run's phases, started by a person and kept running when they leave. It is reading (the model reads the run and has written nothing yet), writing (its answer has reached step N), done, or failed with a reason. A run has at most one at a time; a new one replaces the run's phases only when it succeeds.
_Avoid_: Phases call, phase job, stage (that word is avoided for phases)

**Cluster**:
A phase together with all its returns, shown as one region with its steps inside, and a one-sentence summary of what happened there. Its steps need not be consecutive: when the agent comes back to the same work, the run re-enters the cluster. A cluster with a concern is marked "AI concern".
_Avoid_: Bubble, group, phase (that is one consecutive stretch)

**Concern**:
The AI model's one-sentence reason why a phase needs checking. A phase has at most one. It says the phase may be where the run went wrong, not that it is. Each concern is also shown as a failure flag marked as the AI's.
_Avoid_: Possible failure, warning

**Analysis**:
The AI model's reading of why a run ended as it did, made on request for a run with a reference fix: where the run went off track, naming a phase, and a few claims that each cite steps, checked against the run's outcome. A reading, not a verdict (that is a person's).
_Avoid_: Diagnosis, root cause, explanation

**Return**:
A later phase that works on the same thing as an earlier phase of the run, such as running the same test again after a change. Most returns are normal iteration.
_Avoid_: Repeat, revisit, cycle

**Loop**:
A return where nothing useful changed since the earlier phase: the agent is going in circles. Every loop is a return, but most returns are not loops. Proposed by an AI model, like the phases.
_Avoid_: Cycle, retry, error cascade (that is a failure flag about repeated errors)

**First divergence**:
The first place where two aligned runs of the same task stop doing the same thing: the first pair of steps whose step labels differ, or a step only one of the runs has. The **phase-level** first divergence is the same for their phases: the first pair of phases that don't match (see Matching phases), or a phase only one of the runs has.
_Avoid_: Fork point, split, first difference

**Matching phases**:
Two phases, one from each of two runs of the same task, that count as doing the same work when their phases are aligned: the same kind, and at least one file both work on. Two paths name the same file when one ends with the other, whole parts only, since the model may write a path from the repo's root in one run and from the container's in the other (`/testbed/astropy/io/fits.py` and `astropy/io/fits.py`). When either names no files, the kind alone decides. Found by a rule, with no AI model asked, although the phases themselves come from one.
_Avoid_: Same phase, equal phases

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

**Applied edit**:
An edit the editor accepted: its output says "File updated". A rejected edit and an edit with no recorded output aren't applied, so they never changed the file as far as the log shows.
_Avoid_: Successful edit (an edit's result is Success for the same reason, but "applied" says what happened to the file)

**Rejected edit**:
An edit the editor refused because it would introduce a syntax error.

**File state**:
A file as it was after a step, put together from what the outputs printed and the edits made since, with a label for how much the log tells: **recorded** (the lines are as an output printed them, and nothing changed the file since), **reconstructed** (later edits replayed on a printed view) or **unknown** (an edit with no recorded output, an edit that can't be read, or a shell command may have changed it). The log rarely holds a whole file, so the lines it never printed are shown as gaps.
_Avoid_: File contents, snapshot (both suggest the whole file is known)

**Reason**:
The agent's own explanation of why it took a step: the step's text without its command block. Not every step has one.
_Avoid_: Thought, rationale, explanation

**Key line**:
A line in a step's output or stderr that a rule marks as important: a failing test, an error, or a non-zero exit. The centre AEN counts the output's key lines in badges, and the full content highlights them in both.
_Avoid_: Highlight (for the line itself), error line (when it can be a failing test or exit)

**Where-to-look hint**:
The AI model's two-sentence answer for one step with long output, asked for with "Where should I look?": why the agent ran the command, and which line of the output to read. It names one line, which the full content marks "Look here". Unlike a key line, it comes from the AI, not a rule. Stored once per step, and dropped when the run's phases are found again.
_Avoid_: Explanation, summary, key line (that is a rule's)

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

**Cluster graph**:
The graph page's view of a run (`/runs/<id>/graph`, reached with the run screen's "Graph" button): one box per cluster, left to right in run order, from the phases the AI finds, with the task as a node left of the first box. Opening a box shows its phases and their steps. Selecting a step makes it the centre AEN, which the address keeps as `?step=N` on both pages. Formerly the provenance graph (one lane per file), replaced in #59.
_Avoid_: Provenance graph, flow chart, DAG, tree

**Arrow**:
A line between two boxes of the cluster graph, for each move from one cluster to another between consecutive phases. Its style tells the move apart: a first visit (normal), a return (into a cluster already visited), or a loop (dashed). Thicker when the move was passed more often.
_Avoid_: Edge, link, dependency (in the UI)

**Track**:
One of several arrows between the same two boxes, either direction, drawn side by side along one route, like the lanes of a two-lane road.
_Avoid_: Lane (that was a file's row in the retired provenance graph)

**Run sidebar**:
The panel left of the run screen and the graph page that lists every imported run, newest first, and marks the open one. Choosing a run opens it in place, on the same page. Its toggle sits at the far left of the navbar; closed, the sidebar takes no room. The run library has none, since it lists the runs itself.
_Avoid_: Navbar, drawer, run list (for the panel)

**Solved run**:
A run whose task was completed successfully.
_Avoid_: Passing run, success

**Failed run**:
A run whose task was not completed.
_Avoid_: Broken run, unsuccessful run

**Final patch**:
The code change a run submitted at its end: nebius's `generated_patch`, stored with the run and read in slices as the `final_patch` artifact. A run may have none, an empty one, or one Hugging Face cut short (truncated).
_Avoid_: Patch (alone), diff (for the whole change), solution, Edit (that is one step's change)

**Evaluation log**:
The log of the hidden tests run on the final patch after the run ended: nebius's `eval_logs`, stored with the run and read in slices as the `eval_log` artifact. It is what the solved or failed judgement of a dataset run or a run file comes from. SWE-chat sessions have none.
_Avoid_: Test log, eval output, test results (for the log itself)

**Hidden tests**:
The tests the benchmark runs on the final patch after the run ended; the agent never saw them. Their results are read from the evaluation log on every request, as the outcome's evaluation: counts from pytest's summary line (or unittest's report), and each listed test with its status and its line in the log.
_Avoid_: Unit tests (for these), test suite, the agent's tests (those are steps)

**Hunk**:
One changed region of a file in a patch, with the lines it removes and adds. Numbered per file from 0 in the API.
_Avoid_: Chunk, block, change (alone)

**Scratch file**:
A file the run added only for itself, such as `reproduce.py`: a new file in the final patch whose name starts with `reproduce`, `repro`, `debug`, `scratch`, `test_repro` or `issue`, or a new `.py` file at the repository's root. A file the project already had never is one, and neither is a new file the reference fix creates too.
_Avoid_: Temp file, helper file, junk file

**Reference fix**:
The task's correct patch, from nebius/SWE-bench-extra on Hugging Face (its `patch` column), with the tests it makes pass and must keep passing. Importing a dataset run fetches it in the background, after the import has answered; otherwise the first request for a run's outcome (a dataset run or a run file) fetches it. It is stored once per task in the `tasks` table, also when the dataset has no row for the task ("not found"), but only when Hugging Face's answer is complete (not partial). SWE-chat sessions have none. Its version, changelog and docs files are marked ignored: no run is expected to change them.
_Avoid_: Gold patch, solution, correct answer, ground truth (in the UI)

**Target test**:
A hidden test the reference fix makes pass: one of the task's `FAIL_TO_PASS` tests. Matched to the evaluation log's tests by its exact id: passed, failed, or not reported or skipped (missing from the log, or reported as SKIPPED or XPASS).
_Avoid_: Failing test (it may pass), F2P (in the UI)

**Kept test**:
A hidden test that must keep passing with the fix: one of the task's `PASS_TO_PASS` tests. One that failed in the evaluation log is a kept test that broke.
_Avoid_: Regression test, P2P (in the UI)

**Matching edit**:
An applied edit whose new lines match a hunk of the final patch: `exact` when all the hunk's added lines (leaving out blank lines and lines of only brackets or punctuation) appear in it, in order, and `partial` when at least half do. Edits to the hunk's file not known to be applied are listed apart: the ones the editor refused are its rejected attempts, and the ones with no output recorded are its edits with no recorded output. Found by matching text, so it is a lead to the step that wrote the change, not proof.
_Avoid_: The step that caused the failure, culprit step, root cause

**Outcome**:
How a run ended: its judgement and its artifacts (final patch and evaluation log), each with its availability, the hidden tests' results, the final patch's files and hunks with their matching edits, and its task's reference fix with the results of its target and kept tests and how far each changed file is from it, as `GET /api/runs/{id}/outcome` answers. The stored columns it is made of are the run's artifacts, not its outcome.
_Avoid_: Result (that is one step's), status (alone)

**Outcome summary**:
The outcome's one-line category and headline, given only when a rule is certain: `solved`, `no_code_change`, `other_files` (the final patch and the reference fix change different files), `other_region` (the same file, a region away), `kept_test_broke` or `target_test_failing`, checked in this order. With it, the step to start at ("Start here"): the latest exact matching edit of the hunk the rule names, a lead, not proof. Without a certain rule there is no category, only the evidence: the failed target tests, the hunks with their matching edits, what the run did with the reference files it didn't change, the failure flags not rejected, a cut-off run and the scratch files. Computed on every request, never stored.
_Avoid_: Diagnosis, verdict (that is a person's), root cause

**Evidence line**:
One line of the outcome summary's evidence: a recorded fact in words, with what it cites (its steps, a hunk of the final patch, or a hidden test), each of which the run page can open. A line reports what was recorded; it never says why the run failed.
_Avoid_: Reason (that is a step's), cause, explanation

**Rejected attempt**:
An edit to a hunk's file that the editor refused (a rejected edit). Listed per hunk of the final patch, as ranges of steps ("Rejected attempts: Steps 16–35").
_Avoid_: Failed edit, retry, an edit with no output (that is an edit with no recorded output)

**Edit with no recorded output**:
An edit to a hunk's file whose step has no output in the log, so whether it was applied is unknown. It isn't a rejected attempt. Listed per hunk of the final patch in its own row, as ranges of steps ("No output recorded: Step 36"). The backend sends both kinds in a hunk's `rejected_attempts`, told apart by their result (`rejected` or `outcome_unknown`).
_Avoid_: Rejected attempt, failed edit

**Placement**:
Where a file of the final patch is against the reference fix, in words: "Same region" when their hunks' old lines overlap, "About N lines apart" otherwise, or "Only in the final patch" or "Only in the reference fix". Ignored reference files aren't placed.
_Avoid_: Correct location, right place, score

**Judgement**:
The source's decision that a run is solved or failed: by its hidden tests for a dataset run or a run file, by its AI score for a SWE-chat session. Not a verdict, which is a person's.
_Avoid_: Verdict (for the source's decision), label, grade

**Stop reason**:
How a run ended, from its `exit_status`, in plain words: `submitted (exit_context)` reads "Submitted automatically after the run got too long".

**Availability**:
Whether an artifact of a run can be read: `not_fetched` (a dataset run imported before artifacts were stored), `missing`, `empty`, `truncated` (Hugging Face cut it short) or `present`. Worked out from the stored columns on every request, never stored.
_Avoid_: Status (alone), state

**Live run**:
A run that is still being written, shown step by step as its steps arrive.
_Avoid_: Streaming run

**Failure flag**:
A detector's finding that a step or a group of steps looks like a failure, with its evidence and the user's confirmation or rejection.
_Avoid_: Alert, error, warning

**Detector**:
A rule that reads a run's steps and returns the failure flags it finds, each with its evidence steps, such as the rejected edits detector. The Flags panel merges flags about the same steps into one, with a severity: how many detectors (and the AI analysis) found it. The AI model's phases count as one more detector: each concern becomes a failure flag marked as the AI's, so it is never mistaken for a rule's.
_Avoid_: Checker, analyzer, linter

**Error cascade**:
A failure flag for one failed step and at least two later failed steps that repeat its error, matched by their key error lines (same error type, same identity, similar text). Successes may come between them.
_Avoid_: Error chain (for the flag), repeated error

**Path not found**:
A failure flag for a path a step's command named (a file it opened or ran, a folder it changed to or searched) that the tool then reported doesn't exist, when the run had no sign of it before: no earlier output or the task named it, no listing of its folder printed its name, and no earlier step made it (create, a `>` redirect, touch, mkdir, cp or mv). One flag per path, with every step that tried it, quoting the tool's error line; paths tried in exactly the same steps share a flag, and a run with more than three such paths gets one flag for all of them. It reports what was recorded: the run had no sign of the path, and the tool couldn't find it.
_Avoid_: Made up, hallucinated, invented, guessed (they claim to know why the agent wrote the path)

**Reverted edit**:
A failure flag on two applied edits to the same file, where the later one put back the lines the earlier one replaced, at the place those lines had moved to, and only when the log shows both edits' old lines. It says what was recorded, not why the agent did it.
_Avoid_: Undo, rollback, the agent changed its mind

**Key error line**:
The line of a failed step's output that names its error: pytest's last FAILED or ERROR line, a traceback's last exception line (also after pytest's E), or a "not found" line. Its identity is what it says failed: quoted names, HTTP status, URL, path, test, and the function that raised it. The error cascade detector compares these.
_Avoid_: Error message (the whole output)

**Verdict**:
A user's judgement on a failure flag: confirmed (a real problem) or rejected (a false alarm). It can be undone, and it stays when the detectors run again.
_Avoid_: Vote, rating, feedback (for the stored value)
