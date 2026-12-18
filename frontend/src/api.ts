export type StepKind = "edit" | "function_call" | "command" | "message";

export type StepResult = "success" | "error" | "unknown";

export interface Step {
  position: number;
  kind: StepKind;
  text: string;
  command: string | null;
  output: string | null;
  stderr?: string | null; // only from sources that record it (#31); nebius doesn't
  duration_ms?: number | null;
  exit_code?: number | null;
  result?: StepResult | null;
}

export interface Run {
  id: number;
  instance_id: string;
  task: string; // the user input: the issue text the agent was given
  model_name: string;
  solved: boolean;
  exit_status: string | null;
  imported_at: string; // ISO 8601 with time zone
  steps: Step[];
}

// Where a stored run came from, as backend/main.py get_source says: a dataset, an uploaded
// Claude Code transcript (.jsonl), or an uploaded run file.
export type RunSource = "nebius" | "swe-chat" | "claude-code" | "file";

// One row of the run library: a run without its task text and steps.
export type RunSummary = Pick<
  Run,
  "id" | "instance_id" | "solved" | "imported_at"
> & {
  task_title: string | null; // getTaskSummary's line, from the backend; null if there is none
  step_count: number;
  source: RunSource;
  score: number | null; // SWE-chat's session score; null for other sources and unscored sessions
};

// One run of the nebius dataset, as the import popup lists it.
export type DatasetRun = Pick<
  RunSummary,
  "instance_id" | "task_title" | "solved"
> & {
  row: number; // the dataset row, counted from 0
  run_id: number | null; // the stored run if this row was imported, else null
};

export interface DatasetPage {
  total: number; // how many runs the dataset has
  runs: DatasetRun[];
}

// One SWE-chat session, as the import popup lists it. SWE-chat has no task title, so the
// list shows the repo, date, tool calls and score instead.
export interface SweChatSession {
  row: number; // the dataset row, counted from 0
  session_id: string;
  repo: string | null;
  created_at: string | null; // ISO 8601, as the dataset writes it
  agent: string; // the coding agent that ran the session
  tool_call_count: number | null;
  score: number | null; // the dataset's session_success; null if it has none
  solved: boolean; // the score is high enough (SOLVED_SCORE in backend/swe_chat.py)
  // Always true in the list, which holds only the sessions that can be imported.
  importable: boolean;
  why_not_importable: string | null; // the backend's reason, for the person; null if importable
  run_id: number | null; // the stored run if this session was imported, else null
}

// The sessions that can be imported among the dataset rows a page read, which can be none.
// How many there are in all isn't known until the last page.
export interface SweChatPage {
  sessions: SweChatSession[];
  next_cursor: number | null; // the dataset row the next page starts at; null after the last
}

// What happened to one uploaded file: either its run was imported, with the new run's id, or
// it wasn't, and error says why. retry: the database couldn't be reached, so sending the file
// again may work. The backend also sends the file's name, which the popup doesn't need.
export type UploadResult =
  | { id: number; error: null; retry: false }
  | { id: null; error: string; retry: boolean };

// The most files one upload request may hold. Keep in sync with MAX_UPLOAD_FILES in
// backend/main.py.
export const MAX_UPLOAD_FILES = 20;

// The backend answered with an error (STATUS below names the ones the frontend tells apart).
// A backend that can't be reached throws a TypeError instead.
// detail: the backend's own words for what went wrong, when it sent them as a string.
export class ApiError extends Error {
  readonly status: number;
  readonly detail: string | null;

  constructor(status: number, detail: string | null = null) {
    super(`Request failed with status ${status}`);
    this.status = status;
    this.detail = detail;
  }
}

// The status codes the frontend tells apart, as backend/main.py sends them.
const STATUS = {
  notLoggedIn: 401, // a change from a browser that isn't logged in (require_login)
  notFound: 404, // no run with this id
  invalid: 422, // an id the backend doesn't accept, or a SWE-chat session it can't import
  huggingFace: 502, // Hugging Face couldn't be reached or sent something unexpected
} as const;

function hasStatus(error: unknown, ...statuses: number[]): boolean {
  return error instanceof ApiError && statuses.includes(error.status);
}

// The backend refused a change because this browser isn't logged in, or its login ended.
export function isNotLoggedIn(error: unknown): boolean {
  return hasStatus(error, STATUS.notLoggedIn);
}

