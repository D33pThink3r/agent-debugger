# Mosaic debugger: merged implementation plan

Written 6 Dec 2026 for the Mosaic repository (local `main` at `630a397`). It merges two earlier plans and supersedes both. All data facts below were checked against the real Hugging Face rows on 6 Dec 2026.

---

## 0 · Instructions for the Claude session that reads this file

**Who you are working for.** Yiğit, a backend student on a three-person team (Yiğit backend, Demir frontend and deployment, Can frontend and flags). He has no time to read this plan. He will ask you for Claude Code prompts, one packet at a time, and paste them into Claude Code sessions. He can run **two Claude Code sessions at once**, so tell him which packets can run in parallel.

**Deadline.** Code, deployed app, 4-page report and A0 poster are due **Wed 9 Dec 2026, 23:59 Zurich**. Feature merges stop **Wed 12:00**. Code freezes **Wed 18:00**. The poster session is 17 Dec.

**What to produce each time he asks for the next packet:**

1. **Which packet, and why now**, in at most two sentences. Say if another packet can run in parallel in a second session right now, and which.
2. **Terminal commands** to make the branch, filled in (see "Branch and worktree commands" below). Use a separate worktree folder for a second parallel session.
3. **The Claude Code prompt**, in one code block, made of:
   - the line `/clear` on its own (tell him to send it first, as its own message);
   - the **Shared instruction** (section 4) word for word;
   - the packet's text from section 5, word for word, including its acceptance checks;
   - the line `Packets already merged into main: <list>`.
4. **How to check it worked**, in at most three plain sentences he can follow without understanding the code (for example: "open run X, the Evaluation section should say 1 failed, 7 passed").
5. **How to finish**: commit, push, open the merge request on GitLab, merge it, and the `Closes #N` line if the packet maps to an issue. Remind him that merging to `main` deploys.

**Rules for you:**

- Keep everything he reads short and plain. Put detail inside the prompt, not in your message to him.
- Don't change the packets' decisions. They were made on purpose; section 3 explains them. If a packet can't work as written, say so and propose the smallest change.
- Before giving a packet, check its **Needs** line against the packets he has said are merged. If something is missing, say what and offer the next packet that is ready.
- If he reports a merge conflict, give him a Claude Code prompt: "Rebase this branch on the latest main and resolve the conflicts, keeping both sides' changes. Run the tests again."
- If he reports that a packet failed its acceptance checks, give him a short follow-up prompt for the same Claude Code session that names the failing check.
- Teammates may take whole lanes. Ask him once at the start: "Who runs lane C (comparison and run-page UI): you, Demir or Can?" Then plan around the answer.

### Branch and worktree commands

The repo's `CLAUDE.md` requires one branch per piece of work, never `main`. For the **first** session, in a terminal at the repo root:

```
git switch main
git pull --ff-only
git switch -c feature/<packet-id>-<short-name>
```

For a **second, parallel** session, use a second folder (a git worktree), so the two sessions don't edit the same files on disk:

```
git switch main
git pull --ff-only
git worktree add ../Mosaic-<packet-id> -b feature/<packet-id>-<short-name>
```

Then open Claude Code in `../Mosaic-<packet-id>`. Only **one** folder at a time may run `docker compose up` and `npm run dev`, because both use ports 8000 and 3000. Backend tests (`docker compose run --rm --no-deps …`) can run in both. When a worktree's branch is merged, it is removed with `git worktree remove ../Mosaic-<packet-id>`.

Where a packet closes an existing GitLab issue, also run `glab issue update <number> --assignee @me` first, and name the branch `feature/<number>-<short-name>`.

---

## 1 · Goal

Build **one investigation a reviewer can finish in about two minutes**: open a failed nebius run and answer four questions, each with a citation they can click.

