# Agent Run Debugger: What Already Exists and Where the Gap Is (November 2026)

**Bottom line:** No single tool we found combines all five of your tasks. Several open-source projects each cover one or two of them, and they sit very close to your idea. The most important ones are Graphectory Viewer (graph of a coding-agent run plus success/fail comparison), vipul21435/trajlens (rule-based failure labels on SWE-agent runs, including loops), JunjieNian/TrajectoryLens (timeline plus cross-run comparison of raw logs) and the OpenHands trajectory-visualizer (multi-format timeline, now reading the ATIF format). Your project is still viable, but it will only count as "unique" if you combine the pieces and add things none of them do: aligning a solved run and a failed run on the same task step by step to show where they split, linking each step to the file diff and test result it caused, and detecting reverted edits and hallucinated tool parameters.

## TL;DR

- **Overlap is real, so be careful with your pitch.** Open-source viewers already render SWE-agent/OpenHands runs as graphs (Graphectory Viewer, TraceView, cubicYYY/TrajLens) or timelines (SWE-agent inspector, OpenHands trajectory-visualizer). Rule-based tools already flag loops and "untested final edit" (vipul21435/trajlens). Commercial platforms (Langfuse, LangSmith, Phoenix, Laminar, Datadog, Weave) already show trace trees, timelines and agent graphs, and some of them compare runs. A generic "trace viewer with a graph" will not count as unique.
- **The clear gap is coding-agent-specific diagnosis across two runs.** We found no tool that does all of this together: (a) aligns a successful and a failed run on the same task step by step and marks where they first split, (b) shows the file diff and test result at each step, and (c) flags reverted edits and hallucinated tool parameters (for example, a file path that does not exist) together with the evidence for each flag. The commercial products we checked document no file-diff or test-result views at all, and none of them document automatic loop detection.
- **On the "one schema" task, reuse rather than invent.** Build your internal schema as a close relative of ATIF (Harbor's Agent Trajectory Interchange Format), which the OpenHands visualizer, Arize Phoenix, Opik and the Agent Data Protocol repo already read. Then export to OpenTelemetry GenAI spans, keeping in mind that those conventions are still marked "Development" (not stable) in November 2026.

## Key Terms (short glossary)

- **Agent / coding agent:** a program in which a large language model (LLM) repeatedly decides on an action (run a shell command, edit a file, call a tool), sees the result and decides again. SWE-agent, OpenHands, mini-swe-agent, Claude Code and Codex are coding agents.
- **Trajectory / trace / run:** the full recorded log of one attempt at one task. A "step" is usually thought → action → observation (the result the agent saw).
- **Tool call:** a structured request from the model to run a function, with a name and parameters (arguments). A "hallucinated parameter" is an argument the model made up, such as a file that does not exist or a wrong flag.
- **Span / trace tree:** observability vocabulary from OpenTelemetry. A span is one timed operation (one LLM call, one tool call), and spans nest into a tree.
- **OpenTelemetry (OTel) GenAI semantic conventions:** agreed attribute names (`gen_ai.*`) and span types (e.g. `invoke_agent`, `chat`, `execute_tool`) for describing LLM/agent activity, so any compatible backend can read the trace.\[1\]
- **Provenance graph:** a graph showing what came from what: which observation led to which action, and which edit produced which file state.

## Key Findings

1. **Framework-built-in viewers mostly show one run as formatted text.** The Graphectory Viewer paper (ASE 2026) states that the SWE-agent Trajectory Inspector, the mini-SWE-agent viewer and SeaView "primarily support replay and inspection of individual executions as formatted text."\[2\]\[3\] In its five-person user study, participants answered 8% of trajectory-forensics tasks correctly with the SWE-agent command-line viewer and 84% with the graph viewer.\[2\] That result is good evidence that your visual approach is valuable, and also that someone has already published it for SWE-agent and OpenHands.
2. **Automatic failure labelling for coding agents exists, but as a command-line tool with a static HTML report, not as an interactive debugger.** vipul21435/trajlens (MIT) labels runs as looping, never tested, untested final edit, gave up, tool-error cascade, context blow-up, edited tests or empty submission, and each label cites the step IDs it rests on. On 400 runs from nebius/SWE-agent-trajectories (your dataset), it reports loops of four or more repeated steps in 29.6% of unresolved runs against 1.3% of resolved runs, and an untested final edit in 21.6% against 1.3%.\[4\] That is the same dataset and a very similar idea, so you should cite it and build on top of it rather than copy it.
3. **Comparing successful and failed runs is done mostly in aggregate, not step-aligned.** Graphectory Viewer compares phase transitions across many runs with a Sankey diagram (a flow chart whose band widths show how many runs took each path).\[2\] SeaView offers an "Experiment Comparison" view across experiments.\[5\] JunjieNian/TrajectoryLens shows "how two runs differ throughout" through a shared process map. LangSmith, Weave, Braintrust and Laminar compare traces or eval experiments side by side. None of them, as far as we could verify, aligns two coding-agent runs on the same task step by step, shows the point where they diverge, and puts the diffs and test results next to each other.
4. **Commercial observability platforms are strong on trace trees, timelines, cost and evals, and weak on coding-agent semantics.** Langfuse offers Tree, Timeline and Graph tabs and an Aggregated/Expanded graph toggle that shows loops as cycles or unrolls them.\[6\]\[7\] Datadog has an Execution Graph and a flame graph. Laminar's default view is a transcript and it groups recurring failures with "Signals".\[8\] Our research subagent found no explicit file-diff or test-result views documented in any of the eight products it checked, and it found no automatic loop detector; HoneyHive's "Trajectory" view helps you spot loops visually but does not detect them automatically.
5. **Standards are converging, but they are not stable.** ATIF (Harbor RFC-0001) has become a common JSON trajectory format. Harbor writes it; the OpenHands visualizer (PR #56, September 2026), Arize Phoenix, Opik and NVIDIA's NeMo Agent Toolkit read it; and the Agent Data Protocol repo now names "the ATIF model in schema/atif.py" as its canonical schema.\[9\]\[10\]\[11\] The OTel GenAI conventions moved to their own repository (open-telemetry/semantic-conventions-genai) with semantic-conventions v1.42.0 on 12 June 2026, and they remain in "Development" status.\[12\]\[13\]

## Details

### 1. Open-source trajectory viewers and debuggers (GitHub and similar)

**Built into agent frameworks**

- **SWE-agent Trajectory Inspector:** https://swe-agent.com/latest/usage/inspector/ · code in https://github.com/SWE-agent/SWE-agent (MIT). Run `sweagent inspect` for a terminal pager or `sweagent inspector` for a web viewer of `.traj` files (thought, action, observation per step). The CLI also has `quick-stats` and `compare-runs` commands that compare *results* between batch runs, not individual trajectories.\[14\]\[15\] Note the security issue https://github.com/SWE-agent/SWE-agent/issues/1618, which reports that the v1.1.0 web inspector inserts some trajectory fields as HTML without escaping, so a crafted trajectory can run script in the browser.\[16\] That is a lesson for your upload feature: always render agent output as text. Covers: task 2 (text replay only).
- **mini-swe-agent web browser:** https://github.com/SWE-agent/mini-traj-web-browser. A Hugo + JavaScript explorer for `mini-swe-agent-1` `.traj.json` files, with experiment/instance navigation, deep links, exit status and cost.\[17\] Licence not verified. Covers: task 2 (partial).
- **OpenHands trajectory-visualizer:** https://github.com/OpenHands/trajectory-visualizer (TypeScript, about 55 stars). A web app that shows an uploaded OpenHands trajectory as a timeline. It can also load trajectories from a URL or GitHub workflows, and since PR #56 (https://github.com/OpenHands/trajectory-visualizer/pull/56, merged September 2026) it accepts ATIF uploads.\[18\]\[19\]\[20\] Licence not verified on the repo page. Covers: task 1 (several formats), task 2 (timeline).
- **ohtv (OpenHands Trajectory Viewer CLI):** https://github.com/jpshackelford/ohtv. Syncs, indexes and reports on OpenHands conversations, and includes a document comparing trajectory formats.\[21\] Covers: task 1 (partial).
- **adityasoni9998/trajectory_visualizer:** https://github.com/adityasoni9998/trajectory_visualizer. A terminal/HTML viewer for SkyRL/OpenHands rollout JSONL that shows rewards and pairs parallel tool calls with their results by `tool_call_id`.\[22\] Covers: task 2 (partial).

**Standalone viewers and analysers**

- **vipul21435/trajlens:** https://github.com/vipul21435/trajlens (MIT, Python, no runtime dependencies). Reads SWE-agent `.traj`, mini-swe-agent, OpenHands events, chat/tool-call transcripts and generic JSONL, and labels eight failure types with evidence step IDs. Output is text, JSON, CSV or one self-contained HTML page.\[4\] It targets coding-agent researchers. Covers: task 1 (strong), task 3 (strong on loops, untested edits and edited tests; we did not see hallucinated-parameter or reverted-edit labels), task 4 (aggregate statistics only). This is your closest "brain"; your project can be the interactive "eyes".
- **JunjieNian/TrajectoryLens:** https://github.com/JunjieNian/TrajectoryLens. A local workspace for raw agent logs: a timeline of tool invocations, a "process map" that links steps sharing files, commands or output features across every loaded run, detection of repeated inputs, and comparison of two runs. It reads generic action/observation records and SWE-agent `.traj`. Its README states that it does not implement TraceGraph reward propagation or recovery gates.\[23\] Licence not verified. Covers: tasks 1, 2 and 4 (partial); task 3 (repeats and failed calls).
- **cubicYYY/TrajLens:** https://github.com/cubicYYY/TrajLens. A Rust CLI plus a React Flow web viewer (`trajlens-web`). It builds four graph types per agent (an activity graph and cost map without an LLM; a goal tree and reasoning DAG that need an LLM) and can use an LLM to generate parsers for new log formats.\[24\]\[25\] Licence not verified. Covers: tasks 1 and 2.
- **PSPMANI/trajlens ("Agentic Trajectory Auditor"):** https://github.com/PSPMANI/trajlens. Grades OpenAI/Anthropic/JSONL traces against 9 deterministic criteria, with failing steps "glowing red" in an auditor UI, plus JUnit/Markdown reports and an LLM-judge harness.\[26\] Covers: task 3 (generic, not coding-specific).
- **antonsoo/tracelens:** https://github.com/antonsoo/tracelens (demo https://antonsoo.github.io/tracelens/). A zero-install browser viewer for OTLP/JSON traces with a waterfall, span tree, tool calls, tokens, cost and retries.\[27\] Covers: task 2 (timeline), and it is a good test target for your task 5 export.
- **QTrieu0610/tracelens:** https://github.com/QTrieu0610/tracelens. A local-first browser viewer for Codex, Claude Code, Gemini CLI and AGY logs that finds failed commands, compares runs and exports Markdown summaries.\[28\] Covers: tasks 1, 3 (failed commands) and 4 (partial).
- **Siddhant-K-code/agent-trace (`agent-strace`):** https://github.com/Siddhant-K-code/agent-trace. Records and replays sessions; `replay <a> --diff <b>` gives a side-by-side session comparison with tool arguments and output deltas; there are also drift and "cognitive-debt" (unreviewed agent-written code) reports.\[29\] Covers: task 4 (CLI), and coding-agent specific.
- **monperrus/trajectoriz:** https://github.com/monperrus/trajectoriz. A CLI/library to browse Claude, Codex, Copilot and OpenCode sessions. Notable for `blame <file>`, which lists every agent edit to a file in time order with line deltas, a useful idea for spotting reverted edits.\[30\] Covers: tasks 1 and 3 (partial).
- **Session viewers for local coding agents:** yunmij/agent-trace-viewer (https://github.com/yunmij/agent-trace-viewer), kouui/agent-session-viewer (https://github.com/kouui/agent-session-viewer), theluckystrike/agent-session-viewer (VS Code; shows Edit/Write/apply_patch calls as red and green diffs, https://github.com/theluckystrike/agent-session-viewer), Coding Agent Trajectory Visualizer (VS Code, https://wuwendyy.github.io/coding-agent-trajectory-visualizer/), \[31\]\[32\]\[33\]\[34\] and LinXueyuanStdio/trajv (JSONL rollout browser, https://github.com/LinXueyuanStdio/trajv). \[35\] These are mostly single-session readers; one of them shows diffs.
- **Show HN projects:** Agentlore (team log of coding-agent sessions linked to git commits and PRs, https://news.ycombinator.com/item?id=47275986), Mindwalk (replays coding-agent sessions on a 3D map of the codebase, https://news.ycombinator.com/item?id=48878682), and Agtrace ("top and tail -f" for Claude Code/Codex/Gemini sessions, with a session diff, https://news.ycombinator.com/item?id=46425670). \[36\]\[37\]\[38\]
- **Hugging Face Hub agent-trace viewer:** https://github.com/huggingface/hub-docs/blob/main/docs/hub/agent-traces.md. The Hub renders Claude Code, Codex and Pi Agent JSONL sessions in a built-in timeline viewer, and other agents can emit its "Session Traces Format."\[39\] Covers: task 2 (single session).
- **Transluce Docent:** https://transluce.org/docent (open-sourced under Apache 2.0 in September 2025, https://transluce.org/docent/blog/open-source). Uses LLMs to summarise, cluster and search large collections of agent transcripts against user-written rubrics, and it partners with SWE-bench for transcript analysis.\[40\]\[41\]\[42\] It is corpus-level search, not a step debugger. Covers: tasks 1 and 3 (LLM-based).
- **Inspect AI log viewer (`inspect view`):** https://inspect.aisi.org.uk/log-viewer.html (UK AI Security Institute, MIT). A browser and VS Code viewer for eval transcripts (messages, tool calls, scores), plus Inspect Scout for LLM-based transcript scanning.\[43\]\[44\] Covers: task 2 (transcript only).
- **Microsoft AGDebugger:** https://github.com/microsoft/agdebugger (CHI 2025 paper https://arxiv.org/abs/2503.02068). An interactive debugger for AutoGen multi-agent teams: step through messages, edit a past message, reset to that point and re-run, with an overview visualisation. It works on *live* AutoGen teams, not imported logs.\[45\]\[46\] Covers: task 2 (live).

### 2. Commercial / open-core observability products

Unless stated otherwise, the views, comparison features and OTel support below come from vendor documentation and a research subagent's check of primary pages (excerpts, not full reads). Laminar's comparison article is written by a competitor (Laminar ranks itself first), so treat its judgements about rivals with care.\[8\]

| Product | Licence | What you see | Compare runs | OTel GenAI | Failure detection | Coding-agent features |
|---|---|---|---|---|---|---|
| Langfuse (https://langfuse.com/docs/observability/features/agent-graphs) | MIT core (ee/ folders licensed); acquired by ClickHouse on 16 Jan 2026 (ClickHouse blog: core "remains 100% open-source under its existing MIT license") | Tree, Timeline, Graph (Aggregated vs Expanded; loops drawn as cycles or unrolled) | Datasets/experiments | Ingests OTLP over HTTP | No built-in grouping of recurring failures (per Laminar) | None documented |
| LangSmith (https://docs.langchain.com/langsmith/compare-experiment-results) | Closed; self-host on Enterprise | Trace tree, threads; Studio with breakpoints for LangGraph | Yes: trace comparison from runs table (2024) and experiment Diff mode | Ingests OTLP, maps gen_ai.* | "Engine" scans traces (marketing claim) | Engine can open GitHub PRs; diffs/tests not verified\[47\]\[48\]\[49\]\[50\] |
| Arize Phoenix (https://arize.com/docs/phoenix) | Elastic License 2.0 (source-available) | Span tree; graph view via `graph.node.*` attributes | Experiments | Native OTLP; OpenInference; converts GenAI spans | Evals you configure | Harbor/ATIF plugin |
| Laminar (https://github.com/lmnr-ai/lmnr) | Apache 2.0 (Signals need cloud/enterprise) | Transcript view by default, span tree, timeline | Eval-run comparison with per-row deltas | Native OTLP | "Signals" + clustering of recurring failures | Integrations for Claude Code, Codex, OpenCode |
| Datadog LLM/Agent Observability | Closed, SaaS only | Execution Graph, flame graph | Experiments | OTLP with GenAI conventions 1.37+ or OpenInference | 9 judge templates incl. tool selection; weekly "Patterns" | None documented |
| W&B Weave (https://docs.wandb.ai/weave/guides/tools/comparison) | SDK Apache-2.0; UI not published | Trace tree, timeline, flame graph, graph, Agents timeline | Yes: Compare view, up to 6 at once | Ingests OTLP gen_ai.* | Not verified | Claude Code plugin; diffs/tests not verified\[51\]\[52\]\[53\]\[54\]\[55\] |
| MLflow Tracing (https://mlflow.org/docs/latest/genai/tracing/opentelemetry/genai-semconv/) | Apache-2.0 (not re-checked) | Span tree + timeline | Two-trace compare drawer behind a feature flag (PR #26803) | Ingests and exports gen_ai.* (3.11+) | Not verified | Not verified\[56\]\[57\] |
| Opik (Comet) | Apache 2.0 | Threads, Agent Graph for ADK/LangGraph | Experiments | OTLP, Opik-specific attributes | Evaluation metrics | Harbor/ATIF integration |
| Braintrust | Closed | Spans and threads | Strong experiment side-by-side, regression detection | OTel endpoint | Scorers you write | None documented |
| AgentOps (https://github.com/AgentOps-AI/agentops) | SDK MIT; `app/` folder Elastic License 2.0 | Session waterfall, session replay/"time-travel" | Not verified (single-session focus) | TS SDK exports GenAI conventions | "Failure Detection" claim in README, mechanism not verified | None documented\[58\]\[59\]\[60\]\[61\] |
| HoneyHive | Closed SaaS | Tree, Timeline, Graph, Trajectory, Thread | Not verified | Ingests OTel GenAI, OpenLLMetry, OpenInference | Trajectory view for spotting loops visually; "silent-failure detection" marketing claim | Claude Code daemon, Devin exporter\[62\]\[63\]\[64\]\[65\] |
| Traceloop / OpenLLMetry (https://github.com/traceloop/openllmetry) | OpenLLMetry Apache-2.0; platform commercial | Trace explorer (details not verified) | Not verified | Emits gen_ai.* | "Monitors" run evaluators | Not verified\[66\]\[67\] |
| Pydantic Logfire (https://github.com/pydantic/logfire) | SDK MIT; platform closed | Live view, timeline, LLM conversation panel | Eval experiments side by side | Ingests OTLP, renders gen_ai.* | Not verified | Not verified\[68\]\[69\]\[70\] |
| Helicone (https://github.com/Helicone/helicone) | Apache-2.0; in "maintenance mode" (security fixes, new models, bug/performance fixes only) since Helicone's 3 Mar 2026 "Helicone is joining Mintlify" announcement, as quoted by latenteval.ai and developersdigest.tech | Chat, Tree, Span views | Not verified | Proxy/SDK based | Not verified | None |

**What this means:** these platforms are designed to *instrument your own live app*, and they assume you can add their SDK to it. Your users want to *import existing benchmark logs* (SWE-agent `.traj`, Toolathlon JSONL), which these platforms do not handle without conversion code. That is a real positioning difference you can claim.

### 3. Research prototypes and failure taxonomies

**Visual tools with released code**

- **Graphectory Viewer** (Jyu, Liu, Jabbarvand, UIUC; ASE 2026): paper https://arxiv.org/abs/2608.17195, code https://github.com/Intelligent-CAT-Lab/Graphectory, demo https://graphectory-viewer-demo.vercel.app/, data https://doi.org/10.5281/zenodo.17364210. It normalises SWE-agent and OpenHands trajectories, parses shell commands with bashlex, labels each step with a phase (localization, patch, validation, general) depending on context, merges repeated actions into shared nodes (making loops visible), shows a "file footprint" of files viewed and edited over time, and summarises phase transitions across runs as a Sankey diagram filtered by success status.\[2\]\[3\] **This is the closest overlap with your tasks 2–4.** It does not, as described, offer a synchronized timeline with diffs and test results, step-aligned comparison of two runs, or OTel export.
- **TraceView** (Drexel/Belmont, June 2026): https://arxiv.org/abs/2606.22110, code https://github.com/SOAR-Lab/agent-traj-visualization. A Streamlit tool that turns SWE-agent-style JSON, JSONL and text logs into Thought/Action/Result graphs, lets users *label* relations between steps (e.g. informative, misinterpretation, repetition, ignored feedback), and shows patch outcomes.\[71\] Covers: tasks 1, 2 and 3 (manual labels).
- **SeaView** (Bula, Pujar, Buratti, Bornea and Sil, IBM Research AI, 2025): https://arxiv.org/abs/2504.08696. SWE-agent experiment dashboards with failure categories, an instance view showing the patch, and experiment comparison, built with React Router v7, the Carbon Design System and PostgreSQL (close to your own stack). In its 10-researcher user study, participants said that "comparing experiments can take between 10 and 30 minutes" without the tool. The code does not appear to be public: the paper only says "We are actively looking to open source this software upon acceptance."
- **AgentDiagnose** (EMNLP 2025 demo): https://aclanthology.org/2025.emnlp-demos.15.pdf, code https://github.com/oootttyyy/AgentDiagnose. Scores five competencies (backtracking/exploration, task decomposition, observation reading, self-verification, objective quality) and visualises them with t-SNE action embeddings (a 2-D map in which similar actions sit close together), word clouds and state-transition timelines.\[72\]\[73\]
- **AGDebugger** (CHI 2025): see above.
- **Agent Trajectory Explorer** (IBM, AAAI 2025 demo): visualisation and annotation of agent trajectories; code not verified.\[74\]
- **AgentDebugX** (July 2026): https://arxiv.org/abs/2607.18754. An open-source toolkit that runs a Detect → Attribute → Recover → Rerun loop, converts framework events into a portable trajectory format, and has an "Error Hub" of past failures.\[75\]
- **InconLens** (https://arxiv.org/abs/2603.28106): visual diagnosis of behaviour differences across *repeated runs of the same task* using "milestones."\[71\]\[76\] It is conceptually the closest to your task 4, but it is not coding-specific.
- **AgentGUI** (https://arxiv.org/abs/2607.26300) and **AgentScope diagnosis** (https://arxiv.org/abs/2609.02371) are related 2026 work on observing/steering long-running agents and on LLM-based root-cause judgement.\[77\]\[78\]

**Failure taxonomies you can borrow labels from**

- **MAST** (Cemri, Pan, … Zaharia, Gonzalez, Stoica, "Why Do Multi-Agent LLM Systems Fail?", NeurIPS 2025 Datasets & Benchmarks; arXiv 2503.13657): https://sites.google.com/berkeley.edu/mast. 14 failure modes in 3 categories ("system design issues, inter-agent misalignment, and task verification"). The taxonomy was derived from close analysis of 150 traces, with high inter-annotator agreement (kappa = 0.88), and then used to label 1,600+ traces across 7 frameworks. "Step repetition" is among the most common modes.\[79\] It covers multi-agent systems, so only some of its modes apply to single coding agents.
- **An Empirical Study on Failures in Automated Issue Solving** (Simiao Liu, Fang Liu et al., 2025): https://arxiv.org/abs/2509.13941. Manual analysis of 150 failed SWE-Bench-Verified instances giving 3 phases, 9 categories and 25 subcategories. It finds "the majority of agentic failures stemming from flawed reasoning and cognitive deadlocks" (iterative loops), and the authors' Expert-Executor framework "solves 22.2% of previously intractable issues for a leading single agent." This is the best fit for coding agents.
- **Understanding Code Agent Behaviour: success vs failure trajectories** (Majgaonkar et al., UCL, ICSE 2026): https://arxiv.org/abs/2511.00197. Compares OpenHands, SWE-agent and Prometheus; failed runs are longer. On SWE-Bench Lite, solved runs averaged 61.01 steps against 79.90 for failed runs with OpenHands, and 158.36 against 178.31 with SWE-agent. In the authors' words, "SWE-agent failed trajectories are 12.6% longer in SWE-Bench Lite and 18.5% longer in SWE-Bench Verified, while OpenHands failed trajectories are 31.0% longer and 82.5% longer."
- **SWE-PRM** (https://arxiv.org/abs/2509.02360) and **SWE-EVO** (https://arxiv.org/abs/2512.18470) use coarse labels such as "Stuck in Loop", "Gave Up Prematurely" and "Tool-Use error" to judge SWE-agent trajectories.\[80\]
- A curated list: https://github.com/IcyFeather233/Awesome-LLM-Agent-Trajectory-Analysis. \[81\]

### 4. Common schemas for your "one schema" task

- **ATIF – Agent Trajectory Interchange Format** (Harbor RFC-0001): https://github.com/harbor-framework/harbor/blob/main/rfcs/0001-trajectory-format.md, docs https://harborframework.com/docs/trajectory-format. JSON with session/agent metadata, an ordered list of steps (source, message, reasoning, tool_calls, observation, per-step metrics such as tokens and cost) and final metrics.\[10\]\[82\] Versions run to at least v1.8 according to a third-party importer.\[83\] Harbor provides adapters from Claude Code, OpenHands, Codex, mini-swe-agent and Gemini CLI, and a `harbor-atif2otel` converter is mentioned in community issues (not verified directly).\[9\]\[82\] **Recommendation:** make your internal schema "ATIF plus extensions" (add `diff`, `test_result`, `labels`), and offer ATIF import/export.
- **Agent Data Protocol (ADP)** (neulab; paper https://arxiv.org/abs/2510.24702; code https://github.com/neulab/agent-data-protocol; data https://huggingface.co/datasets/neulab/agent-data-collection). Pydantic schemas that unified 13 agent training datasets into actions (message, code, API) and observations (text, web), aimed at fine-tuning.\[84\]\[85\] The repo now says its canonical standardized schema is ATIF. It includes ready-made converters for SWE-agent and OpenHands data that you can read for adapter ideas.\[11\]
- **OpenTelemetry GenAI semantic conventions:** now in https://github.com/open-telemetry/semantic-conventions-genai. Span operations include `invoke_agent`, `chat` and `execute_tool`, with attributes such as `gen_ai.agent.name`, `gen_ai.tool.name` and `gen_ai.conversation.id`.\[1\]\[86\]\[87\] Status: **Development** (not stable). They were moved out of the main repo with v1.42.0 on 12 June 2026, and several blog checks in July–August 2026 found no stable `gen_ai.*` attribute.\[12\]\[88\]\[89\] Some blogs claim parts became stable;\[90\] the primary-source-based checks contradict this, so treat the conventions as unstable and pin a version.
- **OpenInference** (Arize): https://github.com/Arize-ai/openinference. OTel-based conventions with span kinds LLM, Chain, Tool, Agent, Retriever and others; used by Phoenix, and accepted by Datadog and LangSmith.\[8\]\[91\]
- **Hugging Face Session Traces Format:** the format the Hub trace viewer accepts (see the hub-docs link above).

## Comparison Table

Legend: ✅ = yes / strong · ◐ = partial · ✗ = no or not found · ? = could not verify.
T1 = common schema / multi-format import · T2 = provenance graph + synchronized timeline / replay · T3 = failure-step detection (loops / hallucinated params / reverted edits) · T4 = solved-vs-failed side-by-side · T5 = OTel export.

| Tool | T1 | T2 | T3 | T4 | T5 | Coding-agent specific | Diffs / tests view |
|---|---|---|---|---|---|---|---|
| SWE-agent inspector | ✗ | ◐ text replay | ✗ | ✗ (`compare-runs` = results only) | ✗ | ✅ | ◐ patch in trajectory |
| mini-traj-web-browser | ✗ | ◐ | ✗ | ✗ | ✗ | ✅ | ? |
| OpenHands trajectory-visualizer | ◐ OpenHands + ATIF | ◐ timeline | ✗ | ✗ | ✗ | ✅ | ? |
| vipul21435/trajlens | ✅ 5+ formats | ✗ static HTML | ✅ loops, untested edits, edited tests (◐ params/reverts not seen) | ◐ aggregate stats | ✗ | ✅ | ◐ |
| JunjieNian/TrajectoryLens | ◐ generic + .traj | ◐ timeline + process map | ◐ repeats, failed calls | ◐ two runs | ✗ | ◐ | ? |
| cubicYYY/TrajLens | ◐ LLM-generated parsers | ◐ graphs, no timeline sync | ✗ | ✗ | ✗ | ✗ | ✗ |
| Graphectory Viewer | ◐ SWE-agent + OpenHands | ✅ graph + file footprint (no timeline sync) | ◐ repeated-action nodes | ◐ Sankey, aggregate | ✗ | ✅ | ◐ file footprint |
| TraceView | ◐ | ◐ graph | ◐ manual labels | ✗ | ✗ | ✅ | ◐ patch outcome |
| SeaView | ◐ | ◐ | ◐ categories | ◐ experiment-level | ✗ | ✅ | ◐ patch |
| AgentDiagnose | ◐ | ◐ timelines, embeddings | ◐ competency scores | ✗ | ✗ | ✗ | ✗ |
| AGDebugger | ✗ (live AutoGen) | ◐ overview + rewind | ✗ | ✗ | ✗ | ✗ | ✗ |
| Docent | ◐ SDK / Inspect | ◐ transcript | ◐ LLM rubric search | ◐ cluster-level | ✗ | ◐ | ✗ |
| Inspect view | ✗ | ◐ transcript | ✗ | ✗ | ✗ | ✗ | ✗ |
| agent-strace | ◐ | ◐ replay | ◐ | ✅ CLI diff | ? | ✅ | ? |
| antonsoo/tracelens | ✗ (OTLP only) | ◐ waterfall | ◐ errors / retries | ✗ | reads OTLP | ✗ | ✗ |
| Langfuse | ◐ via SDK/OTLP | ◐ tree, timeline, graph | ✗ | ◐ experiments | ingest | ✗ | ✗ |
| LangSmith | ◐ | ◐ tree | ? Engine | ✅ trace compare | ingest | ✗ | ✗ |
| Arize Phoenix | ◐ OTLP + ATIF plugin | ◐ tree, graph | ◐ evals | ◐ experiments | ✅ OTel native | ✗ | ✗ |
| Laminar | ◐ OTLP | ◐ transcript + timeline | ✅ Signals clustering | ◐ eval compare | ✅ OTel native | ◐ integrations | ✗ |
| Datadog | ◐ OTLP | ◐ execution graph + flame | ◐ judges | ◐ experiments | ingest | ✗ | ✗ |
| W&B Weave | ◐ OTLP | ◐ tree, timeline, graph | ? | ✅ up to 6 | ingest | ◐ Claude Code plugin | ? |
| AgentOps | ◐ SDK | ◐ waterfall + replay | ? | ? | ◐ TS SDK | ✗ | ✗ |
| HoneyHive | ◐ OTLP | ◐ tree, timeline, graph | ◐ visual | ? | ingest | ◐ Claude Code | ? |
| **Your Agent Run Debugger (target)** | ✅ adapters → ATIF+ | ✅ graph ⇄ timeline | ✅ loops + params + reverts | ✅ step-aligned | ✅ | ✅ | ✅ |

## Gaps and Opportunities

**What few or none of the existing tools do well**

1. **Step-aligned comparison of a solved and a failed run on the same task.** Existing tools compare in aggregate (Sankey, metrics, eval rows) or as two separate lists. None, as far as we found, aligns steps (like a text diff, but for actions) and marks the *first divergence point*.
2. **Reverted-edit detection.** Nobody documents detecting "the agent edited X, then undid it" (an edit followed by its inverse diff, `git checkout`/`git stash` or a file restore). trajectoriz's `blame` comes closest, but only as a CLI list.
3. **Hallucinated tool parameters.** Generic graders check tool selection; nobody checks parameters against the *environment* (the file path does not exist in the repository, the line number is past the end of the file, the command flag is unknown, the error message says "No such file").
4. **The provenance link "observation → action → file state → test result."** Graph tools show actions, while observability tools show spans. None links a test failure back to the edit that caused it.
5. **Diff and test-result timelines.** None of the commercial products we checked documents file-diff or test-result views. Among research tools, Graphectory has a file footprint and SeaView/TraceView show the final patch, but none shows the patch growing step by step.
6. **Importing *benchmark datasets* (not live apps) into OTel.** The observability platforms assume you instrument live code. A converter from `.traj`/Toolathlon to OTel GenAI spans, so a researcher can open old SWE-agent runs in Phoenix or Langfuse, is rare (Harbor's ATIF-to-OTel converter is the nearest).

**Concrete unique features buildable in about 4 weeks (ranked by value per effort)**

1. **"Divergence finder" (the headline feature, about 1 week).** For two runs on the same `instance_id` (nebius gives you `target` = solved/failed for the same task across models), turn each step into a normalised action token (e.g. `open file:path`, `edit file:path`, `run pytest`, `search term`), align the two sequences with a standard sequence-alignment algorithm (Python's `difflib.SequenceMatcher` is enough to start), and highlight the first point where they diverge plus any steps that only appear in one run. Show it as two synchronized timelines with connector lines.
2. **Repository-state scrubber (about 1 week).** Rebuild the cumulative patch after each edit step (SWE-agent's `edit` actions and the final `generated_patch` give you anchors), and let the user drag the timeline slider to see the diff "as of step N" alongside test results from `eval_logs`. This makes "reverted edits" visible and is the clearest coding-agent-specific view.
3. **Evidence-backed detectors (about 1 week, reusing trajlens ideas).** (a) Loops: the same normalised action repeated three or more times. (b) Reverted edits: an edit whose diff cancels an earlier one, or a restore command. (c) Hallucinated parameters: a path or symbol in tool arguments that never appears in any earlier observation or in the repository listing, followed by a "not found"-style error. (d) Error cascades. Each flag must link to the step IDs and show *why*, as trajlens does, and the user should be able to confirm or reject it (store the feedback in PostgreSQL to create a small labelled dataset).
4. **Corpus "failure fingerprints" (stretch).** For a model or task set, show how often each detector fires in solved versus failed runs, reproducing trajlens's 29.6% vs 1.3% loop finding interactively, with a click-through to example runs.
5. **ATIF+ import/export plus an OTel GenAI exporter (task 5).** Export each run as `invoke_agent` → `chat`/`execute_tool` spans in OTLP/JSON, then verify the export by opening it in antonsoo/tracelens or Arize Phoenix. That is a cheap and convincing demo of interoperability.
6. **Safe upload by design.** Escape all trajectory content (cite SWE-agent issue #1618) and add a secret-masking pass, as trajectoriz and Agentlore do. It is small work and a good talking point for a web-engineering course.

**Suggested positioning sentence for the course:** "Existing viewers show *one* agent run as text, a graph or a span tree. Agent Run Debugger is a web tool for *coding-agent benchmark logs* that aligns a solved and a failed attempt at the same task, shows the repository diff and test results at every step, and points to the first step where the failed run went wrong (loop, reverted edit or made-up tool argument), with evidence."

## Code and Libraries You Can Reuse or Learn From

| Resource | Licence | What to take |
|---|---|---|
| vipul21435/trajlens | MIT | Adapter logic for .traj / mini-swe-agent / OpenHands; failure-rule definitions; nebius-based validation numbers. Can be called directly from your FastAPI backend (pure Python). |
| SWE-agent / mini-swe-agent | MIT | `.traj` format reference and sample fixtures; inspector as a baseline to compare against.\[92\] |
| Agent Data Protocol (neulab) | Licence not verified (check repo) | Pydantic schema / ATIF model; SWE-agent and OpenHands converters. |
| Harbor (ATIF RFC + adapters) | Licence not verified | Schema spec; converters from Claude Code, Codex, OpenHands, mini-swe-agent. |
| OpenInference / OTel Python SDK | Apache-2.0 (OpenInference not re-checked) | Span-kind constants, OTLP exporter for task 5. |
| Graphectory (Intelligent-CAT-Lab) | Licence not verified | Phase-labelling rules (localization / patch / validation), bashlex command parsing, node-merging idea. |
| Docent | Apache-2.0 | Ideas for rubric-based LLM search, if you add an optional "explain this failure" button. |
| Langfuse | MIT (core) | Graph/timeline UI ideas; could serve as a target for your OTel export. |
| React Flow (used by cubicYYY/TrajLens) | MIT (library, not re-checked) | Interactive graph rendering in React/TypeScript. |
| Python `difflib`, `unidiff` | PSF / MIT (not re-checked) | Sequence alignment for the divergence finder; patch parsing. |

Before copying code, check the LICENSE file of each repository; we could not confirm the licences of several viewers (OpenHands trajectory-visualizer, TrajectoryLens, cubicYYY/TrajLens, Graphectory, TraceView).

## Caveats

- **The field moves fast.** Many repositories found are from 2026 and have very few stars (vipul21435/trajlens had 0 stars and 0 forks when fetched), so maturity varies.\[4\] Several GitHub projects share near-identical names ("trajlens", "TrajLens", "TrajectoryLens", "tracelens"); cite the exact owner/repo.
- **Features were not tested hands-on.** Capabilities come from READMEs, docs, papers and search excerpts. Cells marked "?" or "not verified" could not be confirmed; licences for several research tools are unknown.
- **Vendor bias.** The 7-tool comparison by Laminar is written by a competitor.\[8\] Marketing claims ("failure detection", "silent-failure detection", "Engine") are flagged as claims, not verified behaviour.
- **User-study evidence is thin.** Graphectory's 8%→84% result comes from five participants using convenience sampling and a fixed interface order; the authors themselves note the limits on generalising it.\[2\]
- **Standards.** OTel GenAI conventions are explicitly unstable ("Development"); pin a version and expect renames.\[13\]\[93\]\[94\] ATIF version numbers differ across sources (v1.5–v1.8).
- **Dataset note.** The Toolathlon and TravelPlanner datasets were not investigated here; focus your first adapters on nebius/SWE-agent-trajectories, where solved/failed pairs per task make the divergence finder easy to demonstrate.

## Sources

1. [Agent Tracing (2026): OpenTelemetry Spans + Tools - Morph](https://www.morphllm.com/agent-tracing)
2. [Graphectory Viewer: A Tool for Process-Centric Analysis of Agentic Software Trajectories](https://arxiv.org/html/2608.17195v1)
3. [Graphectory Viewer: A Tool for Process-Centric Analysis of Agentic Software Trajectories](https://arxiv.org/pdf/2608.17195)
4. [GitHub - vipul21435/trajlens: Read coding-agent trajectories from open formats, measure behaviour and classify failures with evidence steps](https://github.com/vipul21435/trajlens)
5. [SEAVIEW: Software Engineering Agent Visual Interface for Enhanced Workflow](https://arxiv.org/pdf/2504.08696)
6. [Agent Graphs - Langfuse](https://langfuse.com/docs/observability/features/agent-graphs)
7. [Graph View: Aggregated and Expanded modes - Langfuse](https://langfuse.com/changelog/2026-07-13-graph-view-modes)
8. [Best AI Agent Observability Tools in 2026: 7 Platforms Compared](https://laminar.sh/article/top-6-agent-observability-platforms)
9. [Support ATIF trajectories (export, then import) · Issue #223 · dosu-ai/decant · GitHub](https://github.com/dosu-ai/decant/issues/223)
10. [\[FEATURE\] Export agent runs as ATIF (Agent Trajectory Interchange Format) trajectories · Issue #7061 · langchain4j/langchain4j · GitHub](https://github.com/langchain4j/langchain4j/issues/7061)
11. [GitHub - neulab/agent-data-protocol · GitHub](https://github.com/neulab/agent-data-protocol)
12. [OpenTelemetry GenAI Semantic Conventions: Tracing AI Agents in Production (2026)](https://veraexmachina.com/tech/opentelemetry-genai-agent-observability-production/)
13. [OpenTelemetry GenAI Semantic Conventions: What's Stable](https://praesidia.ai/blog/opentelemetry-genai-semantic-conventions-status)
14. [Trajectory inspector - SWE-agent documentation](https://swe-agent.com/latest/usage/inspector/)
15. [Basic Usage and Commands](https://deepwiki.com/SWE-agent/SWE-agent/7.1-basic-usage-and-commands)
16. [Security: trajectory inspector can execute HTML from trajectory content (private details available) · Issue #1618 · SWE-agent/SWE-agent · GitHub](https://github.com/SWE-agent/SWE-agent/issues/1618)
17. [GitHub - SWE-agent/mini-traj-web-browser · GitHub](https://github.com/SWE-agent/mini-traj-web-browser)
18. [Support ATIF trajectory uploads by neubig · Pull Request #56 · OpenHands/trajectory-visualizer · GitHub](https://github.com/OpenHands/trajectory-visualizer/pull/56)
19. [OpenHands repositories · GitHub](https://github.com/orgs/OpenHands/repositories)
20. [trajectory visualizer](https://github.com/OpenHands/trajectory-visualizer)
21. [GitHub - jpshackelford/ohtv: OpenHands Trajectory Viewer - CLI for viewing and syncing conversation histories · GitHub](https://github.com/jpshackelford/ohtv)
22. [GitHub - adityasoni9998/trajectory\_visualizer · GitHub](https://github.com/adityasoni9998/trajectory_visualizer)
23. [GitHub - JunjieNian/TrajectoryLens: A local, evidence-preserving workspace for inspecting and comparing raw agent logs with TraceGraph. · GitHub](https://github.com/JunjieNian/TrajectoryLens)
24. [GitHub - cubicYYY/TrajLens: Visualize, inspect, and debug agent trajectories. · GitHub](https://github.com/cubicYYY/TrajLens)
25. [TrajLens/trajlens-web at main · cubicYYY/TrajLens · GitHub](https://github.com/cubicYYY/TrajLens/tree/main/trajlens-web)
26. [GitHub - PSPMANI/trajlens · GitHub](https://github.com/PSPMANI/trajlens)
27. [GitHub - antonsoo/tracelens: Zero-install viewer for LLM agent traces: OTLP/JSON in, waterfall, span tree, tool calls, tokens and cost out. · GitHub](https://github.com/antonsoo/tracelens)
28. [GitHub - QTrieu0610/tracelens: Local-first agent trace viewer and CLI capture tool for Codex, Claude Code, Gemini CLI, and AGY. · GitHub](https://github.com/QTrieu0610/tracelens)
29. [GitHub - Siddhant-K-code/agent-trace: Observability for AI agents. See what your agent did, why it cost that much, and what to fix. · GitHub](https://github.com/Siddhant-K-code/agent-trace)
30. [GitHub - monperrus/trajectoriz: Agentic tool to view, search and browse agent trajectories · GitHub](https://github.com/monperrus/trajectoriz)
31. [GitHub - yunmij/agent-trace-viewer: See exactly what your AI coding agent did — a local web UI for Claude Code, Codex, OpenClaw & Hermes session traces. Zero dependencies. · GitHub](https://github.com/yunmij/agent-trace-viewer)
32. [GitHub - kouui/agent-session-viewer: display (background) agent session and statistic information in GUI, realtime, readonly mode. · GitHub](https://github.com/kouui/agent-session-viewer)
33. [GitHub - theluckystrike/agent-session-viewer · GitHub](https://github.com/theluckystrike/agent-session-viewer)
34. [Coding Agent Trajectory Visualizer — Read, inspect, and understand agent sessions](https://wuwendyy.github.io/coding-agent-trajectory-visualizer/)
35. [GitHub - LinXueyuanStdio/trajv: 🚀 Trajectory Browser: Visualizing and navigating agent rollout trajectory files seamlessly.](https://github.com/LinXueyuanStdio/trajv)
36. [Show HN: Agentlore](https://news.ycombinator.com/item?id=47275986)
37. [Show HN: Mindwalk](https://news.ycombinator.com/item?id=48878682)
38. [Show HN: Agtrace](https://news.ycombinator.com/item?id=46425670)
39. [hub-docs/docs/hub/agent-traces.md at main · huggingface/hub-docs · GitHub](https://github.com/huggingface/hub-docs/blob/main/docs/hub/agent-traces.md)
40. [Docent Blog](https://transluce.org/docent/blog)
41. [Open-sourcing Docent](https://transluce.org/docent/blog/open-source)
42. [Introducing Docent](https://transluce.org/docent/blog/introducing-docent)
43. [Tutorial - Inspect AI](https://inspect.aisi.org.uk/tutorial.html)
44. [Log Viewer - Inspect AI](https://inspect.aisi.org.uk/log-viewer.html)
45. [Interactive Debugging and Steering of Multi-Agent AI Systems](https://dl.acm.org/doi/10.1145/3706598.3713581)
46. [GitHub - microsoft/agdebugger](https://github.com/microsoft/agdebugger)
47. [LangChain - Changelog](https://changelog.langchain.com/announcements/trace-comparison-view-saving-custom-trace-filters)
48. [How to compare experiment results - Docs by LangChain](https://docs.langchain.com/langsmith/compare-experiment-results)
49. [LangSmith: AI Agent & LLM Observability and Evals Platform](https://www.langchain.com/langsmith-platform)
50. [Trace with OpenTelemetry - Docs by LangChain](https://docs.langchain.com/langsmith/trace-with-opentelemetry)
51. [Send OpenTelemetry Traces to Weave - CoreWeave Docs](https://docs.coreweave.com/products/wandb/weave/guides/tracking/otel)
52. [Compare traces and other logged information - Weights & Biases Documentation](https://docs.wandb.ai/weave/guides/tools/comparison)
53. [Navigate the Weave Trace view - Weights & Biases Documentation](https://docs.wandb.ai/weave/guides/tracking/trace-tree)
54. [GitHub - wandb/forge-agent-lens-for-claude-code: Claude Code plugin that traces sessions, tool calls, and subagents to W&B Weave for observability and debugging. · GitHub](https://github.com/wandb/weave-claude-code)
55. [Weave — Telemetry & observability — Open Source AI Map](https://www.aipotluck.org/product/weave)
56. [OpenTelemetry GenAI Semantic Conventions](https://mlflow.org/docs/latest/genai/tracing/opentelemetry/genai-semconv/)
57. [Compare two traces in the trace drawer behind the new eval runs UI flag by joshuawong-db · Pull Request #26803 · mlflow/mlflow · GitHub](https://github.com/mlflow/mlflow/pull/26803)
58. [AgentOps: What It Does, Pricing, and Alternatives (2026)](https://inference.net/content/agentops-alternatives/)
59. [agentops/README.md at main · AgentOps-AI/agentops · GitHub](https://github.com/AgentOps-AI/agentops/blob/main/README.md)
60. [GitHub - AgentOps-AI/agentops-ts · GitHub](https://github.com/AgentOps-AI/agentops-ts)
61. [agentops/app at main · AgentOps-AI/agentops · GitHub](https://github.com/AgentOps-AI/agentops/tree/main/app)
62. [Introducing HoneyHive - HoneyHive AI Docs](https://docs.honeyhive.ai/v2/introduction/what-is-hhai)
63. [Explore in UI - HoneyHive AI Docs](https://docs.honeyhive.ai/v2/tracing/ui-flows)
64. [HoneyHive - Agent Observability & Evaluation Platform](https://www.honeyhive.ai/)
65. [GitHub - honeyhiveai/honeyhive-daemon: HoneyHive daemon for Claude Code telemetry and coding agent exporters · GitHub](https://github.com/honeyhiveai/honeyhive-daemon)
66. [GitHub - traceloop/openllmetry: Open-source observability for your GenAI or LLM application, based on OpenTelemetry · GitHub](https://github.com/traceloop/openllmetry)
67. [Using Monitors - traceloop](https://www.traceloop.com/docs/monitoring/using-monitors)
68. [OpenTelemetry LLM Tracing with Vercel AI SDK and Pydantic Logfire](https://pydantic.dev/articles/vercel-ai-sdk-logfire-otel)
69. [GitHub - pydantic/logfire: AI observability platform for production LLM and agent systems. · GitHub](https://github.com/pydantic/logfire)
70. [Logfire Evals: View & Analyze Evaluation Results](https://pydantic.dev/docs/logfire/evaluate/evals/)
71. [TraceView: Interactive Visualization of Agentic Program Repair Trajectories](https://arxiv.org/html/2606.22110v1)
72. [(PDF) A Survey for LLM Agent Trajectory Analysis: From Failure Attribution to Enhancement](https://www.researchgate.net/publication/401193207_A_Survey_for_LLM_Agent_Trajectory_Analysis_From_Failure_Attribution_to_Enhancement)
73. [An Open Toolkit for Diagnosing LLM Agent Trajectories](https://aclanthology.org/2025.emnlp-demos.15.pdf)
74. [Agent Trajectory Explorer: Visualizing and Providing Feedback on Agent Trajectories](https://www.researchgate.net/publication/390716425_Agent_Trajectory_Explorer_Visualizing_and_Providing_Feedback_on_Agent_Trajectories)
75. [AgentDebugX: An Open-Source Toolkit for Failure Observability, Attribution, and Recovery in LLM Agents](https://arxiv.org/html/2607.18754v1)
76. [InconLens: Interactive Visual Diagnosis of Behavioral Inconsistencies in LLM-based Agentic Systems](https://arxiv.org/pdf/2603.28106)
77. [AgentGUI: An Interface for Observing and Steering Long-Running AI Agents](https://arxiv.org/pdf/2607.26300)
78. [Diagnosing with Insights: Structured Analysis of Agent Failures via Behavioral Abstractions](https://arxiv.org/pdf/2609.02371)
79. [Why Do Multi-Agent LLM Systems Fail? The Research, the Case Studies, and the Fixes — AgentSwarms](https://agentswarms.fyi/blog/why-do-multi-agent-llm-systems-fail)
80. [SWE-EVO: Benchmarking Coding Agents in Long-Horizon Software Evolution Scenarios](https://arxiv.org/html/2512.18470v6)
81. [Awesome-LLM-Agent-Trajectory-Analysis/README.md at main · IcyFeather233/Awesome-LLM-Agent-Trajectory-Analysis · GitHub](https://github.com/IcyFeather233/Awesome-LLM-Agent-Trajectory-Analysis/blob/main/README.md)
82. [RL Coding Environments 101: Why Harbor Exists](https://x.com/adithya_s_k/article/2054961319179420035)
83. [Import ATIF trajectories by ChristopherDavenport · Pull Request #11 · ChristopherDavenport/agentimport · GitHub](https://github.com/ChristopherDavenport/agentimport/pull/11)
84. [Agent Data Protocol: Unifying Datasets for Diverse, Effective Fine-tuning of LLM Agents](https://arxiv.org/html/2510.24702v2)
85. [GitHub - neulab/agent-data-protocol · GitHub](https://github-com.translate.goog/neulab/agent-data-protocol?_x_tr_sl=en&_x_tr_tl=es&_x_tr_hl=es&_x_tr_pto=tc)
86. [Trace your agents - CoreWeave Docs](https://docs.coreweave.com/products/wandb/weave/guides/tracking/trace-agents)
87. [How OpenTelemetry Traces LLM Calls, Agent Reasoning, and MCP Tools](https://greptime.com/blogs/2026-05-09-opentelemetry-genai-semantic-conventions)
88. [The state of the OpenTelemetry GenAI semantic conventions (July 2026) · John Hodge](https://john-hodge.com/blog/opentelemetry-genai-semantic-conventions/)
89. [OpenTelemetry GenAI Semantic Conventions: 0 of 63 Are Stable](https://particula.tech/blog/opentelemetry-genai-semantic-conventions-stable)
90. [AI Agent Observability with OpenTelemetry: From Dev to Production in 2026](https://baeseokjae.github.io/posts/ai-agent-observability-opentelemetry-2026/)
91. [OpenInference Java - Phoenix](https://arize.com/docs/phoenix/sdk-api-reference/openinference-sdk/openinference-java)
92. [SWE-agent/docs/usage/trajectories.md at main · SWE-agent/SWE-agent · GitHub](https://github.com/SWE-agent/SWE-agent/blob/main/docs/usage/trajectories.md)
93. [Setting Up LLM Observability Pipelines in 2026](https://mlflow.org/articles/setting-up-llm-observability-pipelines-in-2026/)
94. [OpenTelemetry GenAI Semantic Conventions: 2026 Status Guide](https://sentryml.com/posts/opentelemetry-genai-semantic-conventions-instrumenting-llm-apps/)
