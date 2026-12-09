"""Analysis (#61): the AI model reads a run with a reference fix, its phases (phases.py) and its
outcome, and says where the run went off track and why, each claim citing steps. Pure logic
like phases.py: it builds the prompt, reads and checks the model's answer. Steps are numbered
from 1 in the prompt and in the claims, and so are phases; the stored indexes start from 0
(step number = position + 1, phase number = index + 1)."""

import os
import re
import time
from collections.abc import Callable, Iterator

import swiss_ai
from phases import (
    BadAnswerError,
    MAX_TASK_CHARS,
    extract_json,
    format_step,
    is_int,
    shorten,
    stream_answer,
)

# The model when SWISSAI_ANALYSIS_MODEL isn't set. On three nebius runs (13 to 36 steps) it
# was the fastest of Qwen3.8 Flash, Kimi K3.1 Pro and DeepSeek V4.1 Flash (52s in all against
# 73s and 66s), with claims of similar quality, and it is the phases' model too. Ids are as
# GET /v1/models lists them.
DEFAULT_MODEL = "CSCS-Inference/Qwen/Qwen3.8-Flash-Next-FP8"
# The fewest and the most claims an analysis may have. Claims past the most are cut.
MIN_CLAIMS = 2
MAX_CLAIMS = 4
# The longest text of one hunk of the final patch or the reference fix that goes into the
# prompt, in characters. Longer text is cut with a mark, so a huge hunk still fits in the
# model's context.
MAX_HUNK_CHARS = 800
# The most hunks shown of the final patch, and of the reference fix, over all their files.
# The rest are counted in one line.
MAX_HUNKS = 12
# The message of a run with no reference fix: there is nothing to compare the run with.
NO_REFERENCE_MESSAGE = "No reference fix, so no analysis"
# The message of a run with no phases yet: the analysis reads the phases.
NO_PHASES_MESSAGE = "The run has no phases yet. Find its phases first"
# The start of the list of steps a claim rests on, in the model's answer. It counts the claims
# written so far, which is the progress measure.
CLAIM_STEPS_KEY = re.compile(r'"steps"\s*:\s*\[')
SYSTEM_PROMPT = "\n".join(
    [
        "You read an AI coding agent's run and say why it ended as it did. You get the task, "
        "the run's outcome (how the hidden tests judged it, the final patch it submitted, and the "
        "task's reference fix, the correct patch), the run's phases (stretches of consecutive "
        "steps that each do one kind of work, numbered from 1) and its steps (numbered from 1).",
        "",
        "Answer with:",
        "- off_track_phase: the number of the phase where the run went off track: where it first "
        "took the path that led to its outcome. For a failed run always a phase number. For a "
        "solved run null.",
        "- conclusion: one paragraph of 2 to 4 sentences on where and why the run went off track, "
        "compared with the reference fix. For a solved run, why it succeeded.",
        '- claims: 2 to 4 claims. Each is {"text": one sentence stating what the steps show, '
        '"steps": the numbers of the steps it rests on}. Cite the steps where it happened, at '
        "least one per claim, only numbers from the run. A claim without steps is dropped.",
        "- differently: one or two sentences on what the reference fix does that the run didn't: "
        "which file, which code, what change.",
        "",
        'In the text, call a phase by its number, as "phase 3".',
        "",
        "Evidence: the hidden tests and the reference fix are facts. A matching edit is a lead to "
        "the step that wrote a hunk, not proof. Use only steps, files and tests in the input. This "
        'is a reading, not a verdict: say "likely" where the steps don\'t show it.',
        "",
        'Answer with ONLY a JSON object {"off_track_phase": ..., "conclusion": ..., "claims": '
        '[...], "differently": ...}, with no other text.',
    ]
)


def configured_model() -> str:
    """The model in SWISSAI_ANALYSIS_MODEL, else DEFAULT_MODEL."""
    return os.getenv("SWISSAI_ANALYSIS_MODEL", "").strip() or DEFAULT_MODEL


def step_ranges(numbers: list[int]) -> str:
    """The step numbers as ranges, sorted and without repeats: [16, 17, 18, 20] gives
    "16-18, 20", and [5] gives "5"."""
    runs: list[tuple[int, int]] = []
    for number in sorted(set(numbers)):
        if runs and number == runs[-1][1] + 1:
            runs[-1] = (runs[-1][0], number)
        else:
            runs.append((number, number))
    return ", ".join(str(first) if first == last else f"{first}-{last}" for first, last in runs)


