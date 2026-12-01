from fastapi.testclient import TestClient

from app.main import create_app


def make_client(tmp_path):
    db_file = tmp_path / "test_todos.db"
    app = create_app(db_path=str(db_file), seed=False)
    return TestClient(app)


def test_health_endpoint(tmp_path):
    with make_client(tmp_path) as client:
        res = client.get("/api/health")
        assert res.status_code == 200
        body = res.json()
        assert body["status"] == "ok"
        assert body["framework"] == "fastapi"
        assert body["database"] == "sqlite"
        assert "x-response-time" in res.headers


def test_crud_filtering_and_clear_completed(tmp_path):
    with make_client(tmp_path) as client:
        # Create two todos
        res_a = client.post(
            "/api/todos",
            json={
                "title": "Write FastAPI pytest suite",
                "notes": "Cover CRUD and validation",
                "priority": "high",
                "category": "work",
                "dueDate": "2026-12-10",
            },
        )
        assert res_a.status_code == 201
        todo_a = res_a.json()["todo"]
        assert todo_a["title"] == "Write FastAPI pytest suite"
        assert todo_a["completed"] is False
        assert todo_a["priority"] == "high"

        res_b = client.post(
            "/api/todos",
            json={"title": "Buy espresso beans", "priority": "low", "category": "errands"},
        )
        assert res_b.status_code == 201
        todo_b = res_b.json()["todo"]

        # List and filter
        list_all = client.get("/api/todos")
        assert list_all.status_code == 200
        assert list_all.json()["counts"] == {"total": 2, "active": 2, "completed": 0}

        list_work = client.get("/api/todos", params={"category": "work", "q": "pytest"})
        assert list_work.status_code == 200
        assert len(list_work.json()["todos"]) == 1
        assert list_work.json()["todos"][0]["id"] == todo_a["id"]

        # Patch completion and title
        patched = client.patch(
            f"/api/todos/{todo_a['id']}",
            json={"completed": True, "title": "Write FastAPI pytest suite (done)"},
        )
        assert patched.status_code == 200
        assert patched.json()["todo"]["completed"] is True
        assert patched.json()["todo"]["title"] == "Write FastAPI pytest suite (done)"

        # Clear completed
        cleared = client.post("/api/todos/clear-completed")
        assert cleared.status_code == 200
        assert cleared.json()["deleted"] == 1
        assert cleared.json()["counts"] == {"total": 1, "active": 1, "completed": 0}

        # Delete remaining todo
        deleted = client.delete(f"/api/todos/{todo_b['id']}")
        assert deleted.status_code == 204

        after_del = client.get(f"/api/todos/{todo_b['id']}")
        assert after_del.status_code == 404


def test_validation_errors_return_400(tmp_path):
    with make_client(tmp_path) as client:
        blank = client.post("/api/todos", json={"title": "   "})
        assert blank.status_code == 400

        bad_priority = client.post(
            "/api/todos",
            json={"title": "Valid", "priority": "urgent"},
        )
        assert bad_priority.status_code == 400

        bad_date = client.post(
            "/api/todos",
            json={"title": "Valid", "dueDate": "2026-02-31"},
        )
        assert bad_date.status_code == 400

        bad_id = client.get("/api/todos/0")
        assert bad_id.status_code == 400

        empty_patch = client.post("/api/todos", json={"title": "One"}).json()["todo"]
        no_fields = client.patch(f"/api/todos/{empty_patch['id']}", json={})
        assert no_fields.status_code == 400
