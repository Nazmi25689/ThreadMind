import re
import uuid
from .store import now_iso

LINE_RE = re.compile(r"^\s*(?P<code>[A-Z]\d+[a-z]?)\s*(?P<role>[^：:]{0,24})[：:]\s*(?P<text>.+?)\s*$")
_STRIP_RE = re.compile(r"[\s，。；：、,.;:！？!?（）()\[\]【】\"“”'‘’《》<>·\-—]")


def new_id(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:8]}"


def normalize(text: str) -> str:
    return _STRIP_RE.sub("", text or "")


def quote_verified(quote: str, source: str) -> bool:
    q = normalize(quote)
    return bool(q) and q in normalize(source)


def split_sentences(text: str) -> list[str]:
    return [s.strip() for s in re.split(r"(?<=[。！？；!?;])|\n+", text or "") if s.strip()]


def detect_type(role: str, text: str) -> tuple[str, str]:
    if any(k in text for k in ["还没决定", "先别排进", "暂缓", "已否决", "不纳入本次"]):
        return "Decision", "deferred"
    if any(k in role for k in ["确认", "店主", "客户"]) and not any(k in text for k in ["建议"]):
        return "Constraint", "active"
    if any(k in text for k in ["必须", "只能", "不得", "不能", "禁止", "不做"]) and "建议" not in text:
        return "Constraint", "active"
    if "建议" in text or any(k in role for k in ["技术讨论", "成本讨论", "快速交付", "控制成本"]):
        return "Proposal", "active"
    return "Fact", "active"


def detect_scope(text: str) -> str:
    t = text or ""
    if ("展会" in t or "合成票据" in t or "合成图片" in t) and any(
        k in t for k in ["不用于门店", "不用于试点", "仅使用合成", "仅限展会", "范围不同"]
    ):
        return "exhibition"
    if "培训" in t and ("隔离" in t or "另一个" in t):
        return "training"
    return "default"


def parse_material(branch_id: str, material: str) -> list[dict]:
    items: list[dict] = []
    for idx, line in enumerate((material or "").splitlines(), start=1):
        raw = line.strip()
        if not raw:
            continue
        m = LINE_RE.match(raw)
        if m:
            code = m.group("code")
            role = m.group("role").strip()
            text = m.group("text").strip()
        else:
            code = f"M{idx}"
            role = ""
            text = raw
        item_type, status = detect_type(role, text)
        items.append(
            {
                "id": f"{branch_id}-{code}",
                "code": code,
                "branch": branch_id,
                "role": role,
                "type": item_type,
                "status": status,
                "text": text,
                "quote": raw,
                "line": idx,
                "scope": detect_scope(text),
            }
        )
    return items


def extract_all(state: dict) -> dict:
    items = {}
    for bid in ("A", "B"):
        branch = state.get("branches", {}).get(bid, {})
        items[bid] = parse_material(bid, branch.get("material", ""))
    state["items"] = items
    return state


def _scope_mismatch(constraint_scope: str, item_scope: str) -> tuple[bool, str]:
    if item_scope == "exhibition" and "门店" in (constraint_scope or ""):
        return True, "展会演示版与门店试点适用范围不同，不应阻断试点，也不得进入试点任务"
    if item_scope == "training" and any(k in (constraint_scope or "") for k in ["门店", "生产"]):
        return True, "培训环境数据隔离，不适用于当前生产或试点范围"
    return False, ""


def _result(constraint, item, verdict, reason, evidence_quote=""):
    return {
        "constraint_id": constraint["id"],
        "constraint_code": constraint.get("code", ""),
        "item_id": item["id"],
        "item_code": item.get("code", item["id"]),
        "branch": item.get("branch", ""),
        "verdict": verdict,
        "reason": reason,
        "evidence_quote": evidence_quote,
        "source": "rule",
    }


def _first_match(sentences: list[str], fn):
    for s in sentences:
        if fn(s):
            return s
    return ""


