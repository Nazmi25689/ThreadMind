from typing import Literal, Optional
from pydantic import BaseModel


class ConstraintIn(BaseModel):
    id: str
    code: str = ""
    text: str
    quote: str = ""
    scope: str = "门店试点"
    locked: bool = True
    rule: str = "generic"


class BaselineUpdate(BaseModel):
    constraints: list[ConstraintIn]
    confirm_new_baseline: bool = False


class BranchUpdate(BaseModel):
    goal: Optional[str] = None
    material: Optional[str] = None


class ResolveIn(BaseModel):
    action: Literal["keep", "exclude", "modify", "defer"]
    note: str = ""
    reason: str = ""
    replacement_text: Optional[str] = None
    confirmed_constraint_change: bool = False


class ItemDecisionIn(BaseModel):
    item_id: str
    action: Literal["adopt", "defer", "exclude"]
    note: str = ""


class DecisionsUpdate(BaseModel):
    decisions: list[ItemDecisionIn]


class HandoffSelection(BaseModel):
    include_constraints: bool = True
    include_decisions: bool = True
    include_acceptance: bool = True
    include_deferred: bool = False


class SnapshotIn(BaseModel):
    label: str = ""


class ResetIn(BaseModel):
    scenario_id: Optional[str] = None