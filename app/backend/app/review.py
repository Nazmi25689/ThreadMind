import json
import re
import uuid

from .rules import compute_merge, local_review, make_conflict, quote_verified
from .store import now_iso

SYSTEM_PROMPT = """你是 ThreadMind 的约束审查器。把两份探索讨论中的每条建议逐条对照已确认硬约束，找出明确违规、隐含违规和真正需要核实的风险。

判定口径：
1. 只依据提供的约束原文与建议原文，不补充外部事实。
2. violated：建议明确或隐含要求做出违反硬约束的动作。evidence_quote 必须是该建议原文中的连续逐字片段，不得改写、拼接或省略。
3. satisfied：建议明确满足或维持该硬约束。
4. insufficient：仅当建议本身涉及该约束的同一能力或动作链，但关键条件不明，按原文实施可能违反约束。必须给出支持这种不确定性的原文连续片段。
5. not_applicable：建议与该约束无关、已明确暂缓，或范围明确不相交（例如展会演示版明确不用于门店试点）。
6. 特别规则：建议没有提到某项功能，不等于证据不足，也不构成冲突。不得因为“没有提到 CSV 导出”或“没有提到断网识别”而判 insufficient 或生成 conflicts。
7. 每日仅同步汇总金额不等于上传原图。短信发送失败后重试并沿用原订单号，不等于重复下单。两个入口各自确认、事后同步订单，会同时造成名额重复占用和重复订单。
8. 建议尚未经用户采纳，不得写成已决定。每个 constraint × item 组合都要在 checks 中给出一次判定。
9. 只为 violated 或确有歧义的 insufficient 生成 conflicts；无关建议不要生成 conflicts。
10. 只输出一个 JSON 对象，不要 markdown 代码块、不要解释文字。

JSON 结构：
{
  "checks": [
    {"constraint_id": "c1", "item_id": "A-A1", "verdict": "violated|satisfied|insufficient|not_applicable", "reason": "一句话理由", "evidence_quote": "原文连续片段或空字符串"}
  ],
  "conflicts": [
    {"constraint_id": "c1", "item_id": "A-A1", "title": "冲突标题", "summary": "为什么冲突", "evidence_quote": "原文连续片段", "severity": "blocking|review"}
  ],
  "summary": "一句话总结"
}"""


def build_review_messages(state: dict) -> list[dict]:
    constraints = state.get("baseline", {}).get("constraints", [])
    items = []
    for bid in ("A", "B"):
        for it in state.get("items", {}).get(bid, []):
            items.append(
                {
                    "item_id": it["id"],
                    "code": it.get("code"),
                    "branch": it.get("branch"),
                    "role": it.get("role", ""),
                    "type": it.get("type"),
                    "status": it.get("status"),
                    "text": it.get("text"),
                }
            )
    payload = {
        "baseline_version": state.get("baseline", {}).get("version", 1),
        "constraints": [
            {
                "constraint_id": c["id"],
                "code": c.get("code", ""),
                "text": c["text"],
                "scope": c.get("scope", ""),
                "quote": c.get("quote", ""),
            }
            for c in constraints
        ],
        "items": items,
        "instructions": "逐条检查每个 item 对每个 constraint 的满足情况。未提及某项功能应判 not_applicable，不得当作 insufficient 或冲突。只为明确违规或真正歧义生成 conflicts。",
    }
    return [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": json.dumps(payload, ensure_ascii=False)},
    ]


def parse_model_json(content: str) -> dict:
    if not content or not content.strip():
        raise ValueError("模型返回为空")
    text = content.strip()
    text = re.sub(r"^```(?:json)?\s*", "", text, flags=re.IGNORECASE)
    text = re.sub(r"\s*```$", "", text)
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        start = text.find("{")
        end = text.rfind("}")
        if start < 0 or end <= start:
            raise ValueError("模型返回中未找到 JSON")
        data = json.loads(text[start : end + 1])
    if not isinstance(data, dict):
        raise ValueError("模型返回不是 JSON 对象")
    return data


