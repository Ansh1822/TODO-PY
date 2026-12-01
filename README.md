# Desklist — Python Full-Stack To-Do App

A calm, persistent to-do application built with **FastAPI**, **Pydantic v2**, **SQLite** (`sqlite3`), and vanilla web standards — featuring a RESTful JSON API, OpenAPI docs at `/docs`, and an integrated live API Inspector.

## Stack

- **Backend**: FastAPI + Uvicorn with Pydantic request/response schemas and `X-Response-Time` middleware
- **Database**: Python `sqlite3` (WAL mode) stored in `data/todos.db`
- **Frontend**: Vanilla HTML, CSS, and ES Modules (`static/`) with a warm stationery design and a collapsible **API Log** inspector
- **Tests**: `pytest` with FastAPI `TestClient`

## Running Locally

```powershell
.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

Then open `http://127.0.0.1:8000` (and `http://127.0.0.1:8000/docs` for interactive OpenAPI docs).

Run tests:

```powershell
.venv\Scripts\python.exe -m pytest
```