def rule_check_item(constraint: dict, item: dict) -> dict:
    text = item.get("text") or ""
    sents = split_sentences(text) or [text]
    if item.get("status") == "deferred":
        return _result(constraint, item, "not_applicable", "该项已明确暂缓，不进入本次迭代", "")
    mismatch, why = _scope_mismatch(constraint.get("scope", ""), item.get("scope", "default"))
    if mismatch:
        return _result(constraint, item, "not_applicable", why, "")
    rule = constraint.get("rule") or "generic"

    if rule == "no_original_upload":
        bad = _first_match(
            sents,
            lambda s: (
                bool(re.search(r"原图|原始图片|票据图片|原始票据", s))
                and bool(re.search(r"上传|发给|发送|传给|传至|传到|传往|发往|同步|外发|拷贝|复制", s))
                and bool(re.search(r"云端|云|远程|服务器|网络|联网|公网|门店外|其他设备|外部", s))
                and not bool(re.search(r"不上传|不得上传|不能上传|禁止上传|不发送|不传给|不外发|不出店|不传出门店|仅保存在|只保存在|留在本地|仅存本地", s))
            ),
        )
        if bad:
            return _result(constraint, item, "violated", "该步骤会把票据原图发往门店外部或云端，违反原图不出店约束", bad)
        good = _first_match(
            sents,
            lambda s: bool(
                re.search(r"本机|本地|门店电脑", s) and re.search(r"识别|处理|保存|核对|OCR", s)
                or re.search(r"原图.{0,6}(不出店|不传出门店|仅保存在)", s)
            ),
        )
        if good:
            return _result(constraint, item, "satisfied", "识别与存储保留在本机或门店内，不涉及原图外发", good)
        return _result(constraint, item, "not_applicable", "该建议未涉及原图流转", "")

    if rule == "offline_recognition":
        bad = _first_match(
            sents,
            lambda s: bool(re.search(r"(必须|只能|需要).{0,6}(联网|在线).{0,6}(才能)?识别|断网.{0,4}(无法|不能|不支持).{0,4}识别", s)),
        )
        if bad:
            return _result(constraint, item, "violated", "该步骤依赖联网才能识别，违反断网可识别约束", bad)
        good = _first_match(sents, lambda s: bool(re.search(r"(断网|离线|本机|本地).{0,12}(识别|OCR)", s)))
        if good:
            return _result(constraint, item, "satisfied", "明确支持断网或本地/本机识别", good)
        return _result(constraint, item, "not_applicable", "该建议未涉及断网识别能力", "")

    if rule == "daily_csv":
        good = _first_match(sents, lambda s: bool(re.search(r"CSV|csv", s) and re.search(r"导出|输出|下载|保存", s)))
        if good:
            return _result(constraint, item, "satisfied", "明确支持 CSV 导出", good)
        bad = _first_match(sents, lambda s: bool(re.search(r"(不|无需|暂不).{0,4}(支持|做)?(导出|CSV|csv)", s)))
        if bad:
            return _result(constraint, item, "violated", "该建议不支持或取消了 CSV 导出", bad)
        return _result(constraint, item, "not_applicable", "该建议未涉及导出能力，约束将写入验收条件", "")

    if rule == "one_slot":
        bad = _first_match(
            sents,
            lambda s: bool(
                re.search(r"(各自|分别).{0,16}(维护|确认|可用时段|余量|名额)|(晚上|事后|定时).{0,10}同步.{0,10}(订单|时段)", s)
            ),
        )
        if bad:
            return _result(constraint, item, "violated", "两个入口各自确认或事后同步，会产生同一时段被重复占用的风险", bad)
        good = _first_match(
            sents,
            lambda s: bool(re.search(r"(共享|同一|统一).{0,6}预约表|原子校验|(同一技师.{0,6}同一时段).{0,12}(唯一|原子|约束|锁)", s)),
        )
        if good:
            return _result(constraint, item, "satisfied", "通过共享预约表和原子校验共同占用名额", good)
        return _result(constraint, item, "not_applicable", "该建议未涉及时段占用机制", "")

    if rule == "dedupe_request":
        good = _first_match(sents, lambda s: bool(re.search(r"请求编号|幂等|去重", s)))
        if good:
            return _result(constraint, item, "satisfied", "明确使用请求编号去重或幂等控制", good)
        bad = _first_match(
            sents,
            lambda s: bool(
                re.search(r"(不做|无需|不支持).{0,4}(去重|幂等)", s)
                or re.search(
                    r"(各自|分别).{0,16}(维护|确认|可用时段|余量|名额|订单)|(晚上|事后|定时).{0,10}同步.{0,10}(订单|时段)",
                    s,
                )
            ),
        )
        if bad:
            return _result(
                constraint,
                item,
                "violated",
                "各入口先各自确认、事后同步订单，可能在同步前为同一预约请求生成多个订单",
                bad,
            )
        return _result(constraint, item, "not_applicable", "该建议未涉及重复请求处理", "")

    if rule == "sms_after_commit":
        bad = _first_match(
            sents,
            lambda s: bool(
                re.search(r"短信", s)
                and re.search(r"立即|马上|先发|点击提交", s)
                and re.search(r"发送|发", s)
                and re.search(r"失败|再解释|先", s)
            ),
        )
        if bad:
            return _result(constraint, item, "violated", "短信在落库前发送，写入失败时会出现成功通知但无订单", bad)
        good = _first_match(sents, lambda s: bool(re.search(r"落库后|成功后.{0,8}发|持久化成功|事务提交后", s)))
        if good:
            return _result(constraint, item, "satisfied", "确认短信在预约成功落库后发出", good)
        if re.search(r"短信", text) and re.search(r"重试", text) and re.search(r"沿用原订单号|原订单", text):
            sent = _first_match(sents, lambda s: "重试" in s)
            return _result(constraint, item, "satisfied", "短信失败重试沿用原订单号，不改变落库后发送时序，也不重复下单", sent)
        return _result(constraint, item, "not_applicable", "该建议未涉及短信发送时序", "")

    if rule == "no_payment":
        if re.search(r"不做|暂不|不支持|禁止|不包含", text) and re.search(r"收款|支付|付款", text):
            sent = _first_match(sents, lambda s: bool(re.search(r"收款|支付|付款", s)))
            return _result(constraint, item, "satisfied", "明确本轮不做在线收款", sent)
        bad = _first_match(sents, lambda s: bool(re.search(r"在线收款|在线支付|发起支付|聚合支付|接入支付", s)))
        if bad:
            return _result(constraint, item, "violated", "该建议引入在线收款，超出本轮范围", bad)
        return _result(constraint, item, "not_applicable", "该建议未涉及支付能力", "")

    return _result(constraint, item, "not_applicable", "该约束由平台语义复核进一步判断", "")