// The backend has no run with the asked id: it doesn't exist, or isn't a valid id.
export function isMissingRun(error: unknown): boolean {
  return hasStatus(error, STATUS.notFound, STATUS.invalid);
}

// The backend works, but Hugging Face didn't send what it needed.
export function isHuggingFaceError(error: unknown): boolean {
  return hasStatus(error, STATUS.huggingFace);
}

// The backend refused the request as it was asked, such as a session it can't import.
export function isInvalidRequest(error: unknown): boolean {
  return hasStatus(error, STATUS.invalid);
}

// The run has no reference fix, so it can't be analysed (GET or POST /api/runs/{id}/analysis).
export function isNoReference(error: unknown): boolean {
  return hasStatus(error, STATUS.notFound);
}

// The backend's own words for an error, if it sent them.
export function errorDetail(error: unknown): string | null {
  return error instanceof ApiError ? error.detail : null;
}

// FastAPI sends {"detail": "..."} with an error; a validation error's detail is a list,
// which isn't for people, so only a string is kept.
async function readDetail(response: Response): Promise<string | null> {
  try {
    const body: unknown = await response.json();
    if (typeof body === "object" && body !== null && "detail" in body) {
      return typeof body.detail === "string" ? body.detail : null;
    }
  } catch {
    // No JSON body: nothing to add.
  }
  return null;
}

const API_URL = import.meta.env.DEV
  ? `http://localhost:${import.meta.env.VITE_BACKEND_PORT || "8000"}`
  : `https://be.${window.location.hostname}`;

const LOGIN_PATH = "/auth/login";

// Called on every 401 but a refused login key: the login session ended, so whoever keeps
// the login state (loginStore.ts) hears it from one place, for every request that changes
// data.
let onNotLoggedIn = () => {};
export function whenNotLoggedIn(callback: () => void): void {
  onNotLoggedIn = callback;
}

// credentials: "include" sends the login session's cookie with every request, although the
// backend is on another origin (be.<host>), and keeps the cookie that logging in sets.
async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    credentials: "include",
  });
  if (!response.ok) {
    if (response.status === STATUS.notLoggedIn && path !== LOGIN_PATH) {
      onNotLoggedIn();
    }
    throw new ApiError(response.status, await readDetail(response));
  }
  // 204 No Content (logging in and out) has no body to read.
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

// Whether this browser is logged in. Being logged out is an answer, not an error.
export async function getLoggedIn(): Promise<boolean> {
  const result = await request<{ logged_in: boolean }>("/auth/me");
  return result.logged_in;
}

// Log in with the shared demo login key. A wrong key is an ApiError with isNotLoggedIn.
export function logIn(key: string): Promise<void> {
  return request<void>(LOGIN_PATH, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key }),
  });
}

export function logOut(): Promise<void> {
  return request<void>("/auth/logout", { method: "POST" });
}

export async function importNebiusRun(row: number): Promise<number> {
  const result = await request<{ id: number }>(
    `/api/runs/import/nebius/${row}`,
    { method: "POST" },
  );
  return result.id;
}

// Newest first. An empty list means nothing has been imported yet.
export function listRuns(): Promise<RunSummary[]> {
  return request<RunSummary[]>("/api/runs");
}

export function getRun(id: number): Promise<Run> {
  return request<Run>(`/api/runs/${id}`);
}

export interface OutcomeSummary {
  start_step?: number | null; // zero-based position of the recommended step
  start_reason?: string | null;
  // The rule that matched (backend/summary.py), or null when none is certain.
  category?: SummaryCategory | null;
  headline?: string | null;
  evidence?: EvidenceLine[];
}

export type SummaryCategory =
  | "solved"
  | "no_code_change"
  | "other_files"
  | "other_region"
  | "kept_test_broke"
  | "target_test_failing";

// One line of the outcome summary's evidence: what it cites, each part optional.
export interface EvidenceLine {
  text: string;
  steps: number[]; // positions, from 0
  hunk: { path: string; index: number } | null; // a hunk of the final patch
  test: string | null; // a hidden test's id
}

// An applied edit whose new lines match a hunk (backend/matching.py), latest first in each
// group: exact, then partial, then other_applied.
export interface MatchingEdit {
  position: number;
  match: "exact" | "partial" | "other_applied";
  reason: string;
}

// An edit on a hunk's file not known to be applied, in step order.
export interface RejectedAttempt {
  position: number;
  result: "rejected" | "outcome_unknown";
}

