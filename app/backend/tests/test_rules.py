import copy
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.export import build_handoff_markdown, refresh_handoff
from app.rules import compute_merge, local_review
from app.seed import build_project_state


def reviewed(state):
    checks, conflicts = local_review(state)
    state["review"] = {
        "id": "rev-test",
        "created_at": "2026-12-17T00:00:00+08:00",
        "baseline_version": state["baseline"]["version"],
        "mode": "local",
        "model": "本地规则引擎",
        "checks": checks,
        "conflicts": conflicts,
    }
    compute_merge(state, rechecked=True)
    return state


def test_ticket_base_detects_cloud_upload_conflict():
    state = build_project_state("ticket-base", "test-ticket")
    assert len(state["baseline"]["constraints"]) == 3
    a_codes = [it["code"] for it in state["items"]["A"]]
    b_codes = [it["code"] for it in state["items"]["B"]]
    assert a_codes == ["A1", "A2"]
    assert b_codes == ["B1", "B2", "B3"]
    b3 = [it for it in state["items"]["B"] if it["code"] == "B3"][0]
    assert b3["status"] == "deferred"

    reviewed(state)
    conflicts = state["review"]["conflicts"]
    assert len(conflicts) == 1
    conflict = conflicts[0]
    assert conflict["constraint_id"] == "c1"
    assert conflict["item_code"] == "A1"
    assert "原图" in conflict["evidence_quote"]
    assert "云端" in conflict["evidence_quote"]
    assert state["merge"]["valid"] is False
    assert state["merge"]["blocked_steps"]


def test_ticket_modify_resolution_passes_and_preserves_constraints():
    state = build_project_state("ticket-base", "test-ticket")
    reviewed(state)
    conflict_id = state["review"]["conflicts"][0]["id"]
    state["resolutions"].append(
        {
            "id": "res-1",
            "conflict_id": conflict_id,
            "action": "modify",
            "note": "采用本地识别与人工复核",
            "reason": "原图不出店",
            "replacement_text": "断网时使用本地 OCR 识别，低置信度票据由店员人工核对；票据原图仅保存在门店电脑，不随网络恢复上传。",
            "created_at": "2026-12-17T00:00:01+08:00",
            "resolved_by": "user",
        }
    )
    compute_merge(state, rechecked=True)
    assert state["merge"]["valid"] is False
    for item in state["merge"]["pending_steps"]:
        state["decisions"].append(
            {"item_id": item["item_id"], "action": "adopt", "note": "用户确认", "created_at": "2026-12-17T00:00:02+08:00", "decided_by": "user"}
        )
    compute_merge(state, rechecked=True)
    refresh_handoff(state)
    assert state["merge"]["valid"] is True
    assert state["merge"]["blocked_steps"] == []
    adopted_text = " ".join(s["text"] for s in state["merge"]["adopted_steps"])
    assert "本地 OCR" in adopted_text
    assert "发给云端" not in adopted_text
    assert len(state["merge"]["acceptance"]) == 3
    md = state["handoff"]["markdown"]
    assert "原图只能保存在门店电脑" in md
    assert "按日导出 CSV" in md
    assert "断网时仍能完成识别" in md
    assert "- [ ]" in md
    assert "发给云端" not in md
    assert "先别排进本次迭代" not in md
    assert "## 4. 暂缓项" not in md
    # deferred items only appear when explicitly selected
    md_with_deferred = build_handoff_markdown(
        state, {**state["handoff"]["selection"], "include_deferred": True}
    )
    assert "暂缓项" in md_with_deferred
    assert "先别排进本次迭代" in md_with_deferred


def test_keep_violation_stays_blocked():
    state = build_project_state("ticket-base", "test-ticket")
    reviewed(state)
    conflict_id = state["review"]["conflicts"][0]["id"]
    state["resolutions"].append(
        {
            "id": "res-keep",
            "conflict_id": conflict_id,
            "action": "keep",
            "note": "尝试保留",
            "reason": "",
            "created_at": "2026-12-17T00:00:01+08:00",
        }
    )
    compute_merge(state, rechecked=True)
    assert state["merge"]["valid"] is False
    assert state["merge"]["blocked_steps"]


def test_modify_with_still_violating_text_is_blocked():
    state = build_project_state("ticket-base", "test-ticket")
    reviewed(state)
    conflict_id = state["review"]["conflicts"][0]["id"]
    state["resolutions"].append(
        {
            "id": "res-bad",
            "conflict_id": conflict_id,
            "action": "modify",
            "replacement_text": "网络恢复后把积压的原图发给云端 OCR 复核。",
            "note": "",
            "reason": "",
            "created_at": "2026-12-17T00:00:01+08:00",
        }
    )
    compute_merge(state, rechecked=True)
    assert state["merge"]["valid"] is False
    assert state["merge"]["blocked_steps"]


def test_exhibition_scope_is_not_blocked_and_not_merged():
    state = build_project_state("ticket-exhibition", "test-exhibition")
    reviewed(state)
    assert state["review"]["conflicts"] == []
    assert [x["code"] for x in state["merge"]["out_of_scope"]] == ["A1"]
    for item in state["merge"]["pending_steps"]:
        state["decisions"].append(
            {"item_id": item["item_id"], "action": "adopt", "note": "用户确认", "created_at": "2026-12-17T00:00:02+08:00", "decided_by": "user"}
        )
    compute_merge(state, rechecked=True)
    assert state["merge"]["valid"] is True
    adopted_text = " ".join(s["text"] for s in state["merge"]["adopted_steps"])
    assert "合成图片" not in adopted_text
    refresh_handoff(state)
    md = state["handoff"]["markdown"]
    assert "合成图片" not in md
    assert "展会" not in md


def test_appointment_detects_core_conflicts_and_no_false_positive_on_sms_retry():
    state = build_project_state("appointment", "test-appt")
    reviewed(state)
    conflicts = state["review"]["conflicts"]
    pairs = {(c["constraint_id"], c["item_code"]) for c in conflicts}
    assert ("c1", "A1") in pairs
    assert ("c2", "A1") in pairs
    assert ("c3", "A2") in pairs
    assert len(conflicts) == 3
    # B2 sms retry with same order id must not be flagged
    assert all(c["item_code"] != "B2" for c in conflicts)
    checks_b2 = [c for c in state["review"]["checks"] if c["item_code"] == "B2" and c["constraint_id"] == "c3"]
    assert checks_b2 and checks_b2[0]["verdict"] == "satisfied"
    # training scope is excluded
    b3_checks = [c for c in state["review"]["checks"] if c["item_code"] == "B3"]
    assert all(c["verdict"] == "not_applicable" for c in b3_checks)


def test_handoff_markdown_is_deterministic_for_same_state():
    state = build_project_state("ticket-base", "test-ticket")
    refresh_handoff(state)
    first = state["handoff"]["markdown"]
    second = build_handoff_markdown(state, state["handoff"]["selection"])
    assert first == second

