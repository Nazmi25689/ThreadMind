import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

TZ = timezone(timedelta(hours=8))


def now_iso() -> str:
    return datetime.now(TZ).isoformat(timespec="seconds")


class Database:
    def __init__(self, path: str | Path):
        self.path = str(path)
        Path(self.path).parent.mkdir(parents=True, exist_ok=True)
        self.init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.path, timeout=10)
        conn.row_factory = sqlite3.Row
        return conn

    @contextmanager
    def _connection(self):
        conn = self._connect()
        try:
            with conn:
                yield conn
        finally:
            conn.close()

    def init_schema(self) -> None:
        with self._connection() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS projects (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    data_json TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS model_runs (
                    id TEXT PRIMARY KEY,
                    project_id TEXT,
                    created_at TEXT NOT NULL,
                    model TEXT,
                    purpose TEXT,
                    status TEXT,
                    request_id TEXT,
                    prompt_tokens INTEGER DEFAULT 0,
                    completion_tokens INTEGER DEFAULT 0,
                    total_tokens INTEGER DEFAULT 0,
                    latency_ms INTEGER DEFAULT 0,
                    cost REAL,
                    mode TEXT,
                    error TEXT
                );
                """
            )

    def list_projects(self) -> list[dict]:
        with self._connection() as conn:
            rows = conn.execute(
                "SELECT id, name, data_json, created_at, updated_at FROM projects ORDER BY created_at"
            ).fetchall()
        out = []
        for row in rows:
            data = json.loads(row["data_json"])
            out.append(
                {
                    "id": row["id"],
                    "name": row["name"],
                    "description": data.get("description", ""),
                    "scenario_id": data.get("scenario_id"),
                    "created_at": row["created_at"],
                    "updated_at": row["updated_at"],
                    "baseline_version": data.get("baseline", {}).get("version", 1),
                    "snapshot_count": len(data.get("snapshots", [])),
                }
            )
        return out

    def get_project(self, project_id: str) -> dict | None:
        with self._connection() as conn:
            row = conn.execute(
                "SELECT id, name, data_json, created_at, updated_at FROM projects WHERE id = ?",
                (project_id,),
            ).fetchone()
        if not row:
            return None
        data = json.loads(row["data_json"])
        data["_created_at"] = row["created_at"]
        data["_updated_at"] = row["updated_at"]
        return data

    def save_project(self, project_id: str, data: dict) -> None:
        ts = now_iso()
        payload = json.dumps({k: v for k, v in data.items() if not k.startswith("_")}, ensure_ascii=False)
        with self._connection() as conn:
            conn.execute(
                "UPDATE projects SET name = ?, data_json = ?, updated_at = ? WHERE id = ?",
                (data.get("project", {}).get("name", project_id), payload, ts, project_id),
            )

    def create_project(self, project_id: str, data: dict) -> None:
        ts = now_iso()
        payload = json.dumps({k: v for k, v in data.items() if not k.startswith("_")}, ensure_ascii=False)
        with self._connection() as conn:
            conn.execute(
                "INSERT OR REPLACE INTO projects (id, name, data_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
                (project_id, data.get("project", {}).get("name", project_id), payload, ts, ts),
            )

    def delete_project(self, project_id: str) -> None:
        with self._connection() as conn:
            conn.execute("DELETE FROM projects WHERE id = ?", (project_id,))
            conn.execute("DELETE FROM model_runs WHERE project_id = ?", (project_id,))

    def add_model_run(self, run: dict) -> None:
        with self._connection() as conn:
            conn.execute(
                """
                INSERT INTO model_runs
                (id, project_id, created_at, model, purpose, status, request_id,
                 prompt_tokens, completion_tokens, total_tokens, latency_ms, cost, mode, error)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    run["id"],
                    run.get("project_id"),
                    run.get("created_at") or now_iso(),
                    run.get("model"),
                    run.get("purpose"),
                    run.get("status"),
                    run.get("request_id"),
                    run.get("prompt_tokens") or 0,
                    run.get("completion_tokens") or 0,
                    run.get("total_tokens") or 0,
                    run.get("latency_ms") or 0,
                    run.get("cost"),
                    run.get("mode"),
                    run.get("error"),
                ),
            )

    def list_model_runs(self, project_id: str | None = None, limit: int = 100) -> list[dict]:
        with self._connection() as conn:
            if project_id:
                rows = conn.execute(
                    "SELECT * FROM model_runs WHERE project_id = ? ORDER BY created_at DESC LIMIT ?",
                    (project_id, limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM model_runs ORDER BY created_at DESC LIMIT ?", (limit,)
                ).fetchall()
        return [dict(row) for row in rows]