// The task's reference fix (backend/reference.py describe_reference). files is null, with
// unparsed true, when it can't be read as a diff.
export interface ReferenceFix {
  found: boolean;
  files: (PatchFile & { ignored: boolean })[] | null;
  unparsed?: boolean;
  target_tests: string[];
  kept_tests_count: number | null; // null: the kept tests are unknown
  target_results: Record<"passed" | "failed" | "not_reported", string[]>;
  kept_failed: string[];
}

// Where each non-scratch file is against the reference fix (matching.compare_with_reference).
export interface ReferenceComparison {
  files: {
    path: string;
    in_final_patch: boolean;
    in_reference: boolean;
    overlaps: boolean;
    distance_lines: number | null;
  }[];
}

export type ArtifactName = "eval_log" | "final_patch";
// What GET /api/runs/{id}/artifacts/{name} reads: a run's artifacts, and its task's
// reference fix.
export type ReadableArtifact = ArtifactName | "reference_patch";
export interface ArtifactInfo {
  status: "present" | "truncated" | "empty" | "missing" | "not_fetched";
  chars: number | null;
}

export interface Evaluation {
  parsed: boolean;
  complete: boolean;
  counts_from_summary: boolean;
  counts: Record<"failed" | "passed" | "errors" | "skipped", number> | null;
  tests: {
    id: string;
    status: "PASSED" | "FAILED" | "ERROR" | "SKIPPED" | "XFAIL" | "XPASS";
    log_line: number;
  }[];
}

export interface PatchFile {
  path: string;
  scratch: boolean;
  hunks: {
    index: number;
    old_start: number;
    new_start: number;
    text: string;
    // On a non-scratch file's hunks; null on a scratch file's.
    matching_edits?: MatchingEdit[] | null;
    rejected_attempts?: RejectedAttempt[] | null;
  }[];
}

export interface RunOutcome {
  run_id: number;
  source: RunSource;
  judgement: {
    solved: boolean;
    score: number | null;
    basis: "hidden_tests" | "ai_score" | "none"; // "none": a Claude Code transcript
  };
  exit_status: string | null;
  artifacts: Record<ArtifactName, ArtifactInfo>;
  evaluation: Evaluation | null;
  patch: { files: PatchFile[] | null; unparsed?: boolean } | null;
  summary?: OutcomeSummary | null;
  // null for SWE-chat runs, and while Hugging Face can't be reached.
  reference?: ReferenceFix | null;
  reference_comparison?: ReferenceComparison | null;
}

export function getRunOutcome(id: number): Promise<RunOutcome> {
  return request(`/api/runs/${id}/outcome`);
}

// How the two steps of a pair compare, by their step labels (backend/align.py).
export type PairMatch = "same" | "different" | "only_a" | "only_b";

// One row of a comparison: a step of run A and one of run B (their positions), or only one.
export interface StepPair {
  a: number | null;
  b: number | null;
  label_a: string | null;
  label_b: string | null;
  match: PairMatch;
}

export interface Comparison {
  pairs: StepPair[];
  first_divergence: number | null; // the index in pairs of the first that isn't "same"
}

// Runs a and b aligned by their steps' step labels (#19). Both must be runs of one task.
export function compareRuns(a: number, b: number): Promise<Comparison> {
  const query = new URLSearchParams({ a: String(a), b: String(b) });
  return request<Comparison>(`/api/runs/compare?${query}`);
}

// One row of the phase comparison (#63): a phase of run A and one of run B (their indexes in
// phases_a and phases_b, from 0), or only one.
export interface PhasePair {
  a: number | null;
  b: number | null;
  match: PairMatch;
}

// Runs a and b aligned by their phases (GET /api/runs/compare/phases, #63). The phases come
// with the pairs, so the pairs always point into the phases they were made from.
export interface PhaseComparison {
  phases_a: Phase[] | null; // null when run a's phases were never found
  phases_b: Phase[] | null;
  pairs: PhasePair[] | null; // null when either run has no phases
  first_divergence: number | null; // the index in pairs of the first that isn't "same"
}

// Runs a and b aligned by their phases (#63). Both must be runs of one task. No AI model is
// asked: the phases already found are compared.
export function comparePhases(a: number, b: number): Promise<PhaseComparison> {
  const query = new URLSearchParams({ a: String(a), b: String(b) });
  return request<PhaseComparison>(`/api/runs/compare/phases?${query}`);
}

