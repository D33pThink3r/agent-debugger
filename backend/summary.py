"""A run's outcome summary (A5): a category and a one-line headline, given only where a rule
is certain, a step to start at, and the evidence that holds for the run.

summarize is a pure function of the outcome (outcome.describe_outcome, without its summary),
the run's steps and its current failure flags: no database, no network. It is computed on
every request, never stored, so its rules can change without importing runs again.

Wording rules (docs/debugger-merged-plan.md, section 1): report what was recorded, never what
the model thought; a matching edit is a lead, not proof; missing data is named, never
guessed. Steps are named as the UI numbers them: Step position + 1.
"""

import re
from typing import Literal

from files import is_applied, is_same_file, shown_files, step_files, step_result
from flags import ERROR_CASCADE, ERROR_STREAK, REJECTED_EDITS
from matching import gap, overlaps

Category = Literal[
    "solved",
    "no_code_change",
    "other_files",
    "other_region",
    "kept_test_broke",
    "target_test_failing",
]

# A path-like token in a step's output: "/repo/lexicon/cli.py" in "/repo/lexicon/cli.py:23:".
# Whether it is a reference file is then files.is_same_file's rule (matched by suffix).
PATH_TOKEN = re.compile(r"[\w./-]+")
EXIT_CONTEXT = "exit_context"
# The detectors whose flag an error streak inside it is folded under, as STREAK_PARENTS in
# frontend/src/flags.ts.
STREAK_PARENTS = (REJECTED_EDITS, ERROR_CASCADE)
CUT_OFF = "The run was cut off because its history got too long."
PATCH_CUT_SHORT = "The final patch was cut short, so it may change more than shown."
FLAGS_UNREADABLE = "The run's failure flags couldn't be read."


def shown_step(position: int) -> str:
    """'Step 13' for position 12: steps as the UI numbers them."""
    return f"Step {position + 1}"


def join(items: list[str]) -> str:
    """'a', 'a and b', 'a, b and c'."""
    if len(items) <= 1:
        return "".join(items)
    return ", ".join(items[:-1]) + " and " + items[-1]


def about(lines: int) -> str:
    """A distance in lines, rounded to two significant digits from 100 on: the distance is
    measured with the hunks' context lines, so only its size matters. 803 -> 'about 800
    lines', 7 -> 'about 7 lines', 1 -> 'about 1 line'."""
    if lines >= 100:
        lines = round(lines, 2 - len(str(lines)))
    return f"about {lines} {'line' if lines == 1 else 'lines'}"


def project_files(outcome: dict) -> list[dict] | None:
    """The final patch's non-scratch files, or None if there is no final patch to read
    (none fetched, missing, or not readable as a diff)."""
    patch = outcome["patch"]
    if patch is None or patch["files"] is None:
        return None
    return [file for file in patch["files"] if not file["scratch"]]


def start_at(places: list[tuple[str, list[dict]]]) -> tuple[int | None, str | None]:
    """start_step and start_reason: the latest exact matching edit of these hunks, each group
    with its file's path, and why it is the place to start, said as a lead. (None, None) if
    no hunk has one."""
    latest = None
    for path, hunks in places:
        for hunk in hunks:
            for edit in hunk.get("matching_edits") or []:
                if edit["match"] == "exact" and (latest is None or edit["position"] > latest[0]):
                    latest = (edit["position"], path, hunk["index"])
    if latest is None:
        return None, None
    position, path, index = latest
    return position, (
        f"Matching edit: {shown_step(position)} wrote the lines that the final patch adds "
        f"in {path} (hunk {index + 1})."
    )


def reference_hunks(outcome: dict, path: str) -> list[dict]:
    """The reference fix's hunks in a file (none if it doesn't change it)."""
    for file in outcome["reference"]["files"]:
        if file["path"] == path:
            return file["hunks"]
    return []


def final_file(files: list[dict], path: str) -> dict:
    return next(file for file in files if file["path"] == path)