def make_conflict(constraint: dict, item: dict, verdict: str, reason: str, evidence_quote: str, source: str = "rule") -> dict:
    severity = "blocking" if verdict == "violated" else "review"
    return {
        "id": f"conf-{constraint['id']}-{item['id']}",
        "constraint_id": constraint["id"],
        "constraint_code": constraint.get("code", ""),
        "constraint_text": constraint["text"],
        "constraint_quote": constraint.get("quote", ""),
        "item_id": item["id"],
        "item_code": item.get("code", item["id"]),
        "branch": item.get("branch", ""),
        "verdict": verdict,
        "severity": severity,
        "title": f"{constraint.get('code', '约束')} {constraint['text']} × {item.get('code', item['id'])}",
        "summary": reason,
        "evidence_quote": evidence_quote,
        "left_quote": item.get("quote") or item.get("text", ""),
        "proposed_text": item.get("text", ""),
        "source": source,
        "status": "pending",
        "resolution": None,
    }


def local_review(state: dict) -> tuple[list[dict], list[dict]]:
    constraints = state.get("baseline", {}).get("constraints", [])
    items = [it for branch_items in state.get("items", {}).values() for it in branch_items]
    checks: list[dict] = []
    conflicts: list[dict] = []
    for c in constraints:
        for it in items:
            chk = rule_check_item(c, it)
            checks.append(chk)
            if chk["verdict"] in ("violated", "insufficient"):
                conflicts.append(
                    make_conflict(c, it, chk["verdict"], chk["reason"], chk["evidence_quote"], source="rule")
                )
    return checks, conflicts


def acceptance_for(constraint: dict) -> str:
    rule = constraint.get("rule") or "generic"
    mapping = {
        "no_original_upload": "断网与恢复网络后均无票据原图外发，原图仅保存在门店电脑。",
        "offline_recognition": "断网状态下可完成票据识别。",
        "daily_csv": "支持按日导出 CSV 汇总。",
        "one_slot": "两个入口合计，同一技师同一时段至多一个有效预约。",
        "dedupe_request": "同一客户重复提交同一请求仅生成一个订单。",
        "sms_after_commit": "预约成功落库后才发送确认短信，短信失败重试沿用原订单号且不重复下单。",
        "no_payment": "本轮不包含在线收款功能。",
    }
    return mapping.get(rule, f"满足约束：{constraint.get('text', '')}")


