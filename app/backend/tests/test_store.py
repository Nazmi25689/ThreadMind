import sqlite3
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.store import Database


def test_database_connection_is_closed_after_context(tmp_path):
    db = Database(tmp_path / "store.db")
    with db._connection() as conn:
        assert conn.execute("SELECT 1").fetchone()[0] == 1
    with pytest.raises(sqlite3.ProgrammingError, match="closed"):
        conn.execute("SELECT 1")


def test_database_connection_rolls_back_and_closes_on_error(tmp_path):
    db = Database(tmp_path / "store.db")
    with db._connection() as setup:
        setup.execute("CREATE TABLE rollback_probe (id INTEGER)")

    with pytest.raises(RuntimeError):
        with db._connection() as conn:
            conn.execute("INSERT INTO rollback_probe (id) VALUES (1)")
            raise RuntimeError("forced failure")

    with pytest.raises(sqlite3.ProgrammingError, match="closed"):
        conn.execute("SELECT 1")

    with db._connection() as check:
        count = check.execute("SELECT COUNT(*) FROM rollback_probe").fetchone()[0]
    assert count == 0