1. **Which hidden test failed?** (an evaluator log line)
2. **What reached the final patch, and which step wrote it?** (a patch hunk and a step)
3. **Is that change where the correct fix belongs?** (the reference fix's hunk, and the distance between the two)
4. **What did a solved run of the same task do differently?** (the comparison)

Plus: jump between the run's failure flags on the timeline and the graph.

**Wording rules for every screen and every API text** (they keep the tool honest):

- Report what was recorded, never what the model "thought" or "believed".
- A step found by matching text is a **lead**, not proof: "Matching edit", never "the step that caused the failure".
- Missing data is named, not guessed: "Not reported", "No later check recorded", "Evaluation log unavailable".
- A one-line **outcome summary** with a category is shown only where its rule is certain (section 5, packet A5). Otherwise the evidence is shown without a category.

**Positioning sentence for the report and poster:** Existing viewers show what an agent did. Mosaic follows a failed benchmark test to the submitted code and to the step that wrote it, checks that code against the task's correct fix, and compares the run with a solved attempt at the same task, in one web interface.

---

## 2 · Verified facts (the data contract)

Every packet's acceptance checks use these rows. "Row" means the nebius dataset row number; the database gives imported runs their own ids. **Step N** is the step as the UI numbers it: the API's step `position` is N − 1, and the address `?step=N` selects Step N (`?step=0` is the task).

### Main demo pair: `ppizarror__pygame-menu-357`

| | Row 1000 · solved | Row 1001 · failed |
| --- | --- | --- |
| `target` / `exit_status` | `true` / `submitted` | `false` / `submitted (exit_context)` |
| Steps | 12 | 36 |
| Hidden tests (pytest summary) | `8 passed, 7 warnings` | `1 failed, 7 passed, 7 warnings`; the failed one is `test/test_widget_rangeslider.py::RangeSliderWidgetTest::test_invalid_range` |
| Final patch files | `pygame_menu/widgets/widget/rangeslider.py` | `pygame_menu/widgets/widget/rangeslider.py`, `reproduce.py` |
| Final patch hunk headers | `@@ -816,7 +816,7 @@ class RangeSlider(Widget):` | `@@ -7,7 +7,7 @@ Slider bar between one/two numeric ranges.` (module docstring) and `@@ -0,0 +1,12 @@` (new `reproduce.py`) |
| Edit that wrote the product hunk | Step 9, `edit 819:820`, output "File updated" | Step 13, `edit 10:10`, output "File updated" |
| Other notable steps | Step 4: an edit the editor rejected. Step 10: `python reproduce.py`, which timed out. Step 11: `rm reproduce.py`. Step 12: `submit`. | Steps 16–35: 20 edits (`edit 68:69` or `edit 68:71`) all rejected with "Your proposed edit has introduced new syntax error(s)". Step 36: `edit 68:69` with no recorded output. |
| Step-label alignment | The existing fixture test (`backend/tests/test_align.py`, fixture `pygame-menu-357-commands.json`) asserts `first_divergence == 6`, i.e. displayed alignment row 7. | |

**Reference fix for this task** (nebius/SWE-bench-extra): it changes `pygame_menu/version.py` (version bump `4.1.0` → `4.1.1`) and `pygame_menu/widgets/widget/rangeslider.py` with one hunk `@@ -816,7 +816,6 @@ class RangeSlider(Widget):` that removes `assert 0 <= d <= 1`. `FAIL_TO_PASS` is exactly `test_invalid_range` above.

So: the solved run's hunk (old lines 816–822) overlaps the reference hunk (816–822). The failed run's product hunk (old lines 7–13) is in the same file but about 800 lines away. The version bump is noise and must be ignored when comparing (packet A4).

### Second example: `AnalogJ__lexicon-336`, rows 0 to 3

All four runs failed. Rows 0, 1 and 2 changed only `lexicon/providers/memset.py` (plus `reproduce.py` in some). Row 3 changed `lexicon/cli.py`. The reference fix changes `lexicon/cli.py`. `FAIL_TO_PASS` has 5 tests, all in `tests/test_output.py`; all 5 fail in every one of these rows (pytest summary `5 failed`). No solved run of this task was found in rows 0–3.

### Data sources and formats

- **nebius/SWE-agent-trajectories** columns: `instance_id`, `model_name`, `target` (solved), `trajectory`, `exit_status`, `generated_patch` (unified diff), `eval_logs` (evaluator log). The database stores neither `generated_patch` nor `eval_logs` today.
- **`eval_logs` format:** setup lines (including `Checking patch <test file path>...` for the test files the evaluator adds), then a block between the lines `___TESTS_SECTION___` and `___TESTS_SECTION_END___` holding pytest output with `-rA`: one line per test, `PASSED <id>` or `FAILED <id>` (a failed line may end in ` - <reason>`), and a final summary line such as `=== 1 failed, 7 passed, 7 warnings in 1.74s ===`. Some tasks may use other runners (unittest prints `Ran N tests` then `OK` or `FAILED (failures=1)`).
- **`exit_status` values seen:** `submitted`, `submitted (exit_context)`, `exit_context`, `early_exit`. `exit_context` means the run's history got too long and it was cut off; with `submitted (…)`, SWE-agent submitted the current diff automatically.
- **Reference fixes:** dataset **nebius/SWE-bench-extra**, one row per task with columns `instance_id`, `patch` (the correct fix), `test_patch`, `FAIL_TO_PASS`, `PASS_TO_PASS` (lists of test ids; may arrive as a JSON list or as a JSON string), and others. Found for 7 of 8 tasks checked; `pvlib__pvlib-python-1157` was missing. Lookup that works: `https://datasets-server.huggingface.co/filter?dataset=nebius/SWE-bench-extra&config=default&split=train&where="instance_id"='ppizarror__pygame-menu-357'&offset=0&length=1`. The same `/filter` on the nebius dataset with `"instance_id"='…' AND "target"=true` finds solved runs of a task.
- **Path forms differ:** patches say `pygame_menu/widgets/widget/rangeslider.py`; SWE-agent's outputs show absolute paths such as `/pygame-menu/pygame_menu/widgets/widget/rangeslider.py` in headers like `[File: … (N lines total)]`. Match a patch path to an output path by suffix: `output_path.endswith("/" + patch_path)`.
- **Truncation trap:** `nebius.fetch_rows` calls `hugging_face.fetch_rows(…, whole_columns={"trajectory"})`, which raises only when the trajectory cell was cut short and ignores other cut cells. The datasets server can cut long cells to a prefix; the evaluator's test section is at the end of the log, so a cut log can't be trusted to be complete.
- **SWE-chat runs** (source `swe-chat`) have no hidden tests and no reference. Their `solved` is `score >= 70`, from an AI's score.

---

## 3 · Decisions already made (don't reopen them)

| Decision | Why |
| --- | --- |
| Use the **reference fix** from nebius/SWE-bench-extra as evidence | It is the only ground truth for *where* a fix belongs; without it a test result can't be tied to code when the log has no traceback |
| Compare the final patch and the reference **by line region**, not only by file | Row 1001 changed the right file in the wrong place; a file-level check calls it right |
| Ignore version, changelog and docs files in the reference when comparing | The pygame-menu reference includes a version bump no agent is expected to make |
| Link each final-patch hunk to the **applied edit whose text matches** ("Matching edit") | It answers "which step wrote what was submitted" directly; row 1001 → Step 13, row 1000 → Step 9 |
| Show an outcome category only when its rule is certain; otherwise only evidence | A wrong verdict misleads a reviewer more than no verdict |
| Navigation is **Next flag / Previous flag** and **Start here** (the matching edit), not "the failing step" | Resolves #52 without claiming knowledge the data doesn't give |
| New rejected-edit detector (#23) is narrow and verified; the existing `error_streak` stays | 20 rejections on row 1001 are the clearest loop in the data |
| Computed values (evaluation parse, patch analysis, summary, flags) are computed on request, never stored; only fetched data (patch, log, reference) and verdicts are stored | Rules can change without importing runs again, as `flags.py` already does |
| Schema changes are additive only (`ADD COLUMN IF NOT EXISTS`, `CREATE TABLE IF NOT EXISTS`) | The deployed database keeps its data |
| Postponed: step phases, OpenTelemetry export, LLM explanations, file-state panel (#16), live runs (#28–#32), #43, #47, #51 | Not needed for the investigation above; no time before 9 Dec |
| UI vocabulary follows `GLOSSARY.md` ("failure flag", "step", "run", "final patch") | The repo's rule |

---

## 4 · Shared instruction (paste word for word at the top of every Claude Code prompt)

> I am asking for **agent-written development**: implement this packet yourself, not as guided teaching. Work in the Mosaic repository on the branch I am on; never on `main`, and don't push or merge.
>
> Before coding, read `CLAUDE.md`, `GLOSSARY.md`, the code and tests the packet names, and, for any frontend change, `docs/design-principles.md`. I don't have time to read `docs/design-principles.md` myself: apply its rules and name the ones you applied in your final summary. Use the glossary's terms in code, UI text and tests, and add the packet's new terms to `GLOSSARY.md`.
>
> Conventions: reuse the existing FastAPI, PostgreSQL (psycopg), React, Mantine, routing and login patterns. A step's `position` in the API starts at 0; the UI shows it as Step position + 1; `?step=N` in the address selects Step N and `?step=0` is the task. Schema changes are additive only (`ADD COLUMN IF NOT EXISTS`, `CREATE TABLE IF NOT EXISTS`). Treat commands, outputs, patches and logs as plain text, never as HTML. Keep existing runs, flags and verdicts working.
>
> Implement only this packet. If something in it is impossible as written, choose the safer option, and explain it in your summary. Don't ask me design questions: the decisions are in the packet.
>
> Add focused tests for the packet's examples. Run the backend tests with
> `docker compose run --rm --no-deps -e PYTHONDONTWRITEBYTECODE=1 backend sh -c "pip install -q -r requirements-dev.txt && python -m pytest -p no:cacheprovider tests"`
> and, if `frontend/` changed, `npm test`, `npm run check` and `npm run build` in `frontend/`. Fix what fails.
>
> Finish with: the files you changed, the checks you ran and their result, each acceptance check marked done or not done, and any limitation. Then commit with a clear message.

---

## 5 · Packets

### Lanes and order

| Lane | Packets in order | Touches mainly |
| --- | --- | --- |
| **A · Backend evidence** | A1 → A2 → A3 → A4 → A5 | `backend/` (schema, import, new modules, `main.py`) |
| **B · Flags and navigation** | B1 → B2 → B3 | `backend/flags.py`, `RunFlags.tsx`, `Timeline.tsx`, graph page |
| **C · Run-page and comparison UI** | C1 (any time) · C2 (after A2) → C3 (after A5) · C4 (after C1 and A3) | `frontend/` |
| **D · Release** | D1 (after A5 and B1) · D2 (Wed morning) | scripts, report numbers, deploy |

**What can run in parallel right now:** A1, B1 and C1 have no dependencies and touch different files. Run A1 and B1 in Yiğit's two sessions; C1 goes to whoever owns lane C. Inside lane A, run packets one after another: they all touch `main.py` and `schema.sql`.

**Suggested timetable** (Mon 7 to Wed 9 Dec):

| | Session 1 | Session 2 | Lane C owner |
| --- | --- | --- | --- |
| Mon | A1, A2 | B1, then B2 | C1 |
| Tue | A3, A4 | C2 (if lane C is busy with C1) or B3 | C1 finished, C2 |
| Wed until 12:00 | A5 | C3 | C4 |
| Wed 12:00–18:00 | D1 numbers | D2 deploy and rehearsal | D2 |

**If time runs out, cut in this order:** C4, B3, D1's automated numbers (keep the human check), A5's summary line (keep its evidence list), C1's sidebar entry points (keep the shareable address). **Never cut** A1, A2, A3, A4, B1, C1's core view, C2.

---

### A1 · Store the final patch and evaluator log

*Lane A · Needs: nothing · Issue: none*

Store nebius's `generated_patch` and `eval_logs` for every run, report whether each is available, and let older imports get them.

- **Schema** (`backend/schema.sql`, additive): on `runs`, add `generated_patch TEXT`, `eval_logs TEXT`, `generated_patch_truncated BOOLEAN`, `eval_logs_truncated BOOLEAN`, `outcome_fetched_at TIMESTAMPTZ`.
- **Hugging Face** (`backend/hugging_face.py`): make `fetch_rows` able to report which cells of each row were cut short (the datasets server's `truncated_cells`), instead of discarding that. Keep raising `TruncatedCellError` for the trajectory. Keep existing callers working.
- **nebius import** (`backend/nebius.py`, `backend/db.py`, import handlers in `backend/main.py`): store both fields, their truncated flags and `outcome_fetched_at = now()`. In `check_run`, both fields are optional (string or null), so run files without them still import; for a run file, set `outcome_fetched_at` too, since the file is all there is.
- **Availability** of each artifact, derived (not stored): `not_fetched` (nebius run with `outcome_fetched_at` null: imported before this packet), `missing` (fetched, value null), `empty` (fetched, value is an empty or whitespace-only string), `truncated` (fetched, cut short), `present`. For SWE-chat runs both are `missing`.
- **Refresh for older imports:** `POST /api/runs/{id}/refresh-outcome` (login required, like imports). Only for runs with a `nebius_row`. Fetch that one row, check that `instance_id` and `model_name` equal the stored run's (else 409), and update the five columns in one `UPDATE`. Run ids, steps, flags and verdicts stay unchanged. Calling it twice is harmless. If Hugging Face fails, change nothing and answer 502 like the existing import errors. Also: when the existing nebius import route finds the row already stored and its `outcome_fetched_at` is null, do the same refresh before answering with the existing id.
- **Read endpoints** (new; keep `GET /api/runs` and `GET /api/runs/{id}` unchanged so they stay small):
  - `GET /api/runs/{id}/outcome` returns the contract below, with `evaluation`, `patch`, `reference`, `reference_comparison` and `summary` set to `null` for now (later packets fill them).
  - `GET /api/runs/{id}/artifacts/{name}?offset=0&limit=200000` with `name` in `final_patch`, `eval_log` (A3 adds `reference_patch`) returns `{"name", "total_chars", "offset", "text", "partial", "truncated_at_source"}`; `partial` is true when the slice is not the whole text. `limit` at most 200000. 404 if the run doesn't exist or the artifact isn't `present`/`truncated`.

**Outcome contract** (`GET /api/runs/{id}/outcome`; later packets fill the null parts, and must keep these names):

```json
{
  "run_id": 12,
  "source": "nebius",
  "judgement": {"solved": false, "score": null, "basis": "hidden_tests"},
  "exit_status": "submitted (exit_context)",
  "artifacts": {
    "final_patch": {"status": "present", "chars": 1834},
    "eval_log": {"status": "present", "chars": 9120}
  },
  "evaluation": null,
  "patch": null,
  "reference": null,
  "reference_comparison": null,
  "summary": null
}
```

`judgement.basis` is `hidden_tests` for nebius and run files, `ai_score` for SWE-chat (with `score` set, or null and the label "Unscored" in the UI).

**Acceptance:**

- Importing rows 1000 and 1001 through the normal route stores both fields; `GET …/outcome` shows both artifacts `present`.
- A run imported before this packet shows `not_fetched`; `POST …/refresh-outcome` fills it; a second call changes nothing; its run id, step ids and an earlier verdict on one of its flags are unchanged.
- A failed refresh (Hugging Face mocked to fail) keeps whatever was stored.
- `missing`, `empty`, `truncated` and `not_fetched` each have a test.
- A run file without the fields imports and shows `missing`.
- `GET /api/runs` doesn't grow: it doesn't include the patch or log.
- The schema change applies to an existing database (start the stack once on a database created before the change).

---

### A2 · Parse the evaluation and the final patch

*Lane A · Needs: A1 · Issue: none*

Fill `evaluation` and `patch` in `GET /api/runs/{id}/outcome`.

- New `backend/evaluation.py`, `parse_evaluation(eval_log: str | None, truncated: bool) -> dict | None`:
  - Strip ANSI colour codes first.
  - Read the block between `___TESTS_SECTION___` and `___TESTS_SECTION_END___`. If there is no such block, accept a log only if it has a recognisable pytest summary line or a unittest `Ran N tests` report; otherwise return `{"parsed": false, …}`.
  - Each `PASSED|FAILED|ERROR|SKIPPED|XFAIL|XPASS <test id>` line is a test; drop a trailing ` - <reason>`. Keep the line number in the log (`log_line`, counted from 1 in the whole log), so the UI can show the line. A test id seen twice keeps its last status.
  - Counts come from the final summary line (`N failed, M passed, …`; also `error`/`errors`, `skipped`). If there is no summary line, set `counts` from the listed lines and `counts_from_summary: false`.
  - `test_files`: the paths in `Checking patch <path>...` lines.
  - `complete` is false when the log was truncated at the source or the section has no end marker.
  - Shape: `{"parsed", "complete", "counts": {"passed", "failed", "errors", "skipped"} | null, "counts_from_summary", "summary_line", "tests": [{"id", "status", "log_line"}], "test_files": []}`.
- New `backend/patches.py` with the `unidiff` package (add it to `backend/requirements.txt`; the stack must then be started with `docker compose up --build`), `parse_patch(text) -> list of files`. Each file: `{"path", "new_file", "deleted_file", "scratch", "hunks": [{"index", "old_start", "old_lines", "new_start", "new_lines", "context", "added", "removed"}]}`; `context` is the text after the second `@@` (function or class name), or null. If `unidiff` can't parse the patch, return `null` and let the UI show plain text.
- **Scratch files:** a new file in the final patch whose name (without folders) matches `reproduce*`, `repro*`, `debug*`, `scratch*`, `test_repro*` or `issue*`, or a new file at the repository root with a `.py` extension. Mark it `scratch: true`. (A4 refines this with the reference.)
- Fill `outcome.evaluation` (null if the log is not present or truncated-and-empty) and `outcome.patch` (`{"files": […]}`, or `{"files": null, "unparsed": true}`).

**Acceptance:**

- Row 1001: `counts` = 1 failed, 7 passed from the summary line; the failed test `test/test_widget_rangeslider.py::RangeSliderWidgetTest::test_invalid_range` with its `log_line`; `complete: true`. Patch: two files, `reproduce.py` scratch, the product hunk `old_start 7`.
- Row 1000: 8 passed; one file, one hunk `old_start 816`, context `class RangeSlider(Widget):`.
- Tests with trimmed copies of those logs, a log with ANSI codes, a log without a test section, a unittest log, a log cut before `___TESTS_SECTION_END___` (`complete: false`), an empty patch, a patch `unidiff` rejects.

---

### A3 · Fetch the reference fix and match the target tests

*Lane A · Needs: A2 · Issue: none*

Fill `outcome.reference`.

- **Schema:** table `tasks (instance_id TEXT PRIMARY KEY, found BOOLEAN NOT NULL, reference_patch TEXT, test_patch TEXT, fail_to_pass JSONB, pass_to_pass JSONB, fetched_at TIMESTAMPTZ NOT NULL DEFAULT now())`.
- `backend/hugging_face.py`: `filter_rows(dataset, config, where, offset, length, *, send_token)` calling the datasets server's `/filter` endpoint, in the style of `fetch_rows`. Escape a single quote inside a value by doubling it.
- New `backend/reference.py`, `get_reference(instance_id) -> dict | None`: read `tasks`; if there is no row, fetch from `nebius/SWE-bench-extra` with `where="instance_id"='<id>'`, and store the row, or `found = false` if the dataset has none. If Hugging Face fails, return `None` and store nothing, so a later request tries again. Accept `FAIL_TO_PASS` / `PASS_TO_PASS` as a list or a JSON string. Only for runs whose source is `nebius` or `file`; SWE-chat gets none.
- `outcome.reference`:
  `{"found", "files": [parse_patch(reference_patch) files, each with "ignored": bool], "target_tests": [ids], "kept_tests_count", "target_results": {"passed": [ids], "failed": [ids], "not_reported": [ids]}, "kept_failed": [ids]}`. Results come from matching the evaluation's test ids exactly (`target_results` and `kept_failed` are empty lists when the evaluation isn't parsed). `ignored` is true for files that are not code a fix depends on: names `version.py`, `_version.py`, `__version__.py`, `setup.cfg`, `CHANGELOG*`, `HISTORY*`, `NEWS*`, `AUTHORS*`, and any `.md`, `.rst`, `.txt` file or file under `docs/`.
- Artifact endpoint: add `reference_patch` as a `name`.
- Scratch-file refinement: a new file that the reference fix also creates is never a scratch file; update `scratch` in `outcome.patch` accordingly.

**Acceptance:**

- Row 1001: reference found; files `pygame_menu/version.py` (ignored) and `pygame_menu/widgets/widget/rangeslider.py` (one hunk, `old_start 816`); `target_results.failed` = `[test_invalid_range id]`.
- Row 1000: the same target test under `passed`.
- Row 0: reference changes `lexicon/cli.py`; all 5 target tests under `failed`.
- A second request makes no Hugging Face call. `pvlib__pvlib-python-1157` is stored as not found. Hugging Face down: nothing stored, `reference` is null, no error for the whole endpoint.
- Tests mock HTTP like `backend/tests/test_hugging_face.py`.

---

### A4 · Matching edits and distance to the reference

*Lane A · Needs: A3 · Issue: related to #16 (keep #16 open)*

For every hunk of the final patch, list the applied edits whose text matches it, and say how far each changed file is from the reference fix.

- New `backend/files.py`: a backend copy of the rules in `frontend/src/provenance.ts` (Graph decision 3 in `docs/design-principles.md`): the file in a step's output header `[File: … (N lines total)]`, the open file for an edit without a header, a file already seen named in a command, `change` for an applied edit or `create`, `use` otherwise. Add a "keep in sync" comment in both files. Plus `parse_edit(command) -> (start, end, new_lines) | None` for SWE-agent's `edit S:E` … `end_of_edit` command, and `is_applied(step)` (edit output contains "File updated" and not the syntax-error message; reuse `result.py`'s constants).
- **Matching edits** (in `patches.py` or a new `matching.py`): for each hunk of a non-scratch file in the final patch:
  - Candidates are edit steps on that file (path matched by suffix, section 2).
  - Take the hunk's added lines, ignoring blank lines and lines of only brackets or punctuation. An applied edit whose new lines contain all of them, in order, is `"match": "exact"`; one that contains at least half of them is `"partial"`. Other applied edits on the file are `"other_applied"`. Rejected edits on the file go in `rejected_attempts` (positions); an edit with no recorded output is `"outcome_unknown"` there.
  - Sort `exact` before `partial` before `other_applied`, and within a group latest step first. Each candidate: `{"position", "match", "reason"}` with a reason in words ("all 1 added line appears in this edit").
  - A hunk that only deletes lines gets only `other_applied` candidates, with the reason "This hunk only removes lines; matched by file only".
  - Nothing found: an empty list (the UI says "No matching edit recorded").
  - Add `matching_edits` and `rejected_attempts` to each hunk in `outcome.patch`.
- **Distance to the reference:** `outcome.reference_comparison = {"files": [{"path", "in_final_patch", "in_reference", "overlaps": bool, "distance_lines": int | null}]}`, one entry per non-scratch file in either patch, ignored reference files left out. `overlaps`: some final-patch hunk's old-line range intersects a reference hunk's old-line range in that file. `distance_lines`: the smallest gap in lines between any pair of their hunks (0 when they overlap), null when the file is in only one of them.

**Acceptance:**

- Row 1001: the `rangeslider.py` hunk lists Step 13 (position 12) as `exact`; its `rejected_attempts` are Steps 16–35, with Step 36 as `outcome_unknown`. `reference_comparison`: `rangeslider.py` in both, `overlaps: false`, `distance_lines` about 800. `reproduce.py` is not compared.
- Row 1000: Step 9 (position 8) `exact`; `rangeslider.py` `overlaps: true`, `distance_lines: 0`.
- Rows 0–2: `memset.py` only in the final patch, `cli.py` only in the reference.
- Tests: the same snippet written by two edits (both listed, latest first), two files sharing a basename in different folders, a deleted-only hunk, a file changed only by a shell command (no candidates), and the backend file rules against the frontend's cases.

---

### A5 · Outcome summary and "Start here"

*Lane A · Needs: A4, B1 · Issue: provides the data for #52 (closed by B2)*

Fill `outcome.summary`, from a pure function `summarize(outcome, steps, flags)` in a new `backend/summary.py`. Check the rules top to bottom; the first that matches gives the category. If none matches, `category` is null and only the evidence list is returned.

| # | Rule | `category` | Headline (fill in the names) | `start_step` |
| --- | --- | --- | --- | --- |
| 1 | Solved | `solved` | "Solved: all hidden tests passed" | null |
| 2 | Final patch present but has no non-scratch file, or patch empty | `no_code_change` | "The final patch changes no project code" | null |
| 3 | Reference found; no non-scratch final-patch file is a non-ignored reference file | `other_files` | "The final patch changes {files}; the reference fix changes {files}" | latest `exact` matching edit of the first final-patch hunk, else null |
| 4 | Reference found; a shared file, but no shared file has `overlaps` true | `other_region` | "{file} was changed about {distance} lines away from where the reference fix changes it" | latest `exact` matching edit of that file's hunk |
| 5 | Reference found; all target tests passed and some kept test failed | `kept_test_broke` | "The target tests pass, but {n} test(s) that passed before now fail" | latest `exact` matching edit of any hunk |
| 6 | Reference found; overlapping region; a target test failed | `target_test_failing` | "The change is where the reference fix is, but {test} still fails" | latest `exact` matching edit in the overlapping file |

`summary = {"category", "headline", "start_step", "start_reason", "evidence": [{"text", "steps": [positions], "hunk": {"path", "index"} | null, "test": id | null}]}`. `start_reason` says why ("Step 13 wrote the change that reached the final patch").

**Evidence lines**, each only when true, in this order: each failed target test (with `test`); each final-patch hunk with its latest exact matching edit (with `hunk` and `steps`); for each reference file the run never changed, the first step whose output showed that path and the first step that opened it (wording pattern: "`<path>` was shown at Step N and never opened" or "… opened at Step M but never changed"; paths matched by suffix); the run's failure flags that aren't rejected (one line each, with their steps); "The run was cut off because its history got too long" when `exit_status` contains `exit_context`; "The final patch also adds {scratch files}" when it does.

**Acceptance:**

- Row 1001: `other_region`, headline names `rangeslider.py` and about 800 lines; `start_step` = position 12 (Step 13); evidence includes the failed test, the hunk with Step 13, the rejected-edit flag (B1) with Steps 16–35, the `exit_context` line and `reproduce.py`.
- Row 1000: `solved`.
- Rows 0–2: `other_files`. Row 3: `target_test_failing` (its first `cli.py` hunk, old lines 23–34, overlaps the reference's first hunk, old lines 14–25; if the implementation gets `other_region`, check the overlap code before changing this expectation).
- A SWE-chat run and a run without a reference: `category: null`, evidence from flags only, no error.
- Unit tests for each rule with small hand-made inputs.

---

### B1 · Rejected-edit loop detector (#23)

*Lane B · Needs: nothing · Issue: #23 (Closes #23)*

Add a narrow, verified loop detector to `backend/flags.py` and its label to `DETECTOR_LABELS` in `frontend/src/RunFlags.tsx`.

- **Rule (`rejected_edits`):** 3 or more consecutive edit steps whose output contains the editor's syntax-error rejection (the `SYNTAX_ERROR` text in `backend/result.py`), all on the same file. The file is the one shown in the most recent earlier `[File: … (N lines total)]` output header (the "open file"); if it can't be determined, the stretch is still flagged but says "the open file". Line numbers in the edit commands may differ between attempts.
- A stretch **ends** at any non-edit step, an applied edit, an edit with no recorded output, or a change of file. Emit one finding per longest stretch, evidence = its steps' positions.
- **Summary**, from the outputs: "The editor rejected {n} edit attempts in {file name}, Steps {a} to {b}." Append the first error line after `ERRORS:` in the first rejection's output, if there is one, shortened to 100 characters.
- Keep `error_streak` and its verdict identity unchanged. In `RunFlags.tsx`, when an `error_streak` flag's steps are all inside a `rejected_edits` flag's steps, list the `rejected_edits` flag first and show the streak collapsed under it as "Also found by: error streak".

**Acceptance:**

- Row 1001: exactly one `rejected_edits` flag with Steps 16–35 (positions 15–34); Step 36 is not in it.
- Zero `rejected_edits` flags for: three applied edits in a row; repeated scrolling; three unrelated errors; edit → test → edit → test; two rejections then an applied edit.
- Fetching flags twice keeps a verdict given to the new flag.
- Unit tests with tiny hand-made runs for each case.

---

### B2 · Flag markers, Next/Previous flag and Start here (#27, #52)

*Lane B · Needs: B1 (A5 optional: show "Start here" only once `summary` exists) · Issues: #27 (Closes #27), #52 (Closes #52)*

Frontend only. Use the existing flags endpoint (`listFlags` in `frontend/src/api.ts`), evidence positions, and the run/graph `?step=N` helpers in `frontend/src/routes.ts`. Fetch flags once per run and view, so the markers and the Flags panel always agree.

- **Timeline** (`frontend/src/Timeline.tsx`): a small marker above the wave at each flag's first evidence step, and lighter ticks at its other evidence steps, never covering the playhead. A marker is a keyboard-reachable button whose accessible name says the flag ("Failure flag: rejected edits, Steps 16 to 35"); activating it selects that step.
- **Centre step card:** if the step is evidence of a flag, say so with the flag's summary and a link to the flag in the Flags panel (verdict buttons stay there). Several flags on one step: list each.
- **#52 on the run page and the graph page:** "Previous flag" and "Next flag" buttons, ordered by first evidence step; with ties, `rejected_edits` first; flags with a `rejected` verdict skipped. With no flags: the buttons are disabled with the text "No failure flags for this run".
- **Start here:** if `GET /api/runs/{id}/outcome` returns a `summary` with `start_step`, show a "Start here: Step N" button with the `start_reason` as its description. If the endpoint or field doesn't exist yet, show nothing (no error).
- Reading works logged out; verdicts keep using the existing login flow.

**Acceptance:**

- On row 1001, choosing the rejected-edits flag's marker or "Next flag" selects `?step=16`; switching between run and graph page keeps `?step=16`; reload keeps it.
- Several flags on one step, a run without flags, keyboard-only use, and a phone-width screen (where the timeline may be hidden, the buttons still work).
- Add the new decisions as a "Flag navigation decisions" table in `docs/design-principles.md`.

---

### B3 · Checks after the last change

*Lane B · Needs: A4 (uses `files.py`) · Issue: none · Optional if time is short*

Add one detector `no_later_check` to `backend/flags.py`, and the step metadata it uses.

- **Check steps:** a command step any of whose parts (split at `&&`, `;`, `|`, with quotes respected via `shlex`) is a test run (`pytest`, `python -m pytest`, `python -m unittest`, `tox`, a path containing `runtests`) or runs a script the run created before (for example `python reproduce.py`). Its observed outcome: `passed` (pytest/unittest summary with no failures or errors), `failed`, `error` (collection error, import error, traceback), `timeout` (output mentions a time-out), or `unknown`. `grep` printing "1 failed" is not a check.
- **Rule:** find the last applied edit to a non-scratch file (`files.py`). If no check step follows it, raise `no_later_check` with that edit as evidence: "No check was run after the last change, at Step N." If checks follow but none `passed`, raise it with the edit and the checks: "Checks after the last change (Step N): Step M timed out."
- Label in `DETECTOR_LABELS`: "No later check".

**Acceptance:** Row 1000: a flag naming Step 9 and Step 10 timing out. A run whose last edit is followed by a passing pytest: no flag. Unit tests for the command splitting (`cd /repo && python -m pytest tests/` is a check; `grep "failed" log.txt` is not).

---

### C1 · Comparison view (#20, #21)

*Lane C · Needs: nothing · Issues: #20 (Closes #20), #21 (Closes #21) · Coordinate with Demir, who is assigned #20*

Build the comparison on the existing `GET /api/runs/compare?a=…&b=…` (`backend/align.py`, `backend/main.py`) and `GET /api/runs/{id}`. Follow everything in issue #20's acceptance criteria (library selection, sidebar "Compare runs", navbar link with Run A / Run B dropdowns, same-task gating, controls that don't move, both compared runs marked in the sidebar not by colour alone, keyboard and screen-reader support). Read #20 and #21 with `glab issue view 20` and `glab issue view 21`.

- Address with both run ids, reloadable and shareable; a missing id shows a clear message and a way back to the library.
- Both runs' outcomes at the top as words ("Solved", "Failed"), with source and model.
- Aligned rows; a one-sided row leaves the other side visibly empty; the first divergence marked in words ("First different action") with a button that scrolls to it.
- **#21:** selecting a row shows, for each side, the command or arguments and the output or edit diff, reusing the run page's full-content components, plus a link to that step on its own run page (`?step=N`).
- Equal step labels with different results show both results on the same row.
- From a run page: "Compare with another run of this task" lists imported runs with the same `instance_id`, opposite outcome first. If none is imported, say "No other imported run of this task" and point to the import popup.
- Phone width: the two sides stack.

**Acceptance:** importing rows 1000 and 1001 and opening their comparison shows six "same" rows, then the first different action at displayed row 7, then four rows only the failed run has; the two `open … rangeslider.py` steps share a row although their line arguments differ; every step of both runs appears exactly once. Also check: a missing id, runs of different tasks, two identical runs (no divergence), reload, keyboard selection, narrow screen. Add a "Comparison decisions" table to `docs/design-principles.md`.

---

### C2 · Evaluation and Final patch sections on the run page

*Lane C · Needs: A2 (A3–A5 fields appear as they land) · Issue: none*

Frontend. A section at the top of the run page, above the AENs, read from `GET /api/runs/{id}/outcome` (add a typed client in `frontend/src/api.ts`). It answers "how did this run end?" before the step-by-step view (overview first). Keep step output in the step views; this section is only about the evaluation after the run.

- **Judgement line:** "Solved" or "Failed" in words with an icon, the basis ("Hidden tests" or "AI score: 64", "Unscored" for SWE-chat without a score), and the exit status in plain words (`submitted (exit_context)` → "Submitted automatically after the run got too long").
- **Evaluation:** counts ("1 failed, 7 passed"); the failing tests by id in monospace; each test opens its log line with a few lines around it, fetched from `GET /api/runs/{id}/artifacts/eval_log` with `offset`/`limit`. If `counts_from_summary` is false: "Counts from listed tests only". `complete: false`: "The log is incomplete; results may be missing". Unparsed log: "Couldn't read the test results" and a button to open the raw log as text.
- **Final patch:** grouped by file; scratch files under "Also added (scratch files)"; each hunk expandable with the keyboard; plain-text fallback when `patch.unparsed`.
- **States:** loading, error with Try again, `not_fetched` with a "Load evaluation" button calling `POST /api/runs/{id}/refresh-outcome` (logged out: "Log in to load the evaluation"), `missing` ("Evaluation log unavailable"), `empty` patch ("The final patch is empty").

**Acceptance:** row 1001 shows Failed, "1 failed, 7 passed", `test_invalid_range` with its log line; the final patch shows `rangeslider.py` with one hunk and `reproduce.py` under scratch files. Row 1000 shows "8 passed" and a one-file patch. A SWE-chat run shows its score or "Unscored" and no hidden tests. Add an "Evaluation section decisions" table to `docs/design-principles.md`.

---

### C3 · Reference fix, matching edits and the summary in the UI

*Lane C · Needs: C2, A5 · Issue: none*

Extend the C2 section.

- **Summary line** at the top when `summary.category` is set: the headline in words with an icon, and "Start here: Step N" (same behaviour as B2's button; reuse its component if B2 is merged). With `category` null, show the evidence list only.
- **Evidence list:** each line with buttons for its steps (select the step), its hunk (scroll to it) or its test (open its log line).
- **Per hunk:** "Matching edit: Step 13" (and further candidates under "Other edits to this file", each with its `reason`); "Rejected attempts: Steps 16–35"; "No matching edit recorded" when empty. Selecting a step selects it on the run page.
- **Reference tab:** beside "Final patch", a "Reference fix" tab showing the reference's hunks, ignored files under "Also changed by the reference (not compared)", and per file the comparison in words: "Same region", "About 800 lines apart", "Only in the final patch", "Only in the reference fix". `reference.found` false: "No reference fix for this task".
- Target tests: passed, failed, "Not reported or skipped" for ids missing from the log or reported as SKIPPED or XPASS; "Tests that broke" for `kept_failed`.

**Acceptance:** row 1001 shows the `other_region` headline, "Start here: Step 13", the hunk's matching edit Step 13 and rejected attempts 16–35, and "About 800 lines apart" on the reference tab. Row 0 shows `memset.py` "Only in the final patch" and `cli.py` "Only in the reference fix". A teammate can answer the four questions in section 1 for row 1001 from this page.

---

### C4 · Evaluation and patches in the comparison

*Lane C · Needs: C1, A3 (A4 optional) · Issue: none*

In the comparison view (C1), add an "Outcome" strip above the aligned rows, read from both runs' `GET …/outcome`.

- Per side: judgement, counts, and the final patch's files with, if A4 is merged, each file's comparison with the reference ("Same region" / "About 800 lines apart").
- **Same test, both sides:** a list of test ids that appear in either evaluation; selecting one shows its status on each side ("Failed" / "Passed" / "Not reported or skipped", the last for ids missing from that side's log or reported as SKIPPED or XPASS).
- **Shared file:** for a file both final patches change, a button that shows both hunks one above the other.
- Each hunk's matching edit is a link that selects that step in its column.

**Acceptance:** for rows 1000/1001, selecting `test_invalid_range` shows Passed on the solved side and Failed on the failed side; `rangeslider.py` shows both hunks; the failed side's hunk links to Step 13 and the solved side's to Step 9.

---

### D1 · Check that the debugger helps (numbers for the report)

*Lane D · Needs: A5, B1 · Issue: none*

Two parts. The first is code; the second is a short protocol to give the team.

1. **Script** `backend/evaluate.py`, run in the backend container, no database: fetch a sample of nebius rows from Hugging Face (20 pages of 25 rows at evenly spread offsets over the dataset's 80,036 rows), run import parsing, results, flags, evaluation, reference (with the cache bypassed but a pause between requests), matching and summary on each, and print a Markdown table plus write `evaluate.csv`:
   - share of each summary category among failed runs, and among solved runs;
   - **false-alarm check:** solved runs that get `other_files` or `other_region` (the reference comparison says "wrong place" though the hidden tests passed): count and examples;
   - each detector's firing rate in solved vs failed runs;
   - share of runs whose final-patch hunks have an `exact` matching edit;
   - all `exit_status` values seen; how often a reference was found.
2. **Human check** (write it as `docs/evaluation-protocol.md`, and keep the results there):
   - Two teammates each judge the same 15 flags (from runs not used in any packet's tests) as "useful", "false alarm" or "unclear", independently, outside the app's single verdict field. Report per detector: useful ÷ (useful + false alarm), plus unclear counts.
   - Task test: give a teammate who hasn't seen it a failed run and ask the four questions in section 1. Record correct answers, time, and where they got stuck. Target: all four within two minutes on row 1001's run from the deployed library.
   - In the report: the numbers with sample sizes, and one false positive or unexplained case described honestly.

---

### D2 · Release and demo

*Lane D · Needs: everything merged that will ship · Wed 12:00–18:00*

Give Yiğit this checklist (not a Claude Code prompt):

- Merge order already done; `main` deployed by CI; open the deployed frontend.
- Logged in: import nebius rows 1000, 1001, 0, 1, 2, 3; for any run imported earlier, use "Load evaluation". Note the run ids in `docs/demo-notes.md`, with the commit hash.
- From a separate **logged-out** browser window, walk the demo: library → row 1001's run → Evaluation shows the failed test → summary "Start here: Step 13" → Next flag to Steps 16–35 → Compare with row 1000 → `test_invalid_range` passed there → Reference fix tab shows "About 800 lines apart".
- If Hugging Face is down during the demo, the runs and their outcome are already stored; only the reference may be missing for a task never opened before, so open all demo runs once beforehand.
- Screenshot each step for the poster.

---

## 6 · Glossary additions (each packet adds its own)

| Term | Meaning | Added by |
| --- | --- | --- |
| Final patch | The code change a run submitted (`generated_patch`) | A1 |
| Evaluation log | The log of the hidden tests run after the run ended (`eval_logs`) | A1 |
| Hidden tests | The tests the benchmark runs on the final patch; the agent never saw them | A2 |
| Hunk | One changed region of a file in a patch | A2 |
| Scratch file | A file the run added only for itself, such as `reproduce.py` | A2 |
| Reference fix | The task's correct patch, from nebius/SWE-bench-extra | A3 |
| Target test | A test the reference fix makes pass (`FAIL_TO_PASS`) | A3 |
| Kept test | A test that must keep passing (`PASS_TO_PASS`) | A3 |
| Matching edit | An applied edit whose new lines match a hunk of the final patch; a lead, not proof | A4 |
| Outcome summary | The one-line category and headline shown only when a rule is certain | A5 |
| Rejected edit | An edit the editor refused because it would introduce a syntax error | B1 |
| Check | A step that runs tests or a reproduction script | B3 |

## 7 · Things not to build before 9 Dec

Step phases; OpenTelemetry export; LLM explanations; file-state panel (#16); live runs (#28–#32); #43; graph tools (#51); graph phone layout (#47); the related-errors detector (#26, assigned to Can) unless lane B is finished; made-up path (#24) and A→B→A reverted edits (#25) as below, only if a session is idle:

- **#24 "Path could not be found":** a step with an explicit path argument, a tool-reported missing-path error naming it, and no earlier output containing that path. Show the call and the error. Never call it "made up".
- **#25 reverted edit:** two applied edits to the same file and region where the text goes A → B → A, verified from the outputs. Show both steps and texts. A `git checkout`/`git restore` command is a separate, weaker clue.
