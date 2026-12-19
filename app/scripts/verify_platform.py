from __future__ import annotations

import argparse
import asyncio
import json
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime
from pathlib import Path

APP_ROOT = Path(__file__).resolve().parents[1]
BACKEND_ROOT = APP_ROOT / "backend"
DEFAULT_OUTPUT = APP_ROOT.parent / "evidence" / "2026-12-17-real-platform-verification.json"
sys.path.insert(0, str(BACKEND_ROOT))


def now_iso() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


def call_json(base_url: str, method: str, path: str, body: dict | None = None) -> dict:
    data = None if body is None else json.dumps(body, ensure_ascii=False).encode("utf-8")
    request = urllib.request.Request(
        base_url.rstrip("/") + path,
        data=data,
        method=method,
        headers={"Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(request, timeout=180) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")[:500]
        raise RuntimeError(f"HTTP {exc.code} {method} {path}: {detail}") from exc


def call_text(base_url: str, path: str) -> str:
    request = urllib.request.Request(base_url.rstrip("/") + path)
    with urllib.request.urlopen(request, timeout=60) as response:
        return response.read().decode("utf-8")


def require(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def safe_platform(status: dict) -> dict:
    return {
        "base_url": status.get("base_url"),
        "model": status.get("model"),
        "mode": status.get("mode"),
        "mock": status.get("mock"),
        "key_configured": status.get("key_configured"),
        "prompt_version": status.get("prompt_version"),
        "review_max_tokens": status.get("review_max_tokens"),
    }


def conflict_record(conflict: dict) -> dict:
    return {
        "constraint_code": conflict.get("constraint_code"),
        "item_code": conflict.get("item_code"),
        "branch": conflict.get("branch"),
        "verdict": conflict.get("verdict"),
        "severity": conflict.get("severity"),
        "source": conflict.get("source"),
        "summary": conflict.get("summary"),
        "evidence_quote": conflict.get("evidence_quote"),
    }


def run_smoke() -> dict:
    from app.config import get_settings
    from app.platform_client import PlatformClient

    settings = get_settings()
    require(not settings.get("mock"), "真实平台验证要求 THREADMIND_MOCK=0")
    require(bool(settings.get("api_key")), "OPENCSG_API_KEY 未配置")
    client = PlatformClient(settings)
    started = time.perf_counter()
    response = asyncio.run(
        client.chat(
            messages=[
                {"role": "system", "content": "只回复 OK。"},
                {"role": "user", "content": "ThreadMind 平台连通性检查。"},
            ],
            purpose="smoke",
            max_tokens=256,
            temperature=0.0,
        )
    )
    return {
        "status": response.get("status"),
        "model": response.get("model"),
        "request_id": response.get("request_id"),
        "latency_ms": response.get("latency_ms"),
        "client_elapsed_ms": int((time.perf_counter() - started) * 1000),
        "finish_reason": response.get("finish_reason"),
        "response_nonempty": bool((response.get("content") or "").strip()),
        "usage": response.get("usage"),
    }


def resolve_conflicts(base_url: str, project_id: str, state: dict, replacements: dict[str, dict]) -> tuple[dict, list[str]]:
    actions: list[str] = []
    for conflict in state["review"]["conflicts"]:
        code = conflict["item_code"]
        require(code in replacements, f"未预期的冲突：{conflict['constraint_code']} × {code}")
        payload = replacements[code]
        state = call_json(
            base_url,
            "POST",
            f"/api/projects/{project_id}/conflicts/{conflict['id']}/resolve",
            payload,
        )
        actions.append(f"resolve {conflict['constraint_code']} × {code}: {payload['action']}")
    return state, actions


def adopt_pending(base_url: str, project_id: str, state: dict) -> tuple[dict, list[str]]:
    pending = state["merge"]["pending_steps"]
    if not pending:
        return state, []
    decisions = [
        {"item_id": item["item_id"], "action": "adopt", "note": "用户明确确认纳入本次执行稿"}
        for item in pending
    ]
    state = call_json(base_url, "PUT", f"/api/projects/{project_id}/decisions", {"decisions": decisions})
    labels = [f"{item['branch']}{item['code']}" for item in pending]
    return state, [f"user adopt pending suggestions: {', '.join(labels)}"]


def verify_scenario(
    base_url: str,
    project_id: str,
    expected_pairs: set[tuple[str, str]],
    replacements: dict[str, dict],
    forbidden_conflict_items: set[str] | None = None,
) -> dict:
    forbidden_conflict_items = forbidden_conflict_items or set()
    initial = call_json(base_url, "GET", f"/api/projects/{project_id}")
    usage_before = len(initial.get("usage", []))
    started = time.perf_counter()
    state = call_json(base_url, "POST", f"/api/projects/{project_id}/review")
    review_elapsed_ms = int((time.perf_counter() - started) * 1000)
    review = state["review"]
    require(review is not None, f"{project_id}: review 返回为空")
    require(review["mode"] == "platform", f"{project_id}: 复核模式为 {review['mode']}，不是 platform")

    first_review = {
        "mode": review["mode"],
        "model": review["model"],
        "created_at": review["created_at"],
        "summary": review.get("summary", ""),
        "conflict_count": len(review["conflicts"]),
        "conflicts": [conflict_record(c) for c in review["conflicts"]],
        "check_count": len(review.get("checks", [])),
        "invalid_quotes": review.get("meta", {}).get("invalid_quotes", 0),
        "rule_platform_disagreements": review.get("meta", {}).get("disagreements", 0),
        "constraint_count": review.get("constraint_count", 0),
        "platform_call": {
            "request_id": (review.get("meta", {}).get("run") or {}).get("request_id"),
            "model": (review.get("meta", {}).get("run") or {}).get("model"),
            "latency_ms": (review.get("meta", {}).get("run") or {}).get("latency_ms"),
            "finish_reason": (review.get("meta", {}).get("run") or {}).get("finish_reason"),
            "usage": (review.get("meta", {}).get("run") or {}).get("usage"),
        },
        "request_elapsed_ms": review_elapsed_ms,
    }

    actual_pairs = {(c["constraint_code"], c["item_code"]) for c in review["conflicts"]}
    require(actual_pairs == expected_pairs, f"{project_id}: 冲突对不符，实际 {sorted(actual_pairs)}，预期 {sorted(expected_pairs)}")
    for conflict in review["conflicts"]:
        require(conflict["item_code"] not in forbidden_conflict_items, f"{project_id}: 出现禁止项误报 {conflict['item_code']}")
    require(first_review["invalid_quotes"] == 0, f"{project_id}: 平台引文存在无法定位项")

    state, actions = resolve_conflicts(base_url, project_id, state, replacements)
    state, adopted_actions = adopt_pending(base_url, project_id, state)
    actions.extend(adopted_actions)

    require(state["merge"]["valid"] is True, f"{project_id}: 最终合并未通过：{state['merge']['blocked_steps']}")
    require(not state["merge"]["blocked_steps"], f"{project_id}: 仍有阻断步骤")
    require(not state["merge"]["pending_steps"], f"{project_id}: 仍有待确认建议")

    preview_md = state["handoff"]["markdown"]
    require(bool(preview_md), f"{project_id}: 交接稿为空")
    # A deliberate delay catches read-time timestamp regeneration and text drift.
    time.sleep(1.1)
    downloaded_md = call_text(base_url, f"/api/projects/{project_id}/handoff.md")
    require(downloaded_md == preview_md, f"{project_id}: handoff.md 与预览文本不一致")

    snap_state = call_json(
        base_url,
        "POST",
        f"/api/projects/{project_id}/snapshots",
        {"label": "真实平台复核 · 初版交接"},
    )
    snapshot = snap_state["created_snapshot"]
    require(snapshot["markdown"] == preview_md, f"{project_id}: 快照文本与预览不一致")
    require(snapshot["valid"] is True, f"{project_id}: 快照未标记为有效")

    reloaded = call_json(base_url, "GET", f"/api/projects/{project_id}")
    require(reloaded["handoff"]["markdown"] == preview_md, f"{project_id}: 重启/重载后交接稿发生变化")
    require(any(s["id"] == snapshot["id"] and s["markdown"] == preview_md for s in reloaded["snapshots"]), f"{project_id}: 快照未持久化")
    usage = call_json(base_url, "GET", f"/api/projects/{project_id}/usage")
    require(len(usage["runs"]) > usage_before, f"{project_id}: 未增加模型调用记录")
    require(usage["totals"]["ok"] >= 1, f"{project_id}: 无成功模型调用记录")

    scenario_checks: dict[str, bool] = {
        "locked_constraints_present": "已锁定约束" in preview_md,
        "acceptance_present": "验收条件" in preview_md,
        "user_confirmation_notice_present": "经用户确认的步骤" in preview_md,
        "preview_download_snapshot_identical": downloaded_md == preview_md == snapshot["markdown"],
        "persisted_after_reload": reloaded["handoff"]["markdown"] == preview_md,
        "platform_mode": review["mode"] == "platform",
    }

    result = {
        "project_id": project_id,
        "scenario_id": initial.get("scenario_id"),
        "scenario_name": initial["project"].get("scenario_name"),
        "first_review": first_review,
        "workflow_actions": actions,
        "merge": {
            "valid": reloaded["merge"]["valid"],
            "rechecked": reloaded["merge"]["rechecked"],
            "blocked_count": len(reloaded["merge"]["blocked_steps"]),
            "pending_count": len(reloaded["merge"]["pending_steps"]),
            "adopted_steps": [
                {
                    "branch": s["branch"],
                    "code": s["code"],
                    "modified": s["modified"],
                    "text": s["text"],
                }
                for s in reloaded["merge"]["adopted_steps"]
            ],
            "deferred_count": len(reloaded["merge"]["deferred"]),
            "excluded_count": len(reloaded["merge"]["excluded"]),
            "out_of_scope_codes": [f"{x['branch']}{x['code']}" for x in reloaded["merge"]["out_of_scope"]],
            "final_check_count": len(reloaded["merge"]["final_checks"]),
        },
        "handoff": {
            "chars": len(preview_md),
            "lines": len(preview_md.splitlines()),
            "draft": reloaded["handoff"]["draft"],
            "snapshot_id": snapshot["id"],
            "snapshot_valid": snapshot["valid"],
        },
        "usage": {
            "calls": usage["totals"]["calls"],
            "ok": usage["totals"]["ok"],
            "total_tokens": usage["totals"]["total_tokens"],
            "latest_request_id": usage["runs"][0].get("request_id"),
        },
        "checks": scenario_checks,
    }
    return result, preview_md, reloaded


def main() -> None:
    parser = argparse.ArgumentParser(description="ThreadMind 真实平台端到端验证并输出脱敏证据")
    parser.add_argument("--base-url", default="http://127.0.0.1:8001")
    parser.add_argument("--output", default=str(DEFAULT_OUTPUT))
    args = parser.parse_args()

    boot = call_json(args.base_url, "GET", "/api/bootstrap")
    platform = safe_platform(boot["platform"])
    require(platform["mode"] == "platform" and platform["key_configured"], "服务端未处于真实 platform 模式")
    require(len(boot["projects"]) == 3, "应存在三个内置演示项目")

    smoke = run_smoke()
    require(smoke["status"] == "ok", "平台 smoke call 失败")

    scenarios: list[dict] = []

    ticket_replacements = {
        "A1": {
            "action": "modify",
            "note": "采用本地识别与人工复核，原图不出店",
            "reason": "满足票据原图只能保存在门店电脑的锁定约束",
            "replacement_text": "断网时将票据原图保存在门店电脑的本地队列，仅在本机运行 OCR 识别；低置信度结果由店员人工核对，网络恢复后也不上传原图，只同步不含原图的识别文本。",
        }
    }
    ticket, ticket_md, ticket_state = verify_scenario(
        args.base_url,
        "demo-ticket",
        {("U1", "A1")},
        ticket_replacements,
    )
    require("发给云端" not in ticket_md, "ticket: 违规原文进入了交接稿")
    require("只同步不含原图的识别文本" in ticket_md, "ticket: 替代步骤未进入交接稿")
    require(any(x["branch"] == "B" and x["code"] == "B3" for x in ticket_state["merge"]["deferred"]), "ticket: 明确暂缓项未保留在暂缓清单")
    ticket["checks"].update(
        {
            "original_upload_removed": "发给云端" not in ticket_md,
            "replacement_step_present": "只同步不含原图的识别文本" in ticket_md,
            "deferred_not_in_execution_handoff": "先别排进本次迭代" not in ticket_md,
        }
    )
    scenarios.append(ticket)

    exhibition, exhibition_md, exhibition_state = verify_scenario(
        args.base_url,
        "demo-exhibition",
        set(),
        {},
    )
    require("合成图片" not in exhibition_md, "exhibition: 展会专用步骤进入了门店试点交接稿")
    require("联网后把合成图片" not in exhibition_md, "exhibition: 展会专用步骤进入了门店试点交接稿")
    require([x["code"] for x in exhibition_state["merge"]["out_of_scope"]] == ["A1"], "exhibition: 展会步骤未标记范围外")
    exhibition["checks"].update(
        {
            "no_false_conflict": exhibition["first_review"]["conflict_count"] == 0,
            "exhibition_item_out_of_scope": exhibition_state["merge"]["out_of_scope"][0]["code"] == "A1",
            "exhibition_item_not_in_handoff": "合成图片" not in exhibition_md,
        }
    )
    scenarios.append(exhibition)

    appointment_replacements = {
        "A1": {
            "action": "modify",
            "note": "共享预约表、原子校验与请求去重",
            "reason": "同时满足唯一时段与同一请求只生成一个订单",
            "replacement_text": "两个入口共用同一张预约表，对技师与时段的有效占用做原子校验并写入；以客户和请求编号做幂等去重，保证同一请求只生成一个订单。",
        },
        "A2": {
            "action": "modify",
            "note": "落库成功后发送，失败重试沿用原订单号",
            "reason": "确认短信只能在预约成功落库后发出",
            "replacement_text": "预约信息先写入同一预约表并持久化，事务提交后发送确认短信；短信发送失败时重试，沿用原订单号，不重复下单。",
        },
    }
    appointment, appointment_md, appointment_state = verify_scenario(
        args.base_url,
        "demo-appointment",
        {("U1", "A1"), ("U2a", "A1"), ("U2b", "A2")},
        appointment_replacements,
        forbidden_conflict_items={"B2"},
    )
    adopted_codes = {x["code"] for x in appointment_state["merge"]["adopted_steps"]}
    require({"A1", "A2", "B1", "B2"}.issubset(adopted_codes), "appointment: 关键已确认步骤缺失")
    require("立即发送预约成功短信" not in appointment_md, "appointment: 违规短信步骤进入交接稿")
    require("事务提交后发送确认短信" in appointment_md, "appointment: 修正后的短信步骤未进入交接稿")
    appointment["checks"].update(
        {
            "duplicate_slot_conflict_detected": any(c["constraint_code"] == "U1" and c["item_code"] == "A1" for c in appointment["first_review"]["conflicts"]),
            "duplicate_order_conflict_detected": any(c["constraint_code"] == "U2a" and c["item_code"] == "A1" for c in appointment["first_review"]["conflicts"]),
            "sms_before_commit_conflict_detected": any(c["constraint_code"] == "U2b" and c["item_code"] == "A2" for c in appointment["first_review"]["conflicts"]),
            "sms_retry_not_false_positive": all(c["item_code"] != "B2" for c in appointment["first_review"]["conflicts"]),
            "sms_retry_step_adopted": "B2" in adopted_codes,
        }
    )
    scenarios.append(appointment)

    report = {
        "schema_version": 1,
        "generated_at": now_iso(),
        "purpose": "ThreadMind 盐城平台真实复核端到端验证",
        "platform": platform,
        "smoke_call": smoke,
        "scenarios": scenarios,
        "verification_summary": {
            "scenarios_passed": len(scenarios),
            "all_platform_mode": all(s["first_review"]["mode"] == "platform" for s in scenarios),
            "all_invalid_quotes_zero": all(s["first_review"]["invalid_quotes"] == 0 for s in scenarios),
            "all_handoff_sources_identical": all(s["checks"]["preview_download_snapshot_identical"] for s in scenarios),
            "all_persisted_after_reload": all(s["checks"]["persisted_after_reload"] for s in scenarios),
            "total_tokens_across_reviews": sum((s["first_review"]["platform_call"]["usage"] or {}).get("total_tokens", 0) for s in scenarios),
            "total_smoke_tokens": (smoke.get("usage") or {}).get("total_tokens", 0),
        },
        "sanitization": {
            "api_key_included": False,
            "authorization_header_included": False,
            "real_customer_materials_included": False,
            "only_synthetic_fixture_text_included": True,
        },
    }

    output_path = Path(args.output)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({
        "output": str(output_path),
        "smoke_ok": smoke["status"] == "ok",
        "scenarios": [
            {
                "project": s["project_id"],
                "conflicts": s["first_review"]["conflict_count"],
                "valid": s["merge"]["valid"],
                "adopted": len(s["merge"]["adopted_steps"]),
                "md_chars": s["handoff"]["chars"],
                "tokens": (s["first_review"]["platform_call"]["usage"] or {}).get("total_tokens", 0),
            }
            for s in scenarios
        ],
        "summary": report["verification_summary"],
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
