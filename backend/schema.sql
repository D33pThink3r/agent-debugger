CREATE TABLE IF NOT EXISTS runs (
    id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nebius_row  INTEGER UNIQUE,    -- the dataset row it came from; one stored run per row
    instance_id TEXT    NOT NULL,  -- the task's name, e.g. django__django-11099
    task        TEXT    NOT NULL,  -- the issue text the agent was given
    model_name  TEXT    NOT NULL,
    solved      BOOLEAN NOT NULL,  -- true = solved run, false = failed run
    exit_status TEXT,
    imported_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS steps (
    id       INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    run_id   INTEGER NOT NULL REFERENCES runs (id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    kind     TEXT    NOT NULL,
    text     TEXT    NOT NULL,
    command  TEXT,
    output   TEXT,
    UNIQUE (run_id, position)
);

-- Failure flags (#22): a detector's finding on a run, with its evidence and the user's
-- verdict. One row per finding: running the detectors again finds the same flag, which
-- keeps its verdict. The summary isn't part of what identifies a flag, so its wording can
-- change without bringing old flags back as new ones.
CREATE TABLE IF NOT EXISTS flags (
    id             INTEGER   GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    run_id         INTEGER   NOT NULL REFERENCES runs (id) ON DELETE CASCADE,
    detector       TEXT      NOT NULL,  -- which detector raised it, e.g. error_streak
    step_positions INTEGER[] NOT NULL,  -- its evidence: steps.position (from 0), in order
    summary        TEXT      NOT NULL,  -- what looks wrong, in one sentence
    -- The user's verdict: null until they confirm or reject the flag.
    verdict        TEXT      CHECK (verdict IN ('confirmed', 'rejected')),
    -- When the verdict was last set or cleared, and when a detector first found the flag:
    -- not shown, but kept for measuring the detectors against the verdicts later.
    verdict_at     TIMESTAMPTZ,
    found_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (run_id, detector, step_positions)
);

CREATE TABLE IF NOT EXISTS sessions (
    token_hash BYTEA   PRIMARY KEY,  -- SHA-256 of the cookie's token; the token is never stored
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen  TIMESTAMPTZ NOT NULL DEFAULT now(),  -- for the idle timeout
    expires_at TIMESTAMPTZ NOT NULL                 -- the absolute timeout
);

-- Columns added after the first deploy. The deployed database keeps its data, so a new
-- column is only ever added, never by changing the CREATE TABLE above.
-- The SWE-chat session a run came from; one stored run per session.
ALTER TABLE runs ADD COLUMN IF NOT EXISTS swe_chat_session TEXT;
-- Not UNIQUE inline above: some PostgreSQL versions add another unique index on every run
-- of that line, even when the column exists. The name is the one PostgreSQL gave the
-- inline constraint, so a database that already has it is left alone.
CREATE UNIQUE INDEX IF NOT EXISTS runs_swe_chat_session_key ON runs (swe_chat_session);
-- For a Claude Code transcript (.jsonl) uploaded as a run: its session id, or the file's
-- name if no line names one (as its instance_id); null for every other run. Not unique: the
-- same transcript can be uploaded again, as a run file can.
ALTER TABLE runs ADD COLUMN IF NOT EXISTS claude_code_session TEXT;
-- The source's own score for the run, such as SWE-chat's session_success; null if none.
ALTER TABLE runs ADD COLUMN IF NOT EXISTS score DOUBLE PRECISION;
-- Whether the source marked the step's result as an error; null if it doesn't say.
ALTER TABLE steps ADD COLUMN IF NOT EXISTS is_error BOOLEAN;
-- The run's outcome (A1), from nebius: the final patch it submitted (generated_patch), the
-- evaluation log of the hidden tests run after it ended (eval_logs), whether Hugging Face
-- cut either short, and when they were fetched. outcome_fetched_at is null for a dataset run
-- imported before these columns existed: POST /api/runs/{id}/refresh-outcome fetches them.
ALTER TABLE runs ADD COLUMN IF NOT EXISTS generated_patch TEXT;
ALTER TABLE runs ADD COLUMN IF NOT EXISTS eval_logs TEXT;
ALTER TABLE runs ADD COLUMN IF NOT EXISTS generated_patch_truncated BOOLEAN;
ALTER TABLE runs ADD COLUMN IF NOT EXISTS eval_logs_truncated BOOLEAN;
ALTER TABLE runs ADD COLUMN IF NOT EXISTS outcome_fetched_at TIMESTAMPTZ;

-- The reference fix of each task a run was opened for (A3), from nebius/SWE-bench-extra,
-- by the task's instance_id: one row per task, fetched once. found is false when the
-- dataset has no row for the task; its other columns are then null. reference_patch is the
-- task's correct fix (the dataset's patch), test_patch the tests the evaluator adds, and
-- fail_to_pass and pass_to_pass the target and kept tests (JSON lists of test ids;
-- pass_to_pass is null when Hugging Face cut it short).
CREATE TABLE IF NOT EXISTS tasks (
    instance_id     TEXT        PRIMARY KEY,
    found           BOOLEAN     NOT NULL,
    reference_patch TEXT,
    test_patch      TEXT,
    fail_to_pass    JSONB,
    pass_to_pass    JSONB,
    fetched_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A run's phases (#58), found by the Swiss AI model (phases.py) in a phase search: one row
-- per run. A new phase search replaces the row's state, but keeps phases until it finishes.
-- status is running while the model answers. answer_state is reading while the model reads
-- the run and reasons (nothing written yet), then writing once its answer text arrives.
-- progress is the highest first_step its answer has reached so far, and starts again at 0
-- when an attempt is retried. phases is the checked JSON list of the last phase search that
-- finished; error the plain-language reason and error_status the HTTP status (429, 502, 503,
-- 504) when failed. started_at tells a phase search's own updates from a newer one's.
CREATE TABLE IF NOT EXISTS phases (
    run_id       INTEGER     PRIMARY KEY REFERENCES runs (id) ON DELETE CASCADE,
    status       TEXT        NOT NULL CHECK (status IN ('running', 'done', 'failed')),
    answer_state TEXT        CHECK (answer_state IN ('reading', 'writing')),
    progress     INTEGER     NOT NULL DEFAULT 0,
    phases       JSONB,
    model        TEXT        NOT NULL,
    error        TEXT,
    error_status INTEGER,
    started_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at  TIMESTAMPTZ
);

-- A run's analysis (#61), made by the Swiss AI model (analysis.py) on request: one row per
-- run, like the phases table. A new analysis replaces the row's state, but keeps the last
-- analysis until it finishes. progress is how many claims the answer has written so far, and
-- starts again at 0 when an attempt is retried. analysis is the checked JSON object of the
-- last analysis that finished.
CREATE TABLE IF NOT EXISTS analyses (
    run_id       INTEGER     PRIMARY KEY REFERENCES runs (id) ON DELETE CASCADE,
    status       TEXT        NOT NULL CHECK (status IN ('running', 'done', 'failed')),
    answer_state TEXT        CHECK (answer_state IN ('reading', 'writing')),
    progress     INTEGER     NOT NULL DEFAULT 0,
    analysis     JSONB,
    model        TEXT        NOT NULL,
    error        TEXT,
    error_status INTEGER,
    started_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at  TIMESTAMPTZ
);

-- A step's hint (#65, "Where should I look"), made by the Swiss AI model (hints.py) on request:
-- one row per step, keyed by the run and the step's position. hint is the checked JSON object
-- (why, look, line), set only when status is done: a hint is asked for once, and only a failed
-- ask starts again, with no hint. A finished phase search deletes the run's hints, since they
-- were made from the phases it replaces. error and error_status are set when the ask failed,
-- as in the phases table.
CREATE TABLE IF NOT EXISTS step_hints (
    run_id       INTEGER     NOT NULL REFERENCES runs (id) ON DELETE CASCADE,
    position     INTEGER     NOT NULL,
    status       TEXT        NOT NULL CHECK (status IN ('running', 'done', 'failed')),
    hint         JSONB,
    model        TEXT        NOT NULL,
    error        TEXT,
    error_status INTEGER,
    started_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at  TIMESTAMPTZ,
    PRIMARY KEY (run_id, position)
);
