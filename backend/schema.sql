CREATE TABLE IF NOT EXISTS runs (
    id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    instance_id TEXT    NOT NULL,
    model_name  TEXT    NOT NULL,
    target      BOOLEAN NOT NULL,  -- true = solved run, false = failed run
    exit_status TEXT,
    imported_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- For databases created before imported_at was added.
ALTER TABLE runs ADD COLUMN IF NOT EXISTS imported_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS aens (
    id       INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    run_id   INTEGER NOT NULL REFERENCES runs (id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    kind     TEXT    NOT NULL,
    text     TEXT    NOT NULL,
    command  TEXT,
    output   TEXT,
    UNIQUE (run_id, position)
);
