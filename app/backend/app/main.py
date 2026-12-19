import copy
import uuid
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles

from .config import APP_ROOT, get_settings
from .export import DEFAULT_SELECTION, refresh_handoff
from .platform_client import PlatformClient, PlatformError
from .review import run_review
from .rules import compute_merge, extract_all, new_id
from .schemas import (
    BaselineUpdate,
    BranchUpdate,
    DecisionsUpdate,
    HandoffSelection,
    ResolveIn,
    ResetIn,
    SnapshotIn,
)
from .seed import build_project_state, create_snapshot, load_scenarios, seed_database
from .store import Database, now_iso


STATE_SCHEMA_VERSION = 2


def blank_merge() -> dict:
    return {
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
    }


def normalize_state(state: dict) -> dict:
    """Backfill fields added after the first store format without dropping user data."""
    state.setdefault("baseline", {})
    state["baseline"].setdefault("version", 1)
    state["baseline"].setdefault("confirmed", True)
    state["baseline"].setdefault("constraints", [])
    state["baseline"].setdefault("history", [])
    state.setdefault("branches", {})
    state.setdefault("items", {})
    state.setdefault("review", None)
    state.setdefault("resolutions", [])
    state.setdefault("decisions", [])
    state.setdefault("snapshots", [])
    merge = state.setdefault("merge", {})
    for key, value in blank_merge().items():
        merge.setdefault(key, copy.deepcopy(value))
    handoff = state.setdefault("handoff", {})
    handoff.setdefault("selection", dict(DEFAULT_SELECTION))
    handoff.setdefault("markdown", "")
    handoff.setdefault("stats", {})
    handoff.setdefault("draft", True)
    handoff.setdefault("snapshot_id", None)
    return state