def choose_category(outcome: dict) -> dict | None:
    """The first rule of the table in docs/debugger-merged-plan.md (packet A5) that matches,
    as {"category", "headline", "start_step", "start_reason"}, or None if none does or one
    can't be decided from what was recorded."""
    judgement = outcome["judgement"]
    if judgement["basis"] != "hidden_tests":
        # SWE-chat's solved is an AI's score: no rule here is certain about it.
        return None
    if judgement["solved"] is True:
        return category("solved", "Solved: all hidden tests passed.")
    if patch_cut_short(outcome):
        # Only the final patch's start is stored: it may change more files and regions.
        return None

    files = project_files(outcome)
    if files is not None and not files:
        return category("no_code_change", "The final patch changes no project code.")

    comparison = outcome["reference_comparison"]
    reference = outcome["reference"]
    if files is None or comparison is None or reference is None or not reference["found"]:
        return None
    entries = comparison["files"]
    in_final = [e["path"] for e in entries if e["in_final_patch"]]
    in_reference = [e["path"] for e in entries if e["in_reference"]]
    shared = [e for e in entries if e["in_final_patch"] and e["in_reference"]]

    if not shared:
        if not in_final or not in_reference:
            # Every changed file is one the reference ignores, or the reference changes only
            # ignored files: there is nothing to say the files differ.
            return None
        # The first file the headline names that has a hunk to start at.
        first = next(
            (f for f in files if f["path"] in in_final and f["hunks"]), None
        )
        position, reason = (
            start_at([(first["path"], first["hunks"][:1])]) if first else (None, None)
        )
        return category(
            "other_files",
            f"The final patch changes {join(in_final)}; "
            f"the reference fix changes {join(in_reference)}.",
            position,
            reason,
        )

    overlapping = [e for e in shared if e["overlaps"]]
    if not overlapping:
        # A shared file with no hunks on one side (a binary, mode-only or rename-only
        # change) has no distance to measure.
        measured = [e for e in shared if e["distance_lines"] is not None]
        if not measured:
            return None
        closest = min(measured, key=lambda e: e["distance_lines"])
        path, distance = closest["path"], closest["distance_lines"]
        # The hunks the distance was measured from: those closest to a reference hunk.
        theirs = reference_hunks(outcome, path)
        hunks = [
            hunk
            for hunk in final_file(files, path)["hunks"]
            if min((gap(hunk, other) for other in theirs), default=None) == distance
        ]
        position, reason = start_at([(path, hunks)])
        return category(
            "other_region",
            f"{path} was changed {about(distance)} away from where the reference fix "
            "changes it.",
            position,
            reason,
        )

    target_tests = reference["target_tests"]
    results = reference["target_results"]
    if (
        target_tests
        and len(results["passed"]) == len(target_tests)
        and reference["kept_tests_count"] is not None
        and reference["kept_failed"]
    ):
        broke = len(reference["kept_failed"])
        tests = "test that passed before now fails" if broke == 1 else (
            "tests that passed before now fail"
        )
        position, reason = start_at([(file["path"], file["hunks"]) for file in files])
        return category(
            "kept_test_broke",
            f"The target tests pass, but {broke} {tests}.",
            position,
            reason,
        )

    if results["failed"]:
        failed = results["failed"]
        others = len(failed) - 1
        fails = (
            f"{failed[0]} still fails"
            if not others
            else f"{failed[0]} and {others} other target "
            f"{'test' if others == 1 else 'tests'} still fail"
        )
        path = overlapping[0]["path"]
        theirs = reference_hunks(outcome, path)
        hunks = [
            hunk
            for hunk in final_file(files, path)["hunks"]
            if any(overlaps(hunk, other) for other in theirs)
        ]
        position, reason = start_at([(path, hunks)])
        return category(
            "target_test_failing",
            f"The change is where the reference fix is, but {fails}.",
            position,
            reason,
        )
    return None


# The summary's first four fields when no rule is certain: only the evidence is given.
NO_CATEGORY = {"category": None, "headline": None, "start_step": None, "start_reason": None}


def category(
    name: Category,
    headline: str,
    start_step: int | None = None,
    reason: str | None = None,
) -> dict:
    return {
        "category": name,
        "headline": headline,
        "start_step": start_step,
        "start_reason": reason,
    }


def evidence_line(
    text: str,
    steps: list[int] | None = None,
    hunk: dict | None = None,
    test: str | None = None,
) -> dict:
    return {"text": text, "steps": steps or [], "hunk": hunk, "test": test}


def patch_cut_short(outcome: dict) -> bool:
    """Whether Hugging Face cut the final patch short, so only its start is stored."""
    return outcome["artifacts"]["final_patch"]["status"] == "truncated"


def failed_target_tests(outcome: dict) -> list[dict]:
    reference = outcome["reference"]
    if reference is None or not reference["found"]:
        return []
    return [
        evidence_line(f"Target test failed in the hidden tests: {test}", test=test)
        for test in reference["target_results"]["failed"]
    ]


def matched_hunks(outcome: dict) -> list[dict]:
    """Each final-patch hunk with an exact matching edit, with the latest one."""
    lines = []
    for file in project_files(outcome) or []:
        for hunk in file["hunks"]:
            position, _ = start_at([(file["path"], [hunk])])
            if position is None:
                continue
            lines.append(
                evidence_line(
                    f"The final patch's hunk {hunk['index'] + 1} in {file['path']} "
                    f"matches the edit at {shown_step(position)}.",
                    steps=[position],
                    hunk={"path": file["path"], "index": hunk["index"]},
                )
            )
    return lines


def shows_path(output: str | None, path: str) -> bool:
    """Whether a step's output names the file anywhere, matched by suffix."""
    if not output or path.rsplit("/", 1)[-1] not in output:
        return False
    return any(
        is_same_file(token.rstrip("."), path) for token in PATH_TOKEN.findall(output)
    )