def _item_source(item: dict) -> str:
    return f"{item.get('text', '')}\n{item.get('quote', '')}"


def _is_non_conflict_verdict(verdict: str) -> bool:
    return verdict in {"satisfied", "not_applicable"}


def merge_model_output(state: dict, local_checks: list[dict], local_conflicts: list[dict], data: dict, run_meta: dict) -> tuple[list[dict], list[dict], dict]:
    constraints = {c["id"]: c for c in state.get("baseline", {}).get("constraints", [])}
    items = {it["id"]: it for branch_items in state.get("items", {}).values() for it in branch_items}
    checks_map = {(c["constraint_id"], c["item_id"]): dict(c) for c in local_checks}
    conflicts_map = {(c["constraint_id"], c["item_id"]): dict(c) for c in local_conflicts}
    invalid_quotes = 0
    disagreements = 0
    model_checks: dict[tuple[str, str], dict] = {}

    # First pass: merge per-pair verdicts and attach structured platform metadata.
    for mc in data.get("checks", []) or []:
        if not isinstance(mc, dict):
            continue
        cid = mc.get("constraint_id")
        iid = mc.get("item_id")
        if cid not in constraints or iid not in items:
            continue
        verdict = mc.get("verdict")
        if verdict not in {"violated", "satisfied", "insufficient", "not_applicable"}:
            verdict = "insufficient"
        quote = (mc.get("evidence_quote") or "").strip()
        reason = (mc.get("reason") or "").strip()
        source = _item_source(items[iid])
        quote_ok = bool(quote) and quote_verified(quote, source)
        if verdict in {"violated", "insufficient"} and not quote_ok:
            invalid_quotes += 1
        model_checks[(cid, iid)] = {
            "constraint_id": cid,
            "item_id": iid,
            "verdict": verdict,
            "reason": reason,
            "evidence_quote": quote,
            "quote_ok": quote_ok,
        }
        key = (cid, iid)
        base = checks_map.get(key)
        if base is None:
            continue
        base["platform_verdict"] = verdict
        base["platform_reason"] = reason
        base["platform_quote_valid"] = quote_ok if verdict in {"violated", "insufficient"} else True
        local_verdict = base.get("verdict", "not_applicable")
        substantive_disagreement = local_verdict != verdict and not (
            _is_non_conflict_verdict(local_verdict) and _is_non_conflict_verdict(verdict)
        )
        if substantive_disagreement:
            base["agreement"] = False
            disagreements += 1
        else:
            base["agreement"] = True

    # Create or update conflicts from platform checks. Unverifiable quotes downgrade to manual review.
    for key, mc in model_checks.items():
        cid, iid = key
        verdict = mc["verdict"]
        if verdict not in {"violated", "insufficient"}:
            continue
        quote = mc["evidence_quote"]
        quote_ok = mc["quote_ok"]
        constraint = constraints[cid]
        item = items[iid]
        local_check = next((c for c in local_checks if (c["constraint_id"], c["item_id"]) == key), None)
        local_verdict = (local_check or {}).get("verdict", "not_applicable")

        reason = mc["reason"] or ("平台语义复核发现潜在冲突" if verdict == "violated" else "平台认为该步骤条件不明，需要人工核实")
        if verdict == "violated" and quote_ok:
            final_verdict = "violated"
            source = "rule+platform" if key in conflicts_map else "platform"
        elif verdict == "insufficient" and quote_ok:
            final_verdict = "insufficient"
            source = "rule+platform" if key in conflicts_map else "platform"
        elif verdict == "violated" and not quote_ok:
            final_verdict = "insufficient"
            reason = reason + "（平台引文未能在原文中定位，需人工核实）"
            source = "platform"
        else:
            # Insufficient without a locatable quote is not a conflict; it is just a missing mention.
            continue

        if local_verdict == "satisfied" and final_verdict == "violated":
            # Rule and model disagree: never auto-pass, but do not auto-block either.
            final_verdict = "insufficient"
            reason = "本地规则与平台判断不一致，需人工核实：" + reason
            source = "rule+platform"
        elif local_verdict == "violated":
            # A deterministic local violation stays blocking.
            final_verdict = "violated"
            source = "rule+platform"

        key_in_conflicts = key in conflicts_map
        if key_in_conflicts:
            conf = conflicts_map[key]
            conf["source"] = source
            conf["platform_reason"] = mc["reason"]
            conf["platform_verdict"] = verdict
            conf["platform_quote_valid"] = quote_ok
            if quote_ok:
                conf["platform_evidence_quote"] = quote
            if final_verdict == "violated" and quote_ok:
                conf["verdict"] = "violated"
                conf["severity"] = "blocking"
        else:
            conf = make_conflict(
                constraint,
                item,
                final_verdict,
                reason,
                quote if quote_ok else "",
                source=source,
            )
            conf["platform_reason"] = mc["reason"]
            conf["platform_verdict"] = verdict
            conf["platform_quote_valid"] = quote_ok
            if not quote_ok and quote:
                conf["unverified_quote"] = quote
            conflicts_map[key] = conf

    # Enrich with model-supplied titles/summaries only when the pair is an actual conflict.
    for mf in data.get("conflicts", []) or []:
        if not isinstance(mf, dict):
            continue
        cid = mf.get("constraint_id")
        iid = mf.get("item_id")
        key = (cid, iid)
        if key not in conflicts_map:
            # A conflict without a corresponding violated/insufficient check is ignored.
            continue
        conf = conflicts_map[key]
        quote = (mf.get("evidence_quote") or "").strip()
        verified = bool(quote) and quote_verified(quote, _item_source(items[iid]))
        title = (mf.get("title") or "").strip()
        summary = (mf.get("summary") or "").strip()
        if title:
            conf["title"] = title
        if summary:
            conf["summary"] = summary
            conf["platform_reason"] = summary
        if verified:
            conf["platform_evidence_quote"] = quote
            if mf.get("severity") == "blocking" and conf.get("platform_verdict") == "violated":
                conf["verdict"] = "violated"
                conf["severity"] = "blocking"
        elif mf.get("evidence_quote"):
            invalid_quotes += 1
            conf["unverified_quote"] = quote
            if conf.get("verdict") == "violated":
                conf["verdict"] = "insufficient"
                conf["severity"] = "review"
                conf["summary"] = conf.get("summary", "") + "（模型引文未能在原文中定位，需人工核实）"
                conf["evidence_quote"] = ""

    merged_checks = list(checks_map.values())
    merged_conflicts = list(conflicts_map.values())
    meta = {
        "summary": (data.get("summary") or "").strip(),
        "invalid_quotes": invalid_quotes,
        "disagreements": disagreements,
        "run": run_meta,
    }
    return merged_checks, merged_conflicts, meta


