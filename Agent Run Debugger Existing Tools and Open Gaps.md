# Agent Run Debugger: Existing Tools and Open Gaps

Nov 10, 2026 · @yigit

## Summary

No existing tool combines all five of our tasks, but every single task is already covered by at least one tool. Our project is unique only if we combine them for coding-agent benchmark data and add evidence-backed failure detection.

- **Already exists:** graph views of a coding-agent run ([Graphectory Viewer](https://github.com/Intelligent-CAT-Lab/Graphectory)), rule-based loop detection on our own dataset ([vipul21435/trajlens](https://github.com/vipul21435/trajlens)), and step-by-step alignment of two runs with the first point where they split ([AgentTrace](https://github.com/daylorwilliams5/AgentTrace), [agent-replay](https://github.com/tstanmay13/agent-replay)).
- **Partly exists:** showing the files as they were at a given step ([Lin Shi's ATIF viewer](https://github.com/Slimshilin/ATIF-trajectory-viewer), [agit](https://github.com/agitHQ/agit)), but one tested viewer showed no changes even though the agent had edited a file.
- **Still open:** aligning a solved and a failed run on the same task **together with** the code changes and test results at each step, and detecting reverted edits and made-up tool arguments with the evidence for each flag.
- **Schema advice:** base our internal format on ATIF (Harbor's trajectory format) plus our own extra fields, and export to OpenTelemetry GenAI spans, which are still marked "Development" (not stable).

## How this was made

This document merges two independent research reports written on 10 November 2026 by two different AI research tools. Report A (Claude) covered more tools and research papers. Report B (another LLM) covered fewer tools but tested some demos by hand and read source code more closely.

**Our five tasks**, used as columns in the comparison table:

- **T1** Import runs from different formats into one common schema
- **T2** Provenance graph linked to a synchronized timeline with replay
- **T3** Find the failing step: loops, made-up tool arguments, reverted edits
- **T4** Compare a solved and a failed run on the same task side by side
- **T5** Export runs as OpenTelemetry GenAI traces

**Key terms**

- **Run / trajectory / trace:** the full record of one attempt at one task, step by step.
- **Aligning two runs:** pairing up the matching steps of two runs, like a text diff but for actions, so you can see where they first split.
- **Span:** one timed operation in a trace (one model call or one tool call). Spans nest into a tree.
- **ATIF:** Agent Trajectory Interchange Format, a shared JSON format for agent runs from the Harbor project.
- **OpenTelemetry (OTel):** a standard for recording what software did, now with draft names for AI agent activity.

## Closest matches

These six tools overlap most with our project. We should study them first, cite them in our report, and say clearly how we differ.

| Tool | What it does | Overlap with us | What it lacks | Found by |
| --- | --- | --- | --- | --- |
| [Graphectory Viewer](https://github.com/Intelligent-CAT-Lab/Graphectory) ([paper](https://arxiv.org/abs/2608.17195), [demo](https://graphectory-viewer-demo.vercel.app/)) | Graph of SWE-agent and OpenHands runs; merges repeated actions so loops show; files viewed and edited over time; chart comparing phases across many solved and failed runs | T1 partly, T2 strongly, T3 and T4 partly | Synchronized timeline with diffs and tests, step-aligned comparison of two runs, OTel export | A |
| [vipul21435/trajlens](https://github.com/vipul21435/trajlens) | Labels 8 failure types (loops, untested final edit, gave up, edited tests and more) with the step IDs as evidence; tested on 400 runs of **our** dataset | T1 and T3 strongly | Interactive viewer (static HTML only), made-up arguments, reverted edits, two-run comparison | A |
| [AgentTrace](https://github.com/daylorwilliams5/AgentTrace) ([alignment method](https://github.com/daylorwilliams5/AgentTrace/blob/main/docs/alignment.md)) | Aligns two runs step by step, folds identical stretches, points to the first difference | T4 strongly | SWE-agent input (Claude Code logs only), file and test views, deciding which difference caused the failure | B |
| [agent-replay](https://github.com/tstanmay13/agent-replay) | Command-line tool: step-by-step diff of two Claude Code runs that reports the first divergence | T4 | Web interface, SWE-agent input, file and test views | Cross-check |
| [Lin Shi's ATIF viewer](https://github.com/Slimshilin/ATIF-trajectory-viewer) ([demo](https://atif-trajectory-viewer.vercel.app/showcase)) | Web viewer with a step slider, terminal, file view, test output and a failure audit with step evidence | T2 strongly, T3 partly | Reliable file state (the tested run showed no changes after an edit), two-run alignment | B |
| [agit](https://github.com/agitHQ/agit) | Replays a session, shows the files at any step, traces a line of code back to the step and prompt that wrote it, compares files across two runs | T2 and T4 partly | Web interface, aligned event view; edits made through shell commands are not tracked | B |

Also close: [JunjieNian/TrajectoryLens](https://github.com/JunjieNian/TrajectoryLens), a local workspace with a timeline, a map linking steps that touch the same files, repeated-input detection and two-run comparison (found by A).

## Other open-source tools

Most of these show one run at a time as text or a timeline; few detect failures and almost none compare runs step by step.

**Built into agent frameworks**

- [SWE-agent inspector](https://github.com/SWE-agent/SWE-agent/blob/main/docs/usage/inspector.md) and [mini-SWE-agent inspector](https://github.com/SWE-agent/mini-swe-agent/blob/main/docs/usage/inspector.md): terminal and web viewers for `.traj` files, step by step. Its `compare-runs` command compares results only. [Issue #1618](https://github.com/SWE-agent/SWE-agent/issues/1618) reports that the web inspector inserted log text as live HTML, so a crafted log could run code in the browser. (A, B)
- [mini-traj-web-browser](https://github.com/SWE-agent/mini-traj-web-browser): browser explorer for mini-swe-agent runs. (A)
- [OpenHands trajectory-visualizer](https://github.com/OpenHands/trajectory-visualizer): web timeline of an uploaded OpenHands run; accepts ATIF since [PR #56](https://github.com/OpenHands/trajectory-visualizer/pull/56) (September 2026). (A)
- [OpenHands Agent Canvas](https://www.openhands.dev/blog/new-in-agent-canvas-august-2026): shows Git state and changes for a live conversation, not for imported logs. (B)
- [Harbor results viewer](https://github.com/harbor-framework/docs/blob/main/quickstart.mdx) and [Trajectories.sh](https://www.trajectories.sh/): step viewer for Harbor jobs plus task-level success rates. (B)
- [Inspect AI log viewer](https://inspect.aisi.org.uk/log-viewer.html): evaluation summary down to each transcript, with score explanations. (A, B)

**Standalone viewers and analysers**

- [agentplay](https://github.com/Entelligence-AI/agentplay): reads local logs of several coding tools, shows a map and timeline, groups errors and jumps between repeated failing commands. Hides tool arguments and file contents. (B)
- [Datadog Trajectory](https://github.com/datadog-labs/trajectory): open-source local viewer that imports past Claude Code and Codex sessions and flags steps with rules you configure. (B)
- [cubicYYY/TrajLens](https://github.com/cubicYYY/TrajLens): Rust tool plus React Flow web viewer that draws four kinds of graph per run. (A)
- [agent-strace](https://github.com/Siddhant-K-code/agent-trace): records and replays sessions, with a side-by-side diff of two sessions. (A)
- [trajectoriz](https://github.com/monperrus/trajectoriz): its `blame` command lists every agent edit to a file in order, a useful starting point for revert detection. (A)
- [QTrieu0610/tracelens](https://github.com/QTrieu0610/tracelens) and [antonsoo/tracelens](https://github.com/antonsoo/tracelens): browser viewers; the second reads OpenTelemetry JSON and could test our export. (A)
- [Hugging Face agent-trace viewer](https://huggingface.co/docs/hub/en/agent-traces): built-in timeline for Claude Code, Codex and other session files on the Hub. (A, B)
- [claude-code-transcripts](https://github.com/simonw/claude-code-transcripts): turns Claude Code logs into shareable HTML pages. (B)
- [Transluce Docent](https://transluce.org/docent): uses an LLM to search and cluster large collections of runs against rules you write. (A)
- Single-session viewers (A): [agent-trace-viewer](https://github.com/yunmij/agent-trace-viewer), [kouui/agent-session-viewer](https://github.com/kouui/agent-session-viewer), [theluckystrike/agent-session-viewer](https://github.com/theluckystrike/agent-session-viewer) (shows edits as red and green diffs), [trajv](https://github.com/LinXueyuanStdio/trajv).
- Show HN projects (A): [Agentlore](https://news.ycombinator.com/item?id=47275986), [Mindwalk](https://news.ycombinator.com/item?id=48878682), [Agtrace](https://news.ycombinator.com/item?id=46425670).

## Research prototypes

Research groups have built several debuggers for agent runs; the strongest evidence that our idea is useful comes from here. In Graphectory's small user study (5 people), participants answered 8% of investigation tasks correctly with SWE-agent's text viewer and 84% with the graph viewer.

| Prototype | What it does | Found by |
| --- | --- | --- |
| [Graphectory Viewer](https://arxiv.org/abs/2608.17195) (ASE 2026) | Graph of coding-agent runs with phases (find the bug, patch, test) and a chart comparing many runs; see Closest matches | A |
| [TraceView](https://arxiv.org/abs/2606.22110) ([code](https://github.com/SOAR-Lab/agent-traj-visualization)) | Turns runs into Thought/Action/Result graphs; people label links between steps (for example repetition or ignored feedback) | A, B |
| [SeaView](https://arxiv.org/abs/2504.08696) (IBM) | SWE-agent dashboards with failure categories, patch view and experiment comparison; built with React and PostgreSQL like us; code not public | A |
| [AgentLens](https://arxiv.org/abs/2605.12925) (Microsoft) | Compares a run against a reference built from several passing runs of the same task; marks where it leaves them and flags wasted steps. Found 10.7% of passing runs were "lucky passes" | B |
| [AgentRx](https://github.com/microsoft/AgentRx) (Microsoft, [paper](https://aclanthology.org/2026.findings-emnlp.598/)) | Automatically picks the step where a run went wrong, with a log of the rules it broke; not tested on coding benchmarks | B |
| [TraceFork](https://aclanthology.org/2026.emnlp-demos.15/) | Draws two runs of the same task as a shared trunk that splits and rejoins; for GUI agents, not coding | B |
| [AgentDiagnose](https://github.com/oootttyyy/AgentDiagnose) (EMNLP 2025) | Scores skills such as backtracking and self-checking, with 2-D maps and timelines | A |
| [AGDebugger](https://github.com/microsoft/agdebugger) (CHI 2025) | Step through a live multi-agent run, edit a past message and re-run from there | A |
| [InconLens](https://arxiv.org/abs/2603.28106) | Explains why repeated runs of the same task behave differently, using milestones; not coding-specific | A |
| [AgentDebugX](https://arxiv.org/abs/2607.18754) | Detect, attribute, recover and re-run loop, with a portable trajectory format | A |
| [VibeTrace](https://arxiv.org/abs/2611.04466) | Shows a live coding session as events and lets you branch from an earlier point | B |
| [Agent ATO](https://arxiv.org/abs/2609.08301) and [Vestige](https://github.com/ASSERT-KTH/vestige) | Timelines of one coding agent's activity; statistics on how much results vary between runs | B |
| [IBM Agent Trajectory Explorer](https://ojs.aaai.org/index.php/AAAI/article/download/35350/37505) | Loads runs through format plug-ins and lets reviewers add feedback; code not found | A, B |

## Commercial and open-core products

These platforms are built to monitor your own live AI app through their SDK, not to import existing benchmark logs, and none documents file-diff or test-result views. That is a real difference we can claim.

| Product | Licence | Views | Compare runs | Failure detection | Found by |
| --- | --- | --- | --- | --- | --- |
| [Langfuse](https://langfuse.com/docs/observability/features/agent-graphs) | MIT core | Tree, timeline, graph (loops as cycles) | Experiment scores, then each case | Human scores, review queues | A, B |
| [LangSmith](https://docs.langchain.com/langsmith/compare-experiment-results) | Closed | Trace tree | Two traces side by side, output diff; step alignment not verified | Notes, scores, "Engine" review | A, B |
| [Arize Phoenix](https://arize.com/docs/phoenix) | Elastic License 2.0 | Span tree, graph | Experiments | Evaluations you set up | A, B |
| [Braintrust](https://www.braintrust.dev/foundations/comparing-experiments) | Closed | Spans | Experiment cases side by side | "Patterns" across many traces; not coding-specific | A, B |
| [Datadog LLM Observability](https://docs.datadoghq.com/ai_agents_console/) | Closed | Execution graph, flame graph | Experiments | Judge templates, weekly patterns | A, B |
| [MLflow Tracing](https://mlflow.org/docs/latest/genai/tracing/opentelemetry/genai-semconv/) | Apache 2.0 | Span tree, timeline | Two-trace view behind a feature flag | Not verified | A, B |
| [Laminar](https://github.com/lmnr-ai/lmnr) | Apache 2.0 | Transcript, timeline | Evaluation runs | Groups recurring failures ("Signals") | A |
| [W&B Weave](https://docs.wandb.ai/weave/guides/tools/comparison) | SDK Apache 2.0 | Tree, timeline, graph | Up to 6 at once | Not verified | A |
| Opik (Comet) | Apache 2.0 | Threads, agent graph | Experiments | Evaluation metrics | A |
| [AgentOps](https://github.com/AgentOps-AI/agentops) | SDK MIT, app ELv2 | Waterfall, session replay | Not verified | Claimed, not verified | A |
| HoneyHive | Closed | Tree, timeline, graph, trajectory | Not verified | Loops visible by eye only | A |
| [Pydantic Logfire](https://github.com/pydantic/logfire) | SDK MIT | Timeline, conversation panel | Evaluations | Not verified | A |
| [Helicone](https://github.com/Helicone/helicone) | Apache 2.0, maintenance mode | Chat, tree, spans | Not verified | Not verified | A |

Most of them accept OpenTelemetry data, so Phoenix or Langfuse would be good targets to test our export (task 5). Laminar's comparison of these products is written by Laminar itself, so its judgements of rivals may be biased.

## Comparison table

No row has "yes" in all five task columns plus the diff and test column; the last row is our target.

Yes = covered · Partly = partly or only in aggregate · No = not found · ? = could not verify

| Tool | T1 Import | T2 Graph + timeline | T3 Failure step | T4 Solved vs failed | T5 OTel export | Coding-specific | Diffs and tests |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Graphectory Viewer | Partly | Yes (graph) | Partly (loops visible) | Partly (aggregate) | No | Yes | Partly (files touched) |
| vipul21435/trajlens | Yes | No (static HTML) | Yes (loops, untested edits) | Partly (aggregate) | No | Yes | Partly |
| AgentTrace | Partly (Claude Code) | Partly | Partly (shows differences) | Yes (aligned) | No | Yes | ? |
| agent-replay | Partly (Claude Code) | Partly (CLI) | Partly (rule checks) | Yes (first divergence) | No | Yes | No |
| Lin Shi's ATIF viewer | Partly (Harbor) | Yes | Partly (audit) | Partly (task table) | No | Yes | Partly (unreliable files) |
| agit | Yes | Partly (CLI replay) | Partly (line history) | Partly (file diff) | No | Yes | Partly (edits only) |
| JunjieNian/TrajectoryLens | Partly | Partly | Partly (repeats) | Partly | No | Partly | ? |
| agentplay | Yes | Yes (map + timeline) | Partly (errors, retries) | Partly (aggregate) | No | Yes | No |
| SWE-agent inspector | No | Partly (text) | No | No | No | Yes | Partly (patch) |
| OpenHands visualizer | Partly (+ ATIF) | Partly (timeline) | No | No | No | Yes | ? |
| TraceView | Partly | Partly (graph) | Partly (manual labels) | No | No | Yes | Partly (patch outcome) |
| AgentLens (Microsoft) | Partly | ? | Yes | Partly (vs passing runs) | No | Yes | Partly |
| AgentRx (Microsoft) | Partly | Partly (report) | Yes | No | No | No | No |
| Langfuse | Partly (OTLP) | Partly | No | Partly | Ingest only | No | No |
| LangSmith | Partly | Partly | ? | Yes (side by side) | Ingest only | No | No |
| Arize Phoenix | Partly (+ ATIF) | Partly | Partly | Partly | Yes | No | No |
| Laminar | Partly | Partly | Yes (clustering) | Partly | Yes | Partly | No |
| **Our Agent Run Debugger (target)** | **Yes (adapters to ATIF+)** | **Yes** | **Yes (loops, arguments, reverts)** | **Yes (aligned)** | **Yes** | **Yes** | **Yes** |

## Schemas, failure categories and datasets

We should build on ATIF for our common format, borrow failure labels from published studies, and use extra datasets to test our importers.

**Formats for a common schema (T1, T5)**

- [ATIF](https://github.com/harbor-framework/harbor/blob/main/rfcs/0001-trajectory-format.md) (Harbor RFC-0001): JSON with session data, an ordered list of steps (message, reasoning, tool calls, observation, metrics) and final metrics. The current RFC describes v1.8; Phoenix imports up to v1.7. Already read by the OpenHands visualizer, Phoenix, Opik and Harbor. Plan: "ATIF plus our own fields" (diff, test result, failure labels). (A, B)
- [Agent Data Protocol](https://github.com/neulab/agent-data-protocol) (neulab): unified 13 agent datasets; now uses ATIF as its main schema and includes SWE-agent and OpenHands converters we can read. (A)
- [agent-session-to-atif](https://github.com/rushabhpat/agent-session-to-atif): ready-made converters from Claude Code, Codex and Cursor to ATIF. (B)
- [OpenTelemetry GenAI conventions](https://github.com/open-telemetry/semantic-conventions-genai): span types such as `invoke_agent`, `chat` and `execute_tool`. Moved to their own repository on 12 June 2026 and still marked "Development", so pin a version. (A, B)
- [OpenInference](https://github.com/Arize-ai/openinference) (Arize): related span conventions used by Phoenix. (A, B)
- [Hugging Face Session Traces Format](https://huggingface.co/docs/hub/en/session-traces-format): the format the Hub viewer reads. (A, B)

**Failure categories we can borrow (T3)** — all found by A

- [Failures in automated issue solving](https://arxiv.org/abs/2509.13941) (Liu et al., 2025): 150 failed SWE-bench Verified runs sorted into 3 phases, 9 categories and 25 subcategories; most failures come from flawed reasoning and getting stuck in loops. Best fit for coding agents.
- [MAST](https://sites.google.com/berkeley.edu/mast) (NeurIPS 2025): 14 failure modes for multi-agent systems; "step repetition" is among the most common.
- [Code agent success vs failure](https://arxiv.org/abs/2511.00197) (ICSE 2026): failed runs are longer; with OpenHands on SWE-Bench Lite, solved runs averaged 61 steps and failed runs 80.
- [SWE-PRM](https://arxiv.org/abs/2509.02360) and [SWE-EVO](https://arxiv.org/abs/2512.18470): simple labels such as "stuck in loop", "gave up" and "tool-use error".
- [Awesome LLM Agent Trajectory Analysis](https://github.com/IcyFeather233/Awesome-LLM-Agent-Trajectory-Analysis): a curated reading list.

**Extra datasets for testing importers** — all found by B

- [SWE-bench experiments](https://github.com/swe-bench/experiments) and [Terminal-Bench traces](https://huggingface.co/datasets/harborframework/terminal-bench-2-leaderboard): many attempts per task, useful for solved-vs-failed pairs. Check that each attempt actually contains steps; one tested failed run had zero.
- [Tracebench](https://huggingface.co/datasets/Contextbench/Tracebench), [trace-commons](https://huggingface.co/datasets/trace-commons/agent-traces), [SWE-Gym OpenHands](https://huggingface.co/datasets/SWE-Gym/OpenHands-SFT-Trajectories): other public run collections with different levels of detail.
- [ASSERT-KTH reproducible-trajectories](https://github.com/ASSERT-KTH/reproducible-trajectories): replays recorded edits against the starting commit and checks the result, a model for trustworthy file views.

## Where the reports disagreed

The reports disagreed on two points, and in both cases report B was right; this narrowed what we can call unique.

| Topic | Report A said | Report B said | Conclusion |
| --- | --- | --- | --- |
| Step-by-step comparison of two runs | No tool aligns steps and marks the first divergence, so this is our headline feature | AgentTrace already does it | **B is right.** The cross-check found a second tool, agent-replay, that reports the first divergence. Both read Claude Code logs only, not SWE-agent benchmark data. |
| Files at each step | No tool shows the code changes growing step by step | Lin Shi's viewer and agit rebuild the files at a given step | **B is right, with a catch.** agit runs in the terminal, and Lin Shi's viewer showed no changes after a real edit in testing. Reliable file views are still open. |
| Commercial failure detection | No commercial tool documents loop detection | Braintrust and Datadog flag patterns, not coding-specific ones | **They agree.** Nobody detects loops or reverted edits for coding agents in a commercial product. |
| Made-up arguments and reverted edits | Not detected by any tool | Same | **They agree.** This is still open. |

## What we should build

Our strongest claim is a web tool for **coding-agent benchmark logs** that aligns a solved and a failed attempt at the same task and shows the code and test evidence at each step. The features below are ranked by value per effort, assuming about four weeks.

1. **Aligned solved-vs-failed view with evidence (about 1 week).** Pair two runs on the same `instance_id` from the nebius dataset (it labels each run solved or failed). Turn each step into a short action token such as `edit file:path` or `run pytest`, align the two lists (Python's `difflib.SequenceMatcher` is enough to start), and mark the first divergence. Unlike AgentTrace, show the code changes and test results beside each aligned step.
2. **File-state slider with honest labels (about 1 week).** Rebuild the code changes after each edit step and let the user drag the timeline to see them "as of step N". Label each view as recorded, reconstructed or unknown, since edits made through shell commands can be missed.
3. **Evidence-backed failure detectors (about 1 week).** Loops (the same action three or more times), reverted edits (an edit that undoes an earlier one, or a restore command), made-up arguments (a file path that never appeared before and is followed by a "not found" error), and error cascades. Each flag links to its steps and shows why. Users confirm or reject flags, and we store their answers in PostgreSQL.
4. **Compare against several passing runs (stretch).** Our dataset has runs from many models on the same task, so we can show where a failed run leaves every successful path, as AgentLens does for research.
5. **Data coverage panel (small).** Before opening a run, show what it contains: steps, tool results, diffs, test logs, and what the import had to guess.
6. **ATIF+ import and export plus OpenTelemetry export (task 5).** Export runs as `invoke_agent`, `chat` and `execute_tool` spans and open them in Phoenix or antonsoo/tracelens as a demo.
7. **Safe upload.** Show all log content as plain text, never as live HTML, and mask secrets. SWE-agent's issue #1618 is a good example to cite.

**Positioning sentence for the pitch and report:** Existing viewers show one agent run as text, a graph or a span tree, and existing comparison tools align Claude Code sessions without code or test evidence. Agent Run Debugger aligns a solved and a failed attempt at the same benchmark task, shows the repository changes and test results at every step, and flags the first step where the failed run went wrong, with evidence.

## Code we can reuse

Only a few licences are confirmed; check each repository's LICENSE file before copying any code.

| Resource | Licence | What to take |
| --- | --- | --- |
| [vipul21435/trajlens](https://github.com/vipul21435/trajlens) | MIT | Importers for SWE-agent, mini-swe-agent and OpenHands; failure rule definitions. Pure Python, so our FastAPI backend could call it directly |
| [SWE-agent](https://github.com/SWE-agent/SWE-agent) and mini-swe-agent | MIT | `.traj` format reference and sample files |
| [Agent Data Protocol](https://github.com/neulab/agent-data-protocol) | Not confirmed | ATIF model in Python; SWE-agent and OpenHands converters |
| [Harbor](https://github.com/harbor-framework/harbor) | Not confirmed | ATIF specification and converters |
| [AgentTrace alignment method](https://github.com/daylorwilliams5/AgentTrace/blob/main/docs/alignment.md) | Not confirmed | How to score and align two runs, and its known pitfalls (for example, different actions with the same tool getting paired) |
| [agit event specification](https://github.com/agitHQ/agit/blob/main/SPEC.md) | Not confirmed | How to rebuild file state from edit events and mark where it breaks |
| [Graphectory](https://github.com/Intelligent-CAT-Lab/Graphectory) | Not confirmed | Rules for labelling step phases; shell command parsing with bashlex |
| OpenTelemetry Python SDK and [OpenInference](https://github.com/Arize-ai/openinference) | Apache 2.0 | Span exporter for task 5 |
| React Flow | MIT | Interactive graphs in React and TypeScript |
| Python `difflib`, `unidiff` | PSF, MIT | Step alignment; parsing code patches |

## Caveats

Most features listed here come from documentation and papers, not from running the tools ourselves.

- **Little hands-on testing.** Report B tried a few demos (Lin Shi's viewer, AgentTrace's showcase); everything else in both reports relies on READMEs, docs and papers.
- **Partly checked cross-check.** agit and agent-replay were confirmed directly. AgentTrace and Lin Shi's viewer could not be opened during the cross-check, so they rely on report B.
- **Young, small projects.** Many repositories are from 2026 with very few stars; trajlens had 0 stars when checked. Features may change or break.
- **Similar names.** trajlens, TrajLens, TrajectoryLens, tracelens, AgentTrace, agenttrace and agent-trace are different projects. Always cite the owner and repository name.
- **Marketing claims.** Vendor features such as "failure detection" or "Engine" are claims, not verified behaviour.
- **Thin user evidence.** Graphectory's 8% to 84% result comes from only 5 participants.
- **Unstable standards.** OpenTelemetry GenAI conventions are still "Development", and ATIF versions differ between tools (v1.5 to v1.8).
- **Datasets.** Neither report studied Toolathlon or TravelPlanner for this question; nebius/SWE-agent-trajectories remains the best first dataset.