def unchanged_reference_files(outcome: dict, steps: list[dict]) -> list[dict]:
    """For each reference file (not ignored) that the final patch doesn't change, what the
    run's steps did with it: where its output first showed the path, and first opened it
    (a file view header named it), or where a step changed it anyway.

    Only edits and creates are seen as changes, not a command that writes the file (sed,
    a script), so an unchanged file is "never edited with the editor"; a create counts only
    when its result isn't an error. When the final patch was cut short, the file may be in
    its missing part, so no line says the final patch doesn't change it."""
    comparison = outcome["reference_comparison"]
    if comparison is None:
        return []
    cut_short = patch_cut_short(outcome)
    files = step_files(steps)
    lines = []
    for entry in comparison["files"]:
        if not entry["in_reference"] or entry["in_final_patch"]:
            continue
        path = entry["path"]
        changes = [
            step
            for step, file in zip(steps, files, strict=True)
            if file is not None
            and file.access == "change"
            and is_same_file(file.path, path)
            and (step["kind"] == "edit" or step_result(step) != "error")
        ]
        if changes:
            if cut_short:
                continue
            applied = [s for s in changes if s["kind"] != "edit" or is_applied(s)]
            if applied:
                last = applied[-1]["position"]
                text = (
                    f"{path} was changed at {shown_step(last)}, "
                    "but the final patch doesn't change it."
                )
            else:
                # Edits whose result is unknown: no output, or one without "File updated".
                step = changes[-1]
                last = step["position"]
                how = (
                    "with no recorded output"
                    if step.get("output") is None
                    else "but its result isn't known"
                )
                text = (
                    f"{path} was edited at {shown_step(last)} {how}; "
                    "the final patch doesn't change it."
                )
            lines.append(evidence_line(text, steps=[last]))
            continue
        shown = next(
            (s["position"] for s in steps if shows_path(s.get("output"), path)), None
        )
        opened = next(
            (
                s["position"]
                for s in steps
                if any(is_same_file(p, path) for p in shown_files(s.get("output")))
            ),
            None,
        )
        if shown is None:
            text, cited = f"{path} doesn't appear in any recorded output of the run.", []
        elif opened is None:
            text, cited = f"{path} was shown at {shown_step(shown)} and never opened.", [shown]
        elif opened == shown:
            text = f"{path} was opened at {shown_step(opened)} but never edited with the editor."
            cited = [opened]
        else:
            text = (
                f"{path} was shown at {shown_step(shown)} and opened at {shown_step(opened)} "
                "but never edited with the editor."
            )
            cited = [shown, opened]
        lines.append(evidence_line(text, steps=cited))
    return lines


def flag_lines(flags: list[dict]) -> list[dict]:
    """The run's current failure flags, except those a person rejected as false alarms, and
    an error streak whose steps all lie inside a listed rejected-edits or error-cascade
    flag: the Flags panel folds that streak under it ("Also found by: error streak",
    groupFlags in frontend/src/RunFlags.tsx), so it isn't a second line. Unlike the panel,
    which also folds a streak under a rejected flag, the summary leaves rejected flags out,
    so a streak under a rejected parent is listed on its own."""
    listed = [flag for flag in flags if flag.get("verdict") != "rejected"]
    covering = [
        set(flag["step_positions"]) for flag in listed if flag["detector"] in STREAK_PARENTS
    ]
    return [
        evidence_line(f"Failure flag: {flag['summary']}", steps=list(flag["step_positions"]))
        for flag in listed
        if not (
            flag["detector"] == ERROR_STREAK
            and any(set(flag["step_positions"]) <= steps for steps in covering)
        )
    ]


def scratch_files(outcome: dict) -> list[dict]:
    patch = outcome["patch"]
    if patch is None or not patch["files"]:
        return []
    scratch = [file["path"] for file in patch["files"] if file["scratch"]]
    if not scratch:
        return []
    return [evidence_line(f"The final patch also adds {join(scratch)}.")]


def summarize(outcome: dict, steps: list[dict], flags: list[dict] | None) -> dict:
    """The outcome's summary: {"category", "headline", "start_step", "start_reason",
    "evidence": [{"text", "steps", "hunk", "test"}]}.

    category is the first rule that matches (choose_category), with its headline and the
    step to start at (a position, or null); all four are null when no rule is certain.
    evidence lists what holds for the run, each line only when true, in this order: each
    failed target test (test), each final-patch hunk with its latest exact matching edit
    (hunk {"path", "index"} and steps), a line saying the final patch was cut short when
    it was (then no rule after the first is certain), what the steps did with each
    reference file the final patch doesn't change, the failure flags not rejected (flags as GET
    /api/runs/{id}/flags lists them, or None if they couldn't be read, which a line says),
    the cut-off line for an exit_context exit status, and
    the scratch files the final patch adds. steps are positions, from 0.

    steps are the run's steps in order (db.get_steps).
    """
    chosen = choose_category(outcome) or NO_CATEGORY
    evidence = [
        *failed_target_tests(outcome),
        *matched_hunks(outcome),
        *([evidence_line(PATCH_CUT_SHORT)] if patch_cut_short(outcome) else []),
        *unchanged_reference_files(outcome, steps),
        *(flag_lines(flags) if flags is not None else [evidence_line(FLAGS_UNREADABLE)]),
        *([evidence_line(CUT_OFF)] if EXIT_CONTEXT in (outcome["exit_status"] or "") else []),
        *scratch_files(outcome),
    ]
    return {**chosen, "evidence": evidence}