def claims_written(partial_answer: str) -> int:
    """How many claims have their steps list started in a partly streamed answer. It is the
    progress of the analysis while the model writes."""
    return len(CLAIM_STEPS_KEY.findall(partial_answer))


def hunk_lines(path: str, hunk: dict, with_edits: bool) -> list[str]:
    """One hunk as the prompt shows it: its file, its number, the old lines it changes and
    its text, cut to MAX_HUNK_CHARS. With with_edits, the matching edits and the rejected
    attempts that touched it come after, as the steps they were made in (number = position + 1)."""
    first = hunk["old_start"]
    last = first + hunk["old_lines"] - 1
    lines = [
        f"- {path} hunk {hunk['index'] + 1} (old lines {first}-{last}):",
        shorten(hunk["text"], MAX_HUNK_CHARS).rstrip("\n"),
    ]
    if with_edits:
        edits = hunk.get("matching_edits") or []
        if edits:
            joined = ", ".join(f"step {edit['position'] + 1} ({edit['match']})" for edit in edits)
            lines.append(f"  Matching edits: {joined}")
        attempts = hunk.get("rejected_attempts") or []
        rejected = [a["position"] + 1 for a in attempts if a["result"] == "rejected"]
        if rejected:
            lines.append(f"  Rejected attempts: steps {step_ranges(rejected)}")
        unknown = [a["position"] + 1 for a in attempts if a["result"] == "outcome_unknown"]
        if unknown:
            lines.append(f"  No output recorded: steps {step_ranges(unknown)}")
    return lines


def hunk_section(files: list[dict], with_edits: bool) -> list[str]:
    """The lines of the hunks of some files. A scratch file is named but its hunks are not
    shown. At most MAX_HUNKS hunks are shown; the rest are counted in one line."""
    lines: list[str] = []
    shown = 0
    hidden = 0
    for file in files:
        if file.get("scratch"):
            lines.append(f"- {file['path']}: scratch file, not shown")
            continue
        for hunk in file["hunks"]:
            if shown < MAX_HUNKS:
                lines.extend(hunk_lines(file["path"], hunk, with_edits))
                shown += 1
            else:
                hidden += 1
    if hidden:
        lines.append(f"… and {hidden} more hunks")
    return lines


def target_lines(reference: dict) -> list[str]:
    """The target tests and the kept tests that broke, as the prompt shows them."""
    results = reference["target_results"]
    lines = ["Target tests (the reference fix makes these pass):"]
    for key, label in (("passed", "passed"), ("failed", "failed"), ("not_reported", "not reported")):
        lines.extend(f"- {test}: {label}" for test in results[key])
    if reference["kept_failed"]:
        lines.append("Kept tests that broke:")
        lines.extend(f"- {test}" for test in reference["kept_failed"])
    else:
        lines.append("Kept tests that broke: none")
    return lines


def placement_lines(comparison: dict) -> list[str]:
    """Where each file of the final patch lies against the reference fix. A file that is in
    both but has no distance and does not overlap gets no line."""
    lines = []
    for file in comparison["files"]:
        path = file["path"]
        if file["overlaps"]:
            lines.append(f"- {path}: same region")
        elif file["in_final_patch"] and file["in_reference"] and file["distance_lines"] is not None:
            lines.append(f"- {path}: about {file['distance_lines']} lines apart")
        elif file["in_final_patch"] and not file["in_reference"]:
            lines.append(f"- {path}: only in the final patch")
        elif file["in_reference"] and not file["in_final_patch"]:
            lines.append(f"- {path}: only in the reference fix")
    return lines


def summary_lines(summary: dict) -> list[str]:
    """The headline and the evidence of the outcome summary, with the steps each cites."""
    lines = []
    if summary["headline"]:
        lines.append(f"Outcome summary: {summary['headline']}")
    if summary["evidence"]:
        lines.append("Evidence:")
        for item in summary["evidence"]:
            text = f"- {item['text']}"
            if item["steps"]:
                text += f" (steps {step_ranges([position + 1 for position in item['steps']])})"
            lines.append(text)
    return lines