def create_app(db_path: str | None = None, settings: dict | None = None, seed: bool = True) -> FastAPI:
    app_settings = settings or get_settings()
    db = Database(db_path or app_settings["db_path"])
    if seed:
        seed_database(db)
    client = PlatformClient(app_settings)

    app = FastAPI(title="ThreadMind API", version="0.1.0")
    app.state.db = db
    app.state.settings = app_settings
    app.state.client = client

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    def save(state: dict) -> None:
        db.save_project(state["project"]["id"], state)

    def load(project_id: str) -> dict:
        state = db.get_project(project_id)
        if not state:
            raise HTTPException(status_code=404, detail=f"项目不存在：{project_id}")
        needs_migration = state.get("schema_version") != STATE_SCHEMA_VERSION
        normalize_state(state)
        if needs_migration:
            # Recompute with the current rule set so legacy automatic suggestions cannot
            # remain in the execution draft without explicit user confirmation.
            compute_merge(state, rechecked=bool(state.get("review")))
            refresh_handoff(state)
            state["schema_version"] = STATE_SCHEMA_VERSION
            save(state)
        return state

    def enrich(state: dict) -> dict:
        out = copy.deepcopy(state)
        out.pop("_created_at", None)
        out.pop("_updated_at", None)
        out["usage"] = db.list_model_runs(state["project"]["id"])
        out["platform"] = client.status()
        return out

    @app.get("/api/health")
    def health():
        return {"status": "ok", "time": now_iso()}

    @app.get("/api/bootstrap")
    def bootstrap():
        projects = db.list_projects()
        scenarios = [
            {
                "id": s["id"],
                "name": s["name"],
                "project_name": s["project_name"],
                "description": s.get("description", ""),
            }
            for s in load_scenarios()
        ]
        return {
            "projects": projects,
            "scenarios": scenarios,
            "platform": client.status(),
            "active_project_id": projects[0]["id"] if projects else None,
        }

    @app.get("/api/platform/status")
    def platform_status():
        return client.status()

    @app.get("/api/platform/models")
    async def platform_models():
        if app_settings.get("mock"):
            return {"ok": True, "models": [{"id": app_settings["model"]}], "error": None}
        try:
            models = await client.list_models()
            return {"ok": True, "models": models, "error": None}
        except PlatformError as exc:
            return {"ok": False, "models": [], "error": str(exc)}

    @app.get("/api/projects")
    def list_projects():
        return {"projects": db.list_projects()}

    @app.get("/api/projects/{project_id}")
    def get_project(project_id: str):
        return enrich(load(project_id))

    @app.post("/api/projects/{project_id}/reset")
    def reset_project(project_id: str, body: ResetIn):
        old = load(project_id)
        scenario_id = body.scenario_id or old.get("scenario_id") or "ticket-base"
        display_name = None
        if scenario_id == old.get("scenario_id"):
            display_name = old.get("project", {}).get("name")
        try:
            fresh = build_project_state(scenario_id, project_id, display_name)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        fresh["snapshots"] = old.get("snapshots", [])
        if fresh["snapshots"]:
            fresh["handoff"]["snapshot_id"] = fresh["snapshots"][-1]["id"]
        refresh_handoff(fresh)
        save(fresh)
        return enrich(fresh)

    @app.put("/api/projects/{project_id}/baseline")
    def update_baseline(project_id: str, body: BaselineUpdate):
        state = load(project_id)
        current = state.get("baseline", {}).get("constraints", [])
        new_constraints = [c.model_dump() for c in body.constraints]
        for c in new_constraints:
            if not c.get("id"):
                c["id"] = new_id("c")
            c["locked"] = bool(c.get("locked", True))
            if not c.get("quote"):
                c["quote"] = c.get("text", "")

        def signature(c: dict) -> tuple:
            return (c.get("text", "").strip(), c.get("scope", ""), c.get("rule", "generic"), bool(c.get("locked", True)))

        old_map = {c["id"]: c for c in current}
        new_map = {c["id"]: c for c in new_constraints}
        requires_confirm = False
        changes = []
        for cid, old_c in old_map.items():
            if old_c.get("locked", True):
                new_c = new_map.get(cid)
                if new_c is None or signature(old_c) != signature(new_c):
                    requires_confirm = True
                    changes.append(cid)
        if requires_confirm and not body.confirm_new_baseline:
            raise HTTPException(
                status_code=409,
                detail="修改或删除已锁定约束需要单独确认。确认后将生成新基线，并使旧复核与裁决失效。",
            )
        if [signature(c) for c in current] == [signature(c) for c in new_constraints] and len(current) == len(new_constraints):
            return enrich(state)

        version = state.get("baseline", {}).get("version", 1) + 1
        state["baseline"] = {
            "version": version,
            "confirmed": True,
            "updated_at": now_iso(),
            "constraints": new_constraints,
            "history": state.get("baseline", {}).get("history", [])
            + [{"version": version, "updated_at": now_iso(), "changes": changes, "count": len(new_constraints)}],
        }
        state["review"] = None
        state["resolutions"] = []
        state["decisions"] = []
        state["merge"] = blank_merge()
        compute_merge(state, rechecked=False)
        state["merge"]["valid"] = False
        refresh_handoff(state)
        save(state)
        return enrich(state)

    @app.put("/api/projects/{project_id}/branches/{branch_id}")
    def update_branch(project_id: str, branch_id: str, body: BranchUpdate):
        state = load(project_id)
        if branch_id not in ("A", "B"):
            raise HTTPException(status_code=400, detail="仅支持 A/B 两个分支")
        branch = state.setdefault("branches", {}).setdefault(branch_id, {"id": branch_id, "name": branch_id})
        material_changed = False
        if body.goal is not None:
            branch["goal"] = body.goal
        if body.material is not None and body.material != branch.get("material", ""):
            branch["material"] = body.material
            material_changed = True
        if material_changed:
            extract_all(state)
            state["review"] = None
            state["resolutions"] = []
            state["decisions"] = []
            state["merge"] = blank_merge()
            refresh_handoff(state)
        save(state)
        out = enrich(state)
        out["material_changed"] = material_changed
        return out

    @app.post("/api/projects/{project_id}/extract")
    def extract_project(project_id: str):
        state = load(project_id)
        extract_all(state)
        state["review"] = None
        state["resolutions"] = []
        state["decisions"] = []
        state["merge"] = blank_merge()
        refresh_handoff(state)
        save(state)
        return enrich(state)

    @app.post("/api/projects/{project_id}/review")
    async def review_project(project_id: str):
        state = load(project_id)
        if not state.get("items"):
            extract_all(state)
        await run_review(state, client, db=db, project_id=project_id)
        refresh_handoff(state)
        save(state)
        return enrich(state)

    @app.post("/api/projects/{project_id}/conflicts/{conflict_id}/resolve")
    def resolve_conflict(project_id: str, conflict_id: str, body: ResolveIn):
        state = load(project_id)
        review = state.get("review") or {}
        conflicts = review.get("conflicts", [])
        conf = next((c for c in conflicts if c["id"] == conflict_id), None)
        if not conf:
            raise HTTPException(status_code=404, detail=f"冲突不存在：{conflict_id}")
        if body.action == "modify" and not (body.replacement_text or "").strip():
            raise HTTPException(status_code=400, detail="选择修改时，需要填写替代步骤。")
        resolution = {
            "id": f"res-{uuid.uuid4().hex[:8]}",
            "conflict_id": conflict_id,
            "action": body.action,
            "note": body.note.strip(),
            "reason": body.reason.strip(),
            "replacement_text": (body.replacement_text or "").strip() or None,
            "created_at": now_iso(),
            "resolved_by": "user",
        }
        state.setdefault("resolutions", []).append(resolution)
        compute_merge(state, rechecked=True)
        refresh_handoff(state)
        save(state)
        return enrich(state)

    @app.put("/api/projects/{project_id}/decisions")
    def update_item_decisions(project_id: str, body: DecisionsUpdate):
        state = load(project_id)
        item_ids = {
            it["id"] for branch_items in state.get("items", {}).values() for it in branch_items
        }
        for decision in body.decisions:
            if decision.item_id not in item_ids:
                raise HTTPException(status_code=404, detail=f"条目不存在：{decision.item_id}")
            state.setdefault("decisions", []).append(
                {
                    "item_id": decision.item_id,
                    "action": decision.action,
                    "note": decision.note.strip(),
                    "created_at": now_iso(),
                    "decided_by": "user",
                }
            )
        compute_merge(state, rechecked=bool(state.get("review")))
        refresh_handoff(state)
        save(state)
        return enrich(state)

    @app.post("/api/projects/{project_id}/recheck")
    def recheck_project(project_id: str):
        state = load(project_id)
        compute_merge(state, rechecked=True)
        refresh_handoff(state)
        save(state)
        return enrich(state)

    @app.put("/api/projects/{project_id}/handoff/selection")
    def update_handoff_selection(project_id: str, body: HandoffSelection):
        state = load(project_id)
        selection = body.model_dump()
        selection["include_constraints"] = True
        state.setdefault("handoff", {})["selection"] = selection
        refresh_handoff(state)
        save(state)
        return enrich(state)

    @app.post("/api/projects/{project_id}/snapshots")
    def save_snapshot(project_id: str, body: SnapshotIn):
        state = load(project_id)
        # Freeze exactly the current preview text. Only generate it if it has not been built yet.
        if not state.get("handoff", {}).get("markdown"):
            refresh_handoff(state)
        snap = create_snapshot(state, body.label)
        save(state)
        out = enrich(state)
        out["created_snapshot"] = snap
        return out

    @app.get("/api/projects/{project_id}/handoff.md")
    def get_handoff_md(project_id: str):
        state = load(project_id)
        # Reading the download must not regenerate timestamps or drift from the preview source.
        if not state.get("handoff", {}).get("markdown"):
            refresh_handoff(state)
            save(state)
        return PlainTextResponse(
            state["handoff"]["markdown"],
            media_type="text/markdown; charset=utf-8",
            headers={"Content-Disposition": 'inline; filename="threadmind-handoff.md"'},
        )

    @app.get("/api/projects/{project_id}/usage")
    def get_usage(project_id: str):
        load(project_id)
        runs = db.list_model_runs(project_id)
        return {
            "runs": runs,
            "totals": {
                "calls": len(runs),
                "ok": len([r for r in runs if r["status"] == "ok"]),
                "prompt_tokens": sum(r["prompt_tokens"] or 0 for r in runs),
                "completion_tokens": sum(r["completion_tokens"] or 0 for r in runs),
                "total_tokens": sum(r["total_tokens"] or 0 for r in runs),
                "latency_ms": sum(r["latency_ms"] or 0 for r in runs),
            },
        }

    dist = APP_ROOT / "frontend" / "dist"
    if (dist / "index.html").exists():
        assets = dist / "assets"
        if assets.exists():
            app.mount("/assets", StaticFiles(directory=str(assets)), name="assets")

        @app.get("/{full_path:path}")
        def spa(full_path: str):
            if full_path.startswith("api/"):
                raise HTTPException(status_code=404)
            target = dist / full_path
            if full_path and target.exists() and target.is_file():
                return FileResponse(target)
            return FileResponse(dist / "index.html")

    return app


app = create_app()
