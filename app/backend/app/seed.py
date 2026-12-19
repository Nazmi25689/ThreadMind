import copy
import json
import uuid

from .config import FIXTURES_PATH
from .export import DEFAULT_SELECTION, refresh_handoff
from .rules import compute_merge, extract_all
from .store import now_iso

PROJECT_SEEDS = [
    ("demo-ticket", "ticket-base", None),
    ("demo-exhibition", "ticket-exhibition", "门店票据助手 · 展会反例"),
    ("demo-appointment", "appointment", None),
]


def load_scenarios() -> list[dict]:
    with open(FIXTURES_PATH, "r", encoding="utf-8") as fh:
        data = json.load(fh)
    return data.get("scenarios", [])


def get_scenario(scenario_id: str) -> dict:
    for s in load_scenarios():
        if s["id"] == scenario_id:
            return copy.deepcopy(s)
    raise KeyError(f"未知场景：{scenario_id}")


def build_project_state(scenario_id: str, project_id: str, display_name: str | None = None) -> dict:
    scenario = get_scenario(scenario_id)
    state = {
        "project": {
            "id": project_id,
            "name": display_name or scenario["project_name"],
            "description": scenario.get("description", ""),
            "scenario_id": scenario_id,
            "scenario_name": scenario["name"],
            "preset_note": scenario.get("preset_note", ""),
        },
        "scenario_id": scenario_id,
        "description": scenario.get("description", ""),
        "baseline": {
            "version": 1,
            "confirmed": True,
            "updated_at": now_iso(),
            "constraints": copy.deepcopy(scenario.get("baseline", [])),
        },
        "branches": {
            bid: {
                "id": bid,
                "name": b.get("name", bid),
                "goal": b.get("goal", ""),
                "material": b.get("material", ""),
                "messages": [],
            }
            for bid, b in scenario.get("branches", {}).items()
        },
        "items": {},
        "review": None,
        "resolutions": [],
        "decisions": [],
        "merge": {
            "valid": False,
            "rechecked": False,
            "blocked_steps": [],
            "pending_steps": [],
            "adopted_steps": [],
            "acceptance": [],
            "deferred": [],
            "excluded": [],
            "out_of_scope": [],
            "final_checks": [],
        },
        "handoff": {
            "selection": dict(DEFAULT_SELECTION),
            "markdown": "",
            "stats": {},
            "draft": True,
            "snapshot_id": None,
        },
        "snapshots": [],
    }
    extract_all(state)
    compute_merge(state, rechecked=False)
    state["merge"]["valid"] = False
    refresh_handoff(state)
    return state


def seed_database(db) -> None:
    existing = {p["id"] for p in db.list_projects()}
    for project_id, scenario_id, display_name in PROJECT_SEEDS:
        if project_id in existing:
            continue
        state = build_project_state(scenario_id, project_id, display_name)
        db.create_project(project_id, state)


def create_snapshot(state: dict, label: str = "") -> dict:
    snapshots = state.setdefault("snapshots", [])
    handoff = state.setdefault("handoff", {})
    seq = len(snapshots) + 1
    snap_id = f"v{seq}"
    merge = state.get("merge") or {}
    review = state.get("review") or {}
    resolutions = state.get("resolutions", [])
    markdown = handoff.get("markdown", "")
    if not markdown:
        refresh_handoff(state)
        markdown = handoff.get("markdown", "")
    snap = {
        "id": snap_id,
        "created_at": now_iso(),
        "label": label.strip() or f"版本 {seq}",
        "markdown": markdown,
        "stats": {"chars": len(markdown), "lines": len(markdown.splitlines())},
        "baseline_version": state.get("baseline", {}).get("version", 1),
        "valid": bool(merge.get("valid")),
        "draft": not bool(merge.get("valid")),
        "review_mode": review.get("mode"),
        "review_model": review.get("model"),
        "adopted_count": len(merge.get("adopted_steps", [])),
        "constraint_count": len(state.get("baseline", {}).get("constraints", [])),
        "resolutions": copy.deepcopy(resolutions),
        "accepted_steps": copy.deepcopy(merge.get("adopted_steps", [])),
        "acceptance": copy.deepcopy(merge.get("acceptance", [])),
        "deferred": copy.deepcopy(merge.get("deferred", [])),
        "excluded": copy.deepcopy(merge.get("excluded", [])),
        "selection": copy.deepcopy(handoff.get("selection", DEFAULT_SELECTION)),
    }
    snapshots.append(snap)
    handoff["snapshot_id"] = snap_id
    return snap