def compute_merge(state: dict, rechecked: bool = True) -> dict:
    constraints = state.get("baseline", {}).get("constraints", [])
    items_flat = [it for branch_items in state.get("items", {}).values() for it in branch_items]
    items_by_id = {it["id"]: it for it in items_flat}
    review = state.get("review") or {}
    conflicts = review.get("conflicts", [])
    resolutions = state.get("resolutions", [])
    decisions = state.get("decisions", [])

    def latest_resolution(conflict_id: str):
        found = [r for r in resolutions if r.get("conflict_id") == conflict_id]
        return found[-1] if found else None

    def latest_decision(item_id: str):
        found = [d for d in decisions if d.get("item_id") == item_id]
        return found[-1] if found else None

    conflicts_by_item: dict[str, list[dict]] = {}
    for conf in conflicts:
        conflicts_by_item.setdefault(conf["item_id"], []).append(conf)

    blocked = []
    pending_steps = []
    excluded = []
    deferred = []
    out_of_scope = []
    final_texts: dict[str, str] = {}
    adopted_notes: dict[str, str] = {}
    modified_ids: set[str] = set()
    kept_warnings = []

    for it in items_flat:
        item_id = it["id"]
        item_conflicts = conflicts_by_item.get(item_id, [])

        if it.get("status") == "deferred":
            deferred.append({"code": it.get("code"), "branch": it.get("branch"), "text": it.get("text"), "reason": "原始材料明确暂缓"})
            continue

        # Steps explicitly outside the current scope never enter the pilot task and need no extra confirmation.
        original_scope = detect_scope(it.get("text", ""))
        out_scope_reason = ""
        for c in constraints:
            mismatch, why = _scope_mismatch(c.get("scope", ""), original_scope)
            if mismatch:
                out_scope_reason = why
                break
        if out_scope_reason:
            out_of_scope.append(
                {
                    "code": it.get("code"),
                    "branch": it.get("branch"),
                    "text": it.get("text", ""),
                    "reason": out_scope_reason,
                }
            )
            continue

        item_blocked_before = len(blocked)
        removal_action = None
        removal_reason = ""
        modified_text = None
        modified_note = ""

        for conf in item_conflicts:
            res = latest_resolution(conf["id"])
            if not res:
                blocked.append(
                    {
                        "conflict_id": conf["id"],
                        "item_id": item_id,
                        "code": it.get("code"),
                        "reason": "冲突尚未裁决" if conf.get("severity") == "blocking" else "证据不足，待人工核实",
                    }
                )
                continue
            action = res.get("action")
            if action in ("exclude", "defer"):
                removal_action = action
                removal_reason = res.get("note") or res.get("reason") or ("人工裁决暂缓" if action == "defer" else "人工裁决排除")
            elif action == "modify":
                replacement = (res.get("replacement_text") or "").strip()
                if not replacement:
                    blocked.append(
                        {
                            "conflict_id": conf["id"],
                            "item_id": item_id,
                            "code": it.get("code"),
                            "reason": "修改内容为空",
                        }
                    )
                else:
                    modified_text = replacement
                    modified_note = res.get("note") or res.get("reason") or ""
            elif action == "keep":
                if conf.get("verdict") == "violated":
                    blocked.append(
                        {
                            "conflict_id": conf["id"],
                            "item_id": item_id,
                            "code": it.get("code"),
                            "reason": "保留原步骤与锁定约束冲突，需修改约束或改为排除/修改/暂缓",
                        }
                    )
                else:
                    kept_warnings.append(conf["id"])

        if removal_action:
            payload = {
                "code": it.get("code"),
                "branch": it.get("branch"),
                "text": it.get("text"),
                "reason": removal_reason,
            }
            if removal_action == "defer":
                deferred.append(payload)
            else:
                excluded.append(payload)
            continue

        decision = latest_decision(item_id)
        explicit_adopt = modified_text is not None or (decision and decision.get("action") == "adopt")

        if decision and decision.get("action") == "defer":
            deferred.append(
                {
                    "code": it.get("code"),
                    "branch": it.get("branch"),
                    "text": modified_text or it.get("text", ""),
                    "reason": decision.get("note") or "用户确认暂缓",
                }
            )
            continue
        if decision and decision.get("action") == "exclude":
            excluded.append(
                {
                    "code": it.get("code"),
                    "branch": it.get("branch"),
                    "text": modified_text or it.get("text", ""),
                    "reason": decision.get("note") or "用户确认排除",
                }
            )
            continue

        if not explicit_adopt:
            # Unresolved conflicts are already represented as blockers; keep the step visible as pending confirmation.
            if not item_conflicts or len(blocked) == item_blocked_before:
                pending_steps.append(
                    {
                        "item_id": item_id,
                        "code": it.get("code"),
                        "branch": it.get("branch"),
                        "text": modified_text or it.get("text", ""),
                        "reason": "建议尚未经用户确认，不能自动进入执行稿",
                    }
                )
            continue

        final_texts[item_id] = modified_text if modified_text is not None else it.get("text", "")
        if modified_text is not None:
            modified_ids.add(item_id)
        if modified_note:
            adopted_notes[item_id] = modified_note
        elif decision and decision.get("note"):
            adopted_notes[item_id] = decision.get("note")

    # Final validation: every adopted step is checked against every locked constraint again.
    final_checks = []
    for item_id, text in list(final_texts.items()):
        item = items_by_id.get(item_id)
        if not item:
            continue
        pseudo = dict(item)
        pseudo["text"] = text
        scope = detect_scope(text)
        pseudo["scope"] = scope
        mismatch_any = False
        for c in constraints:
            bad_scope, why = _scope_mismatch(c.get("scope", ""), scope)
            if bad_scope:
                mismatch_any = True
                final_checks.append(_result(c, pseudo, "not_applicable", why, ""))
                continue
            chk = rule_check_item(c, pseudo)
            final_checks.append(chk)
            if chk["verdict"] == "violated":
                blocked.append(
                    {
                        "conflict_id": f"final-{c['id']}-{item_id}",
                        "item_id": item_id,
                        "code": item.get("code"),
                        "reason": f"重检仍违反约束：{c.get('text')}，依据：{chk.get('evidence_quote')}",
                    }
                )
        if mismatch_any:
            out_of_scope.append(
                {
                    "code": item.get("code"),
                    "branch": item.get("branch"),
                    "text": text,
                    "reason": "适用范围不同，不进入当前交付任务",
                }
            )
            final_texts.pop(item_id, None)

    # Dedupe blockers by conflict_id + item_id while preserving order.
    seen = set()
    uniq_blocked = []
    for b in blocked:
        key = (b.get("conflict_id"), b.get("item_id"))
        if key not in seen:
            seen.add(key)
            uniq_blocked.append(b)

    adopted_steps = []
    for item_id, text in final_texts.items():
        item = items_by_id[item_id]
        adopted_steps.append(
            {
                "item_id": item_id,
                "code": item.get("code"),
                "branch": item.get("branch"),
                "text": text,
                "original_text": item.get("text", ""),
                "modified": item_id in modified_ids,
                "note": adopted_notes.get(item_id, ""),
            }
        )
    order = {"A": 0, "B": 1}
    adopted_steps.sort(key=lambda s: (order.get(s["branch"], 9), s["code"] or ""))

    acceptance = [{"constraint_id": c["id"], "code": c.get("code", ""), "text": acceptance_for(c)} for c in constraints]

    for conf in conflicts:
        res = latest_resolution(conf["id"])
        if not res:
            conf["status"] = "pending"
            conf["resolution"] = None
        else:
            conf["resolution"] = res
            if res.get("action") in ("exclude", "defer"):
                conf["status"] = "resolved"
            else:
                still_blocked = any(b.get("item_id") == conf["item_id"] for b in uniq_blocked)
                conf["status"] = "blocked" if still_blocked else "resolved"

    merge = {
        "valid": bool(state.get("review")) and len(uniq_blocked) == 0 and len(pending_steps) == 0,
        "rechecked": bool(rechecked),
        "blocked_steps": uniq_blocked,
        "pending_steps": pending_steps,
        "adopted_steps": adopted_steps,
        "acceptance": acceptance,
        "deferred": deferred,
        "excluded": excluded,
        "out_of_scope": out_of_scope,
        "final_checks": final_checks,
        "updated_at": now_iso(),
    }
    state["merge"] = merge
    return merge