def _empty_response_error(resp: dict) -> str:
    finish = resp.get("finish_reason") or "unknown"
    usage = resp.get("usage") or {}
    return (
        f"模型未返回正文（finish_reason={finish}，max_tokens={resp.get('max_tokens')}，"
        f"completion_tokens={usage.get('completion_tokens', 0)}，reasoning_tokens={usage.get('reasoning_tokens', 0)}）"
    )


async def run_review(state: dict, client, db=None, project_id: str | None = None) -> dict:
    local_checks, local_conflicts = local_review(state)
    settings = client.settings
    constraints = state.get("baseline", {}).get("constraints", [])
    review_id = f"rev-{uuid.uuid4().hex[:8]}"
    mode = "local"
    model = "本地规则引擎"
    notes = ""
    meta = {"summary": "", "invalid_quotes": 0, "disagreements": 0, "run": None}
    checks = local_checks
    conflicts = local_conflicts

    if settings.get("mock"):
        mode = "mock"
        model = f"模拟模型（{settings['model']}）"
        notes = "当前为模拟模式，结果来自本地规则回放，不可作为平台调用凭证。"
        await client.chat(
            messages=[],
            purpose="semantic_review",
            max_tokens=0,
            project_id=project_id,
            db=db,
        )
    elif not client.key_configured:
        mode = "local"
        model = "本地规则引擎"
        notes = "未配置 OPENCSG_API_KEY，仅使用本地规则。配置后可运行平台语义复核。"
    else:
        messages = build_review_messages(state)
        base_max_tokens = int(settings.get("review_max_tokens", 4096))
        last_resp = None
        try:
            resp = await client.chat(
                messages=messages,
                purpose="semantic_review",
                max_tokens=base_max_tokens,
                temperature=0.0,
                project_id=project_id,
                db=db,
            )
            last_resp = resp
            if not (resp.get("content") or "").strip():
                raise ValueError(_empty_response_error(resp))
            data = parse_model_json(resp["content"])
            checks, conflicts, meta = merge_model_output(state, local_checks, local_conflicts, data, resp)
            mode = "platform"
            model = resp.get("model") or client.model
            notes = "平台语义复核与本地规则合并完成。"
        except Exception as first_exc:  # noqa: BLE001
            # One bounded repair/re-run is allowed. Never loop or hide a failed platform call.
            try:
                if last_resp and (last_resp.get("content") or "").strip():
                    repair_messages = messages + [
                        {"role": "assistant", "content": (last_resp.get("content") or "")[:3000]},
                        {
                            "role": "user",
                            "content": "上一次输出不是可解析的 JSON。请严格只输出一个符合约定结构的 JSON 对象，不要解释，也不要 markdown 代码块。",
                        },
                    ]
                    retry_max = base_max_tokens
                else:
                    repair_messages = messages
                    retry_max = max(base_max_tokens + 2048, 6144)
                retry_resp = await client.chat(
                    messages=repair_messages,
                    purpose="semantic_review_retry",
                    max_tokens=retry_max,
                    temperature=0.0,
                    project_id=project_id,
                    db=db,
                )
                if not (retry_resp.get("content") or "").strip():
                    raise ValueError(_empty_response_error(retry_resp))
                data = parse_model_json(retry_resp["content"])
                checks, conflicts, meta = merge_model_output(state, local_checks, local_conflicts, data, retry_resp)
                mode = "platform"
                model = retry_resp.get("model") or client.model
                notes = "平台语义复核与本地规则合并完成（首次输出异常，已执行一次受控重试）。"
            except Exception as retry_exc:  # noqa: BLE001
                mode = "rule_fallback"
                model = "本地规则引擎（平台调用回退）"
                first_msg = str(first_exc)[:120]
                retry_msg = str(retry_exc)[:120]
                notes = f"平台复核未完成，已回退本地规则：首次 {first_msg}；重试 {retry_msg}"
                checks, conflicts = local_checks, local_conflicts
                meta = {"summary": "", "invalid_quotes": 0, "disagreements": 0, "run": last_resp}

    state["review"] = {
        "id": review_id,
        "created_at": now_iso(),
        "baseline_version": state.get("baseline", {}).get("version", 1),
        "mode": mode,
        "model": model,
        "prompt_version": settings.get("prompt_version", "tm-v1"),
        "checks": checks,
        "conflicts": conflicts,
        "notes": notes,
        "summary": meta.get("summary", ""),
        "meta": meta,
        "constraint_count": len(constraints),
    }
    # A new review invalidates prior resolutions for conflicts that no longer exist.
    valid_ids = {c["id"] for c in conflicts}
    state["resolutions"] = [r for r in state.get("resolutions", []) if r.get("conflict_id") in valid_ids]
    compute_merge(state, rechecked=True)
    return state