def describe_outcome(outcome: dict) -> str:
    """The outcome as plain text lines for the prompt, in sections separated by a blank line:
    the judgement and the hidden tests, the target tests, the final patch, the reference fix,
    where the final patch lies against it, and the outcome summary. Input is the dict that
    GET /api/runs/{id}/outcome answers."""
    solved = outcome["judgement"]["solved"]
    head = [f"Judgement: {'solved' if solved else 'failed'} (by the hidden tests)."]
    if outcome["exit_status"]:
        head.append(f"Exit status: {outcome['exit_status']}")
    evaluation = outcome["evaluation"]
    if evaluation is None or not evaluation["parsed"]:
        head.append("Hidden tests: no evaluation log")
    elif evaluation["summary_line"]:
        head.append(f"Hidden tests: {evaluation['summary_line']}")
    else:
        head.append("Hidden tests: no summary line")
    sections = ["\n".join(head)]

    reference = outcome["reference"]
    found = reference is not None and reference["found"]
    if found:
        sections.append("\n".join(target_lines(reference)))

    patch = outcome["patch"]
    if patch is None:
        sections.append("Final patch: none")
    elif patch["files"] is None:
        sections.append("Final patch: can't be read as a diff")
    else:
        sections.append("\n".join(["Final patch:", *hunk_section(patch["files"], True)]))

    if not found:
        sections.append("Reference fix: none")
    elif reference["files"] is None:
        sections.append("Reference fix: can't be read as a diff")
    else:
        kept = [file for file in reference["files"] if not file["ignored"]]
        sections.append("\n".join(["Reference fix:", *hunk_section(kept, False)]))

    comparison = outcome["reference_comparison"]
    if comparison and comparison["files"]:
        lines = placement_lines(comparison)
        if lines:
            sections.append("\n".join(["Placement against the reference fix:", *lines]))

    summary = outcome["summary"]
    if summary is not None:
        lines = summary_lines(summary)
        if lines:
            sections.append("\n".join(lines))

    return "\n\n".join(sections)


def describe_phases(phases: list[dict]) -> str:
    """One line per phase, numbered from 1 (index + 1), with its steps and what is known about
    it: its files, its concern, the earlier phase it returns to, and the reason it is a loop."""
    lines = []
    for index, phase in enumerate(phases):
        first, last = phase["first_step"], phase["last_step"]
        where = f"step {first}" if first == last else f"steps {first}-{last}"
        line = f"Phase {index + 1} [{phase['kind']}] {where}: {phase['summary']}"
        if phase["files"]:
            line += f" Files: {', '.join(phase['files'])}."
        if phase["concern"] and phase["concern"].strip():
            line += f" Concern: {phase['concern']}"
        if phase["returns_to"] is not None:
            line += f" Returns to phase {phase['returns_to'] + 1}."
        if phase["loop"]:
            line += f" Loop: {phase['loop_reason']}"
        lines.append(line)
    return "\n".join(lines)


def build_messages(
    task: str, steps: list[dict], phases: list[dict], outcome: dict
) -> list[dict]:
    """The conversation for the model: the instructions, then the task, the outcome, the
    phases and the steps. The last line says how the run ended, so it is the freshest thing
    the model reads. Steps are dicts as db.get_steps returns them."""
    solved = bool(outcome["judgement"]["solved"])
    content = (
        f"Task:\n{shorten(task, MAX_TASK_CHARS)}\n\n"
        f"Outcome:\n{describe_outcome(outcome)}\n\n"
        f"Phases ({len(phases)}, numbered from 1):\n{describe_phases(phases)}\n\n"
        f"Steps ({len(steps)}):\n"
    )
    for step in steps:
        content += format_step(step) + "\n\n"
    content += (
        f"The run has {len(steps)} steps and {len(phases)} phases; "
        f"it was {'solved' if solved else 'failed'}."
    )
    return [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": content},
    ]


