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
