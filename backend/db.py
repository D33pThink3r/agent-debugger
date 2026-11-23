import os
from pathlib import Path

import psycopg
from psycopg.rows import dict_row

DATABASE_URL = os.getenv("DATABASE_URL")
SCHEMA_FILE = Path(__file__).parent / "schema.sql"


def connect() -> psycopg.Connection:
    """Open a connection whose query results are dicts."""
    if not DATABASE_URL:
        raise RuntimeError("DATABASE_URL is not set")
    return psycopg.connect(DATABASE_URL, row_factory=dict_row, connect_timeout=5)


def create_tables() -> None:
    """Create the tables if they don't exist yet."""
    with connect() as conn:
        conn.execute(SCHEMA_FILE.read_text(encoding="utf-8"))