def check_analysis(answer: object, step_count: int, phase_count: int, solved: bool) -> dict:
    """The analysis in the model's answer, checked and normalized. For a solved run
    off_track_phase is always stored as None, whatever the answer says. For a failed run the
    answer's off_track_phase is a phase number from 1, and the stored off_track_phase is its
    index from 0 (number - 1). Raises BadAnswerError with the reason in plain language when the
    answer can't be used. A claim that cites no step, or a step outside the run, is dropped
    and counted in dropped_claims; if fewer than MIN_CLAIMS are left, the answer is rejected.
    Claims past MAX_CLAIMS are cut."""
    if not isinstance(answer, dict):
        raise BadAnswerError("The answer is not a JSON object")

    off_track = None
    if not solved:
        off_track = answer.get("off_track_phase")
        if off_track is None:
            raise BadAnswerError(
                "off_track_phase is missing: a failed run went off track in one of its phases"
            )
        if not is_int(off_track):
            raise BadAnswerError("off_track_phase is not a phase number")
        if not 1 <= off_track <= phase_count:
            raise BadAnswerError(
                f"off_track_phase is {off_track}, but the run's phases are numbered "
                f"1 to {phase_count}"
            )
        off_track -= 1

    conclusion = answer.get("conclusion")
    if not isinstance(conclusion, str) or not conclusion.strip():
        raise BadAnswerError("The answer has no conclusion")

    raw_claims = answer.get("claims")
    if not isinstance(raw_claims, list):
        raise BadAnswerError("The answer has no claims")
    kept: list[dict] = []
    reasons: list[str] = []
    for number, raw in enumerate(raw_claims, start=1):
        text = raw.get("text") if isinstance(raw, dict) else None
        if not isinstance(text, str) or not text.strip():
            reasons.append(f"claim {number} has no text")
            continue
        cited = raw.get("steps")
        if not isinstance(cited, list) or not cited or not all(is_int(s) for s in cited):
            reasons.append(f"claim {number} cites no step")
            continue
        outside = [s for s in cited if not 1 <= s <= step_count]
        if outside:
            reasons.append(
                f"claim {number} cites step {outside[0]}, "
                f"outside the run's steps 1 to {step_count}"
            )
            continue
        kept.append({"text": text.strip(), "steps": sorted(set(cited))})

    if len(kept) < MIN_CLAIMS:
        message = f"Only {len(kept)} claims are usable, at least {MIN_CLAIMS} are needed"
        if reasons:
            message += ": " + "; ".join(reasons)
        raise BadAnswerError(message)

    differently = answer.get("differently")
    if not isinstance(differently, str) or not differently.strip():
        raise BadAnswerError(
            "The answer has no differently: what the reference fix does that the run didn't"
        )

    return {
        "off_track_phase": off_track,
        "conclusion": conclusion.strip(),
        "claims": kept[:MAX_CLAIMS],
        "differently": differently.strip(),
        "dropped_claims": len(reasons),
    }


def add_off_track_steps(analysis: dict, phases: list[dict]) -> dict:
    """A copy of the analysis with off_track_steps: the first and last step of the phase where
    the run went off track, or None for a solved run. It is stored with the analysis, so the
    analysis still names those steps after the run's phases are found again and their indexes
    change."""
    index = analysis["off_track_phase"]
    if index is None:
        span = None
    else:
        span = [phases[index]["first_step"], phases[index]["last_step"]]
    return {**analysis, "off_track_steps": span}


def find_analysis(
    task: str,
    steps: list[dict],
    phases: list[dict],
    outcome: dict,
    model: str,
    on_progress: Callable[[str, int], None],
    chat_stream: Callable[..., Iterator[str]] | None = None,
    clock: Callable[[], float] = time.monotonic,
) -> dict:
    """The analysis of a run, asked from the model and checked. on_progress gets ("reading", 0)
    at the start of each attempt, then ("writing", claims) as the streamed answer writes each
    claim's steps. A bad answer is sent back once with its reason, and the second attempt
    starts again from reading. Each attempt has its own time limit (stream_answer); one that
    runs past it raises AnswerTooSlowError and is not retried. Returns the analysis with
    off_track_steps. Swiss AI's client errors are not caught here. chat_stream defaults to
    swiss_ai's, read when called, so the tests can replace it, and clock is time.monotonic
    unless the tests replace it too."""
    if not phases:
        raise BadAnswerError(NO_PHASES_MESSAGE)
    if chat_stream is None:
        chat_stream = swiss_ai.chat_stream
    messages = build_messages(task, steps, phases, outcome)
    solved = bool(outcome["judgement"]["solved"])

    on_progress("reading", 0)
    answer = stream_answer(
        messages, model, on_progress, chat_stream, clock, measure=claims_written
    )
    try:
        checked = check_analysis(
            extract_json(answer, key="claims"), len(steps), len(phases), solved
        )
    except BadAnswerError as first:
        retry = [
            *messages,
            {"role": "assistant", "content": answer},
            {
                "role": "user",
                "content": f"That answer was rejected: {first}. "
                "Answer again with only the corrected JSON.",
            },
        ]
        on_progress("reading", 0)
        answer = stream_answer(
            retry, model, on_progress, chat_stream, clock, measure=claims_written
        )
        try:
            checked = check_analysis(
                extract_json(answer, key="claims"), len(steps), len(phases), solved
            )
        except BadAnswerError as second:
            raise BadAnswerError(
                f"The AI's answer was not usable twice. Last problem: {second}"
            ) from second
    return add_off_track_steps(checked, phases)
