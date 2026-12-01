from __future__ import annotations

import sqlite3
import time
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response, status
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from app.db import (
    ALLOWED_CATEGORIES,
    ALLOWED_PRIORITIES,
    connect_db,
    get_counts,
    init_db,
    serialize_todo,
)
from app.schemas import (
    ClearCompletedResponse,
    HealthResponse,
    TodoCreate,
    TodoItemResponse,
    TodoListResponse,
    TodoUpdate,
)

STATIC_DIR = Path(__file__).resolve().parent.parent / "static"


def create_app(db_path: str | None = None, *, seed: bool = True) -> FastAPI:
    @asynccontextmanager
    async def lifespan(application: FastAPI):
        conn = connect_db(db_path)
        init_db(conn, seed=seed)
        application.state.db = conn
        try:
            yield
        finally:
            conn.close()

    app = FastAPI(
        title="Desklist API",
        version="1.0.0",
        description="RESTful JSON API for Desklist powered by FastAPI and SQLite.",
        lifespan=lifespan,
    )

    @app.middleware("http")
    async def add_response_timing_and_headers(request: Request, call_next):
        started = time.perf_counter()
        response = await call_next(request)
        elapsed_ms = (time.perf_counter() - started) * 1000
        response.headers["X-Response-Time"] = f"{elapsed_ms:.1f}ms"
        response.headers["X-Content-Type-Options"] = "nosniff"
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        return response

    @app.exception_handler(HTTPException)
    async def http_exception_handler(_request: Request, exc: HTTPException):
        return JSONResponse(
            status_code=exc.status_code,
            content={"error": str(exc.detail)},
        )

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(_request: Request, exc: RequestValidationError):
        first_err = exc.errors()[0] if exc.errors() else {}
        message = first_err.get("msg", "Invalid request payload.")
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content={"error": message, "details": jsonable_encoder(exc.errors())},
        )

    def get_db(request: Request) -> sqlite3.Connection:
        if not hasattr(request.app.state, "db") or request.app.state.db is None:
            conn = connect_db(db_path)
            init_db(conn, seed=seed)
            request.app.state.db = conn
        return request.app.state.db

    @app.get("/api/health", response_model=HealthResponse, tags=["System"])
    def health_check(db: sqlite3.Connection = Depends(get_db)):
        count = db.execute("SELECT COUNT(*) FROM todos").fetchone()[0]
        return {
            "status": "ok",
            "framework": "fastapi",
            "database": "sqlite",
            "todoCount": int(count),
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }

    @app.get("/api/todos", response_model=TodoListResponse, tags=["Todos"])
    def list_todos(
        status_filter: Literal["all", "active", "completed"] = Query(default="all", alias="status"),
        category: str = Query(default="all"),
        priority: str = Query(default="all"),
        q: str = Query(default=""),
        db: sqlite3.Connection = Depends(get_db),
    ):
        clauses: list[str] = []
        params: list[object] = []

        if status_filter == "active":
            clauses.append("completed = 0")
        elif status_filter == "completed":
            clauses.append("completed = 1")

        if category != "all":
            if category not in ALLOWED_CATEGORIES:
                raise HTTPException(status_code=400, detail=f"Invalid category filter: {category}")
            clauses.append("category = ?")
            params.append(category)

        if priority != "all":
            if priority not in ALLOWED_PRIORITIES:
                raise HTTPException(status_code=400, detail=f"Invalid priority filter: {priority}")
            clauses.append("priority = ?")
            params.append(priority)

        search = q.strip()
        if search:
            clauses.append("(LOWER(title) LIKE ? OR LOWER(notes) LIKE ?)")
            pattern = f"%{search.lower()}%"
            params.extend([pattern, pattern])

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        rows = db.execute(
            f"""
            SELECT * FROM todos
            {where_sql}
            ORDER BY
                completed ASC,
                CASE priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END ASC,
                CASE WHEN due_date IS NULL THEN 1 ELSE 0 END ASC,
                due_date ASC,
                id DESC
            """,
            params,
        ).fetchall()

        return {
            "todos": [serialize_todo(row) for row in rows],
            "counts": get_counts(db),
        }

    @app.post(
        "/api/todos",
        response_model=TodoItemResponse,
        status_code=status.HTTP_201_CREATED,
        tags=["Todos"],
    )
    def create_todo(payload: TodoCreate, db: sqlite3.Connection = Depends(get_db)):
        now = datetime.now(timezone.utc).isoformat()
        due_str = payload.dueDate.isoformat() if payload.dueDate else None

        cursor = db.execute(
            """
            INSERT INTO todos (title, notes, completed, priority, category, due_date, created_at, updated_at)
            VALUES (?, ?, 0, ?, ?, ?, ?, ?)
            """,
            (
                payload.title,
                payload.notes,
                payload.priority,
                payload.category,
                due_str,
                now,
                now,
            ),
        )
        db.commit()
        created = db.execute("SELECT * FROM todos WHERE id = ?", (cursor.lastrowid,)).fetchone()
        return {"todo": serialize_todo(created)}

    @app.post("/api/todos/clear-completed", response_model=ClearCompletedResponse, tags=["Todos"])
    def clear_completed(db: sqlite3.Connection = Depends(get_db)):
        cursor = db.execute("DELETE FROM todos WHERE completed = 1")
        db.commit()
        return {
            "deleted": int(cursor.rowcount),
            "counts": get_counts(db),
        }

    @app.get("/api/todos/{todo_id}", response_model=TodoItemResponse, tags=["Todos"])
    def get_todo(todo_id: int, db: sqlite3.Connection = Depends(get_db)):
        if todo_id <= 0:
            raise HTTPException(status_code=400, detail="Todo id must be a positive integer.")
        row = db.execute("SELECT * FROM todos WHERE id = ?", (todo_id,)).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail=f"Todo #{todo_id} not found.")
        return {"todo": serialize_todo(row)}

    @app.patch("/api/todos/{todo_id}", response_model=TodoItemResponse, tags=["Todos"])
    def update_todo(todo_id: int, payload: TodoUpdate, db: sqlite3.Connection = Depends(get_db)):
        if todo_id <= 0:
            raise HTTPException(status_code=400, detail="Todo id must be a positive integer.")
        existing = db.execute("SELECT * FROM todos WHERE id = ?", (todo_id,)).fetchone()
        if existing is None:
            raise HTTPException(status_code=404, detail=f"Todo #{todo_id} not found.")

        data = payload.model_dump(exclude_unset=True)
        if not data:
            raise HTTPException(status_code=400, detail="No valid fields provided for update.")

        updates: dict[str, object] = {}
        if "title" in data:
            updates["title"] = data["title"]
        if "notes" in data:
            updates["notes"] = data["notes"]
        if "completed" in data:
            updates["completed"] = 1 if data["completed"] else 0
        if "priority" in data:
            updates["priority"] = data["priority"]
        if "category" in data:
            updates["category"] = data["category"]
        if "dueDate" in data:
            updates["due_date"] = data["dueDate"].isoformat() if data["dueDate"] else None

        updates["updated_at"] = datetime.now(timezone.utc).isoformat()
        set_sql = ", ".join(f"{col} = ?" for col in updates)
        db.execute(
            f"UPDATE todos SET {set_sql} WHERE id = ?",
            [*updates.values(), todo_id],
        )
        db.commit()

        updated = db.execute("SELECT * FROM todos WHERE id = ?", (todo_id,)).fetchone()
        return {"todo": serialize_todo(updated)}

    @app.delete(
        "/api/todos/{todo_id}",
        status_code=status.HTTP_204_NO_CONTENT,
        tags=["Todos"],
    )
    def delete_todo(todo_id: int, db: sqlite3.Connection = Depends(get_db)):
        if todo_id <= 0:
            raise HTTPException(status_code=400, detail="Todo id must be a positive integer.")
        cursor = db.execute("DELETE FROM todos WHERE id = ?", (todo_id,))
        db.commit()
        if cursor.rowcount == 0:
            raise HTTPException(status_code=404, detail=f"Todo #{todo_id} not found.")
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    @app.get("/", include_in_schema=False)
    def serve_index():
        return FileResponse(STATIC_DIR / "index.html")

    app.mount("/", StaticFiles(directory=STATIC_DIR), name="static")
    return app


app = create_app()