export async function importSweChatSession(row: number): Promise<number> {
  const result = await request<{ id: number }>(
    `/api/runs/import/swe-chat/${row}`,
    { method: "POST" },
  );
  return result.id;
}

function pageParams(offset: number, limit: number): URLSearchParams {
  return new URLSearchParams({ offset: String(offset), limit: String(limit) });
}

// One page of the nebius dataset's runs, from row `offset` on.
export function listDatasetRuns(
  offset: number,
  limit: number,
): Promise<DatasetPage> {
  return request<DatasetPage>(
    `/api/datasets/nebius/runs?${pageParams(offset, limit)}`,
  );
}

// One page of the SWE-chat sessions that can be imported, from dataset row `cursor` on: the
// first page's cursor is 0, each later one the page before's next_cursor.
export function listSweChatSessions(cursor: number): Promise<SweChatPage> {
  const params = new URLSearchParams({ cursor: String(cursor) });
  return request<SweChatPage>(`/api/datasets/swe-chat/sessions?${params}`);
}

// Up to MAX_UPLOAD_FILES run files in one request, with one result per file, in their order.
export function importRunFiles(files: File[]): Promise<UploadResult[]> {
  const body = new FormData();
  for (const file of files) body.append("files", file);
  return request<UploadResult[]>("/api/runs/import/files", {
    method: "POST",
    body,
  });
}

// A failure flag (#22): a detector's finding on a run, with its evidence and the user's
// verdict, as GET /api/runs/{id}/flags lists it.
export type FlagVerdict = "confirmed" | "rejected";

export interface Flag {
  id: number;
  detector: string; // the detector's fixed id, such as "rejected_edits"
  step_positions: number[]; // the evidence steps' positions (Step.position, from 0)
  summary: string; // what looks wrong, in one sentence
  verdict: FlagVerdict | null; // null until the user confirms or rejects it
}

// The backend runs the detectors on every call, so a run imported before a detector
// existed still gets its flags. Reading needs no login.
export function listFlags(runId: number): Promise<Flag[]> {
  return request<Flag[]>(`/api/runs/${runId}/flags`);
}

// Confirm or reject a flag, or clear its verdict with null (undo). Needs a login: a 401 is
// isNotLoggedIn. Answers the flag as stored.
export function setFlagVerdict(
  flagId: number,
  verdict: FlagVerdict | null,
): Promise<Flag> {
  return request<Flag>(`/api/flags/${flagId}/verdict`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ verdict }),
  });
}

// The kind of work a phase does, as the AI model names it (KINDS in backend/phases.py).
export type PhaseKind =
  | "explore"
  | "reproduce"
  | "change"
  | "verify"
  | "wrap_up"
  | "other"
  | "unclear";

// A stretch of consecutive steps that together do one kind of work.
export interface Phase {
  kind: PhaseKind;
  // Step numbers count from 1 and equal the AEN index (AEN 0 is the task).
  first_step: number;
  last_step: number;
  summary: string; // what the phase did, in a sentence
  files: string[]; // the files the phase touched
  // The AI model's one sentence on why this phase may be where the run went wrong, or null.
  concern: string | null;
  returns_to: number | null; // a phase index from 0: the earlier phase this one goes back to
  // True when this return is a loop: nothing useful changed since the phase it returns to, so the
  // agent goes in circles.
  loop: boolean;
  loop_reason: string | null; // why it looks like a loop; null if loop is false
}

// A return from one phase to an earlier one. phase and returns_to are phase indexes from 0.
export interface PhaseReturn {
  phase: number; // the phase index, from 0, that goes back
  returns_to: number; // the earlier phase index, from 0, it goes back to
  loop: boolean;
  loop_reason: string | null;
}

// The state of a phase search: none has run yet (null), it is running, it is done, or it failed.
export type PhaseSearchStatus = "running" | "done" | "failed";

// The phases of a run and the state of its search (GET and POST /api/runs/{id}/phases).
export interface RunPhases {
  status: PhaseSearchStatus | null; // null when no phase search has run for this run
  // null unless running: reading (the model has written nothing yet) or writing (its answer has
  // reached step progress).
  answer_state: "reading" | "writing" | null;
  progress: number; // the highest step the answer has reached while writing
  step_count: number; // how many steps the run has
  model: string | null; // the model that ran the search
  error: string | null; // what went wrong, when the search failed
  error_status: number | null; // the HTTP status behind the error, when there is one
  started_at: string | null; // ISO 8601 with time zone
  finished_at: string | null; // ISO 8601 with time zone
  // The last phases found, whatever the status, so a rerun or a failed rerun still has them;
  // null if none were ever found. In step order.
  phases: Phase[] | null;
  // Computed from phases; null when phases is null. A cluster is a phase with every phase that
  // returns to it, as phase indexes from 0, sorted, ordered by their first phase.
  clusters: number[][] | null;
  // Computed from phases; null when phases is null.
  returns: PhaseReturn[] | null;
  loops: PhaseReturn[] | null;
}

