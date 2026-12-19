from .store import now_iso

DEFAULT_SELECTION = {
    "include_constraints": True,
    "include_decisions": True,
    "include_acceptance": True,
    "include_deferred": False,
}

ACTION_LABEL = {
    "keep": "保留原步骤",
    "exclude": "排除",
    "modify": "修改",
    "defer": "暂缓",
}


def source_label(branch: str, code: str) -> str:
    # Some imported conversations already include the branch in the item code.
    return code if code.startswith(branch) else branch + code


def handoff_stats(markdown: str) -> dict:
    return {"chars": len(markdown), "lines": len(markdown.splitlines())}


def build_handoff_markdown(state: dict, selection: dict | None = None, draft: bool | None = None) -> str:
    selection = {**DEFAULT_SELECTION, **(selection or {})}
    project = state.get("project", {})
    baseline = state.get("baseline", {})
    constraints = baseline.get("constraints", [])
    merge = state.get("merge") or {}
    review = state.get("review") or {}
    resolutions = state.get("resolutions", [])
    is_draft = (not merge.get("valid", False)) if draft is None else draft

    lines: list[str] = []
    lines.append(f"# ThreadMind 续聊摘要 · {project.get('name', '未命名项目')}")
    lines.append("")
    meta = f"> 要求版本 v{baseline.get('version', 1)} · 生成时间 {now_iso()}"
    if is_draft:
        meta += " · **草稿：还有内容未确认，请不要按这份草稿执行。**"
    lines.append(meta)
    if selection.get("include_decisions"):
        lines.append("> 请遵守以下要求，只采用我已确认的建议。")
    lines.append("")

    # Locked constraints can never be silently dropped.
    lines.append("## 1. 必须遵守的要求（已锁定约束）")
    lines.append("")
    if constraints:
        for idx, c in enumerate(constraints, start=1):
            code = f"{c.get('code')} · " if c.get("code") else ""
            lock = "（锁定）" if c.get("locked", True) else ""
            lines.append(f"{idx}. **{code}{c.get('text', '')}**{lock}")
    else:
        lines.append("- 暂无已确认的要求。")
    lines.append("")

    if selection.get("include_decisions", True):
        lines.append("## 2. 已采纳步骤")
        lines.append("")
        adopted = merge.get("adopted_steps", [])
        if is_draft and not merge.get("rechecked"):
            lines.append("- 还没有完成检查，请先确认建议。")
        elif is_draft and merge.get("pending_steps"):
            lines.append(f"- 尚有 {len(merge.get('pending_steps', []))} 条建议待确认。")
        elif adopted:
            for idx, step in enumerate(adopted, start=1):
                tag = source_label(step.get("branch") or "", step.get("code") or "")
                mod = "·修改" if step.get("modified") else ""
                label = f"[{tag}{mod}] " if tag else ""
                lines.append(f"{idx}. {label}{step.get('text', '')}")
        else:
            lines.append("- 暂无已采纳步骤。")
        lines.append("")

    if selection.get("include_acceptance", True):
        lines.append("## 3. 如何检查是否完成（验收条件）")
        lines.append("")
        acceptance = merge.get("acceptance", [])
        if acceptance:
            for item in acceptance:
                code = f"{item.get('code')} " if item.get("code") else ""
                lines.append(f"- [ ] {code}{item.get('text', '')}")
        else:
            lines.append("- [ ] 逐条检查是否满足以上要求。")
        lines.append("")

    if selection.get("include_deferred"):
        deferred = merge.get("deferred", [])
        if deferred:
            lines.append("## 4. 暂缓项（暂时不做的事）")
            lines.append("")
            for item in deferred:
                label = source_label(item.get("branch") or "", item.get("code") or "")
                reason = f" —— {item.get('reason')}" if item.get("reason") else ""
                lines.append(f"- [{label}] {item.get('text', '')}{reason}")
            lines.append("")

    # Compact adjudication log for traceability, never the raw discussion.
    conflict_log = []
    conf_map = {c["id"]: c for c in review.get("conflicts", [])}
    for r in resolutions:
        conf = conf_map.get(r.get("conflict_id"))
        if not conf:
            continue
        label = source_label(conf.get("branch") or "", conf.get("item_code") or "")
        act = ACTION_LABEL.get(r.get("action"), r.get("action"))
        note = r.get("note") or r.get("reason") or ""
        extra = f"：{note}" if note else ""
        conflict_log.append(f"- {label} 对「{conf.get('constraint_text', '')}」→ {act}{extra}")
    if conflict_log:
        lines.append("## 4. 我做过的选择" if not (selection.get("include_deferred") and merge.get("deferred")) else "## 5. 我做过的选择")
        lines.append("")
        lines.extend(conflict_log)
        lines.append("")

    return "\n".join(lines).rstrip() + "\n"


def refresh_handoff(state: dict) -> dict:
    handoff = state.setdefault("handoff", {})
    selection = {**DEFAULT_SELECTION, **handoff.get("selection", {})}
    # Locked constraints are always included.
    selection["include_constraints"] = True
    markdown = build_handoff_markdown(state, selection)
    merge = state.get("merge") or {}
    handoff.update(
        {
            "selection": selection,
            "markdown": markdown,
            "stats": handoff_stats(markdown),
            "draft": not merge.get("valid", False),
            "updated_at": now_iso(),
        }
    )
    return handoff
