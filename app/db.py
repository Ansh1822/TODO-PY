from __future__ import annotations

import os
import sqlite3
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

DEFAULT_DB_PATH = Path(__file__).resolve().parent.parent / "data" / "todos.db"

ALLOWED_PRIORITIES = ("low", "normal", "high")
ALLOWED_CATEGORIES = ("general", "work", "personal", "errands")


def get_db_path() -> str:
    if "DB_PATH" in os.environ:
        return os.environ["DB_PATH"]
    if os.environ.get("VERCEL"):
        return "/tmp/todos.db"
    return str(DEFAULT_DB_PATH)


def connect_db(db_path: str | None = None) -> sqlite3.Connection:
    target = db_path or get_db_path()
    if target != ":memory:":
        Path(target).parent.mkdir(parents=True, exist_ok=True)

    conn = sqlite3.connect(target, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    if target.startswith("/tmp/"):
        conn.execute("PRAGMA journal_mode = DELETE;")
    else:
        conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def init_db(conn: sqlite3.Connection, *, seed: bool = True) -> None:
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS todos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            notes TEXT NOT NULL DEFAULT '',
            completed INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1)),
            priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high')),
            category TEXT NOT NULL DEFAULT 'general' CHECK (category IN ('general', 'work', 'personal', 'errands')),
            due_date TEXT DEFAULT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        """
    )
    conn.commit()

    if seed:
        count = conn.execute("SELECT COUNT(*) FROM todos").fetchone()[0]
        if count == 0:
            seed_initial_todos(conn)


def seed_initial_todos(conn: sqlite3.Connection) -> None:
    today = date.today().isoformat()
    tomorrow = (date.today() + timedelta(days=1)).isoformat()
    now = datetime.now(timezone.utc).isoformat()

    samples = [
        (
            "Review pull request for auth token refresh",
            "Check edge case when refresh token expires mid-session.",
            0,
            "high",
            "work",
            today,
        ),
        (
            "Pick up espresso beans on the way home",
            "Light roast from the corner roaster, whole bean.",
            0,
            "normal",
            "errands",
            today,
        ),
        (
            "Reply to Sam about Saturday dinner",
            "",
            1,
            "low",
            "personal",
            None,
        ),
        (
            "Outline Q1 API versioning notes",
            "Draft deprecation timeline and migration examples.",
            0,
            "normal",
            "work",
            tomorrow,
        ),
    ]

    conn.executemany(
        """
        INSERT INTO todos (title, notes, completed, priority, category, due_date, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        [(t, n, c, p, cat, d, now, now) for (t, n, c, p, cat, d) in samples],
    )
    conn.commit()


def serialize_todo(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "title": row["title"],
        "notes": row["notes"],
        "completed": bool(row["completed"]),
        "priority": row["priority"],
        "category": row["category"],
        "dueDate": row["due_date"],
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
    }


def get_counts(conn: sqlite3.Connection) -> dict[str, int]:
    row = conn.execute(
        """
        SELECT
            COUNT(*) AS total,
            COALESCE(SUM(CASE WHEN completed = 0 THEN 1 ELSE 0 END), 0) AS active,
            COALESCE(SUM(CASE WHEN completed = 1 THEN 1 ELSE 0 END), 0) AS completed
        FROM todos
        """
    ).fetchone()
    return {
        "total": int(row["total"]),
        "active": int(row["active"]),
        "completed": int(row["completed"]),
    }
