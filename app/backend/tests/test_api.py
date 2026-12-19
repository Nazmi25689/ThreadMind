import copy
import json
import sqlite3
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi.testclient import TestClient

from app.main import create_app


def make_client(tmp_path):
    settings = {
        "base_url": "https://opencsg.com/aigateway/v1",
        "api_key": "",
        "model": "deepseek-v4.1-flash-1017",
        "mock": True,
        "db_path": str(tmp_path / "test.db"),
        "prompt_version": "tm-v1",
        "timeout": 20.0,
    }
    app = create_app(db_path=settings["db_path"], settings=settings, seed=True)
    return TestClient(app)


def test_full_prototype_flow_and_persistence(tmp_path):
    client = make_client(tmp_path)
    assert client.get("/api/health").json()["status"] == "ok"

    boot = client.get("/api/bootstrap").json()
    assert boot["platform"]["mode"] == "mock"
    assert len(boot["projects"]) == 3
    assert any(s["id"] == "appointment" for s in boot["scenarios"])

    state = client.get("/api/projects/demo-ticket").json()
    assert len(state["baseline"]["constraints"]) == 3
    assert state["review"] is None
    assert len(state["usage"]) == 0

    # semantic review (mock mode -> deterministic local replay)
    state = client.post("/api/projects/demo-ticket/review").json()
    assert state["review"]["mode"] == "mock"
    assert len(state["review"]["conflicts"]) == 1
    assert state["merge"]["valid"] is False
    assert len(state["usage"]) == 1

    conflict_id = state["review"]["conflicts"][0]["id"]
    payload = {
        "action": "modify",
        "note": "采用本地识别与人工复核",
        "reason": "原图不出店",
        "replacement_text": "断网时使用本地 OCR 识别，低置信度票据由店员人工核对；票据原图仅保存在门店电脑，不随网络恢复上传。",
    }
    state = client.post(f"/api/projects/demo-ticket/conflicts/{conflict_id}/resolve", json=payload).json()
    # Unresolved model proposals must stay out of the execution draft until the user confirms them.
    assert state["merge"]["valid"] is False
    assert len(state["merge"]["pending_steps"]) >= 1
    pending = [
        {"item_id": item["item_id"], "action": "adopt", "note": "用户确认纳入本次试点"}
        for item in state["merge"]["pending_steps"]
    ]
    state = client.put("/api/projects/demo-ticket/decisions", json={"decisions": pending}).json()
    assert state["merge"]["valid"] is True
    md = state["handoff"]["markdown"]
    assert "已锁定约束" in md and "验收条件" in md
    assert "发给云端" not in md

    # handoff.md endpoint and snapshot freeze exactly the preview text without timestamp drift
    md_resp = client.get("/api/projects/demo-ticket/handoff.md")
    assert md_resp.status_code == 200
    assert md_resp.text == md
    snap_state = client.post("/api/projects/demo-ticket/snapshots", json={"label": "初版交接"}).json()
    assert snap_state["created_snapshot"]["markdown"] == md
    assert snap_state["created_snapshot"]["id"] == "v1"
    assert snap_state["created_snapshot"]["valid"] is True
    assert len(snap_state["snapshots"]) == 1

    # selection toggle: deferred excluded by default, included when chosen
    state = client.put(
        "/api/projects/demo-ticket/handoff/selection",
        json={"include_constraints": True, "include_decisions": True, "include_acceptance": True, "include_deferred": True},
    ).json()
    assert "暂缓项" in state["handoff"]["markdown"]
    assert "远程查账" in state["handoff"]["markdown"]

    # restart persistence using the same sqlite file
    settings = {
        "base_url": "https://opencsg.com/aigateway/v1",
        "api_key": "",
        "model": "deepseek-v4.1-flash-1017",
        "mock": True,
        "db_path": str(tmp_path / "test.db"),
        "prompt_version": "tm-v1",
        "timeout": 20.0,
    }
    reopened = TestClient(create_app(db_path=settings["db_path"], settings=settings, seed=False))
    state2 = reopened.get("/api/projects/demo-ticket").json()
    assert len(state2["snapshots"]) == 1
    assert state2["handoff"]["markdown"] == state["handoff"]["markdown"]
    assert len(state2["usage"]) == 1


def test_locked_constraint_change_requires_confirmation_and_invalidates_review(tmp_path):
    client = make_client(tmp_path)
    state = client.post("/api/projects/demo-ticket/review").json()
    assert state["review"] is not None
    constraints = state["baseline"]["constraints"]
    changed = copy.deepcopy(constraints)
    changed[0]["text"] = "票据原图不得离开门店电脑，也不得进入任何云端服务。"
    bad = client.put("/api/projects/demo-ticket/baseline", json={"constraints": changed, "confirm_new_baseline": False})
    assert bad.status_code == 409
    ok = client.put("/api/projects/demo-ticket/baseline", json={"constraints": changed, "confirm_new_baseline": True})
    assert ok.status_code == 200
    new_state = ok.json()
    assert new_state["baseline"]["version"] == 2
    assert new_state["review"] is None
    assert new_state["resolutions"] == []
    assert new_state["merge"]["valid"] is False


def test_branch_material_update_invalidates_review_and_reextracts(tmp_path):
    client = make_client(tmp_path)
    client.post("/api/projects/demo-ticket/review")
    resp = client.put(
        "/api/projects/demo-ticket/branches/A",
        json={"material": "A1 技术讨论：建议断网时使用本地 OCR，不上传原图。\nA2 技术讨论：增加人工复核页面。"},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["material_changed"] is True
    assert data["review"] is None
    assert len(data["items"]["A"]) == 2


def test_reset_scenario_switches_to_exhibition(tmp_path):
    client = make_client(tmp_path)
    state = client.post("/api/projects/demo-ticket/reset", json={"scenario_id": "ticket-exhibition"}).json()
    assert state["scenario_id"] == "ticket-exhibition"
    state = client.post("/api/projects/demo-ticket/review").json()
    assert state["review"]["conflicts"] == []
    assert state["merge"]["valid"] is False
    pending = [
        {"item_id": item["item_id"], "action": "adopt", "note": "用户确认"}
        for item in state["merge"]["pending_steps"]
    ]
    state = client.put("/api/projects/demo-ticket/decisions", json={"decisions": pending}).json()
    assert state["merge"]["valid"] is True


def test_legacy_project_state_is_migrated_on_load(tmp_path):
    client = make_client(tmp_path)
    client.post("/api/projects/demo-ticket/review")

    db_path = tmp_path / "test.db"
    conn = sqlite3.connect(db_path)
    row = conn.execute("SELECT data_json FROM projects WHERE id = ?", ("demo-ticket",)).fetchone()
    legacy = json.loads(row[0])
    legacy.pop("decisions", None)
    legacy.pop("schema_version", None)
    legacy["merge"].pop("pending_steps", None)
    conn.execute("UPDATE projects SET data_json = ? WHERE id = ?", (json.dumps(legacy), "demo-ticket"))
    conn.commit()
    conn.close()

    settings = {
        "base_url": "https://opencsg.com/aigateway/v1",
        "api_key": "",
        "model": "deepseek-v4.1-flash-1017",
        "mock": True,
        "db_path": str(db_path),
        "prompt_version": "tm-v1",
        "timeout": 20.0,
    }
    reopened = TestClient(create_app(db_path=str(db_path), settings=settings, seed=False))
    state = reopened.get("/api/projects/demo-ticket").json()
    assert state["schema_version"] == 2
    assert state["decisions"] == []
    assert "pending_steps" in state["merge"]
    assert state["merge"]["valid"] is False
    assert state["handoff"]["markdown"]