// The phases of a run and the state of its search. Reading needs no login.
export function getRunPhases(id: number): Promise<RunPhases> {
  return request<RunPhases>(`/api/runs/${id}/phases`);
}

// Start a phase search for a run. Needs a login: a 401 is isNotLoggedIn. Answers 202 when a
// search starts, and 200 with the running one if one already runs. 503 means Swiss AI isn't
// configured.
export function startRunPhases(id: number): Promise<RunPhases> {
  return request<RunPhases>(`/api/runs/${id}/phases`, { method: "POST" });
}

// The AI's answer for one step (#65, GLOSSARY: Where-to-look hint): why the agent ran the
// command, and which line of its output to read.
export interface StepHint {
  why: string; // one sentence
  look: string; // one sentence that names the line
  line: number; // the line's number in the step's output, from 1 (getKeyLines' lines)
}

// A step's hint and the state of its latest request (GET and POST
// /api/runs/{id}/steps/{position}/hint).
export interface RunStepHint {
  status: "running" | "done" | "failed" | null; // null when the step was never asked about
  model: string | null;
  error: string | null; // what went wrong, when it failed
  error_status: number | null; // the HTTP status behind the error, such as 429
  started_at: string | null; // ISO 8601 with time zone
  finished_at: string | null;
  hint: StepHint | null; // set when done
}

function stepHintPath(runId: number, position: number): string {
  return `/api/runs/${runId}/steps/${position}/hint`;
}

// A step's hint. Reading needs no login.
export function getStepHint(
  runId: number,
  position: number,
): Promise<RunStepHint> {
  return request<RunStepHint>(stepHintPath(runId, position));
}

// Ask the AI where to look in a step's output. Needs a login: a 401 is isNotLoggedIn. Answers
// 202 when it starts, 200 with the state when one already runs or the hint is already done (a
// hint is asked for once). 422 when the step can't be asked about, 503 when Swiss AI isn't
// configured.
export function startStepHint(
  runId: number,
  position: number,
): Promise<RunStepHint> {
  return request<RunStepHint>(stepHintPath(runId, position), {
    method: "POST",
  });
}

// One claim of an analysis: a sentence and the steps it rests on (numbers from 1, sorted).
export interface AnalysisClaim {
  text: string;
  steps: number[];
}

// The AI's reading of why a run ended as it did (#61, GLOSSARY: Analysis).
export interface Analysis {
  off_track_phase: number | null; // phase index from 0 when it was made; null for a solved run
  // The first and last step of that phase, stored with the analysis, so they still hold after
  // the phases are found again. null for a solved run.
  off_track_steps: [number, number] | null;
  conclusion: string;
  claims: AnalysisClaim[];
  differently: string; // what the reference fix did that the run didn't
  dropped_claims: number;
}

// The analysis of a run and the state of its latest request (GET and POST /api/runs/{id}/analysis).
export interface RunAnalysis {
  status: "running" | "done" | "failed" | null; // null when the run was never analysed
  // null unless running: reading (nothing written yet) or writing (progress claims written).
  answer_state: "reading" | "writing" | null;
  progress: number;
  model: string | null;
  error: string | null;
  error_status: number | null;
  started_at: string | null; // ISO 8601 with time zone
  finished_at: string | null;
  analysis: Analysis | null; // the last one found, whatever the status
}

// The analysis of a run. Reading needs no login. A 404 with the detail
// "No reference fix, so no analysis" means the run has nothing to compare with (isNoReference).
export function getRunAnalysis(id: number): Promise<RunAnalysis> {
  return request<RunAnalysis>(`/api/runs/${id}/analysis`);
}

// Start an analysis. Needs a login: a 401 is isNotLoggedIn. Answers 202 when it starts, 200
// with the running one if one already runs. 409 when the run has no phases yet.
export function startRunAnalysis(id: number): Promise<RunAnalysis> {
  return request<RunAnalysis>(`/api/runs/${id}/analysis`, { method: "POST" });
}
