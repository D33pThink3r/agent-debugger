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
-- The source's own score for the run, such as SWE-chat's session_success; null if none.
ALTER TABLE runs ADD COLUMN IF NOT EXISTS score DOUBLE PRECISION;
-- Whether the source marked the step's result as an error; null if it doesn't say.
ALTER TABLE steps ADD COLUMN IF NOT EXISTS is_error BOOLEAN;
