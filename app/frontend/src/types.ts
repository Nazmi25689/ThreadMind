export type PageKey = 'workbench' | 'review' | 'handoff' | 'search' | 'canvas' | 'history'

export interface PlatformInfo {
  base_url: string
  model: string
  key_configured: boolean
  mock: boolean
  mode: 'platform' | 'mock' | 'local' | string
  prompt_version: string
  review_max_tokens?: number
}

export interface ProjectSummary {
  id: string
  name: string
  description: string
  scenario_id: string
  created_at: string
  updated_at: string
  baseline_version: number
  snapshot_count: number
}

export interface ScenarioSummary {
  id: string
  name: string
  project_name: string
  description: string
}

export interface BootstrapData {
  projects: ProjectSummary[]
  scenarios: ScenarioSummary[]
  platform: PlatformInfo
  active_project_id: string | null
}

export interface Constraint {
  id: string
  code: string
  text: string
  quote: string
  scope: string
  locked: boolean
  rule: string
}

export interface Branch {
  id: 'A' | 'B' | string
  name: string
  goal: string
  material: string
  messages: unknown[]
}

export interface ExtractedItem {
  id: string
  code: string
  branch: string
  role: string
  type: 'Constraint' | 'Fact' | 'Proposal' | 'Decision' | string
  status: 'active' | 'deferred' | string
  text: string
  quote: string
  line: number
  scope: string
}

export interface Resolution {
  id: string
  conflict_id: string
  action: 'keep' | 'exclude' | 'modify' | 'defer'
  note: string
  reason: string
  replacement_text?: string | null
  created_at: string
  resolved_by: string
}

export interface Conflict {
  id: string
  constraint_id: string
  constraint_code: string
  constraint_text: string
  constraint_quote: string
  item_id: string
  item_code: string
  branch: string
  verdict: 'violated' | 'insufficient' | string
  severity: 'blocking' | 'review' | string
  title: string
  summary: string
  evidence_quote: string
  left_quote: string
  proposed_text: string
  source: string
  status: 'pending' | 'resolved' | 'blocked' | string
  resolution?: Resolution | null
  platform_reason?: string
  platform_verdict?: string
  platform_quote_valid?: boolean
  platform_evidence_quote?: string
  unverified_quote?: string
}

export interface CheckResult {
  constraint_id: string
  constraint_code: string
  item_id: string
  item_code: string
  branch: string
  verdict: 'violated' | 'satisfied' | 'insufficient' | 'not_applicable' | string
  reason: string
  evidence_quote: string
  source: string
  platform_verdict?: string
  platform_reason?: string
  platform_quote_valid?: boolean
  agreement?: boolean
}

export interface Review {
  id: string
  created_at: string
  baseline_version: number
  mode: 'platform' | 'mock' | 'local' | 'rule_fallback' | string
  model: string
  prompt_version: string
  checks: CheckResult[]
  conflicts: Conflict[]
  notes: string
  summary: string
  meta?: {
    summary?: string
    invalid_quotes?: number
    disagreements?: number
    run?: RunMeta | null
  }
  constraint_count: number
}

export interface RunMeta {
  request_id?: string
  model?: string
  usage?: {
    prompt_tokens?: number
    completion_tokens?: number
    total_tokens?: number
    cached_tokens?: number
    reasoning_tokens?: number
  }
  latency_ms?: number
  status?: string
  finish_reason?: string
  reasoning_chars?: number
  max_tokens?: number
}

export interface PendingStep {
  item_id: string
  code: string
  branch: string
  text: string
  reason: string
}

export interface AdoptedStep {
  item_id: string
  code: string
  branch: string
  text: string
  original_text: string
  modified: boolean
  note: string
}

export interface BlockedStep {
  conflict_id: string
  item_id: string
  code: string
  reason: string
}

export interface MergeState {
  valid: boolean
  rechecked: boolean
  blocked_steps: BlockedStep[]
  pending_steps: PendingStep[]
  adopted_steps: AdoptedStep[]
  acceptance: Array<{ constraint_id: string; code: string; text: string }>
  deferred: Array<{ code: string; branch: string; text: string; reason: string }>
  excluded: Array<{ code: string; branch: string; text: string; reason: string }>
  out_of_scope: Array<{ code: string; branch: string; text: string; reason: string }>
  final_checks: CheckResult[]
  updated_at?: string
}

export interface HandoffSelection {
  include_constraints: boolean
  include_decisions: boolean
  include_acceptance: boolean
  include_deferred: boolean
}

export interface HandoffState {
  selection: HandoffSelection
  markdown: string
  stats: { chars?: number; lines?: number }
  draft: boolean
  snapshot_id?: string | null
  updated_at?: string
}

export interface Snapshot {
  id: string
  created_at: string
  label: string
  markdown: string
  stats: { chars: number; lines: number }
  baseline_version: number
  valid: boolean
  draft: boolean
  review_mode?: string | null
  review_model?: string | null
  adopted_count: number
  constraint_count: number
  resolutions: Resolution[]
  accepted_steps: AdoptedStep[]
  acceptance: Array<{ constraint_id: string; code: string; text: string }>
  deferred: Array<{ code: string; branch: string; text: string; reason: string }>
  excluded: Array<{ code: string; branch: string; text: string; reason: string }>
  selection: HandoffSelection
}

export interface ItemDecision {
  item_id: string
  action: 'adopt' | 'defer' | 'exclude'
  note: string
  created_at: string
  decided_by: string
}

export interface ModelUsageRun {
  id: string
  project_id?: string | null
  created_at: string
  model: string
  purpose: string
  status: string
  request_id?: string | null
  prompt_tokens: number
  completion_tokens: number
  total_tokens: number
  latency_ms: number
  cost?: number | null
  mode?: string | null
  error?: string | null
}

export interface ProjectState {
  project: {
    id: string
    name: string
    description: string
    scenario_id: string
    scenario_name: string
    preset_note: string
  }
  scenario_id: string
  description: string
  baseline: {
    version: number
    confirmed: boolean
    updated_at: string
    constraints: Constraint[]
    history?: Array<{ version: number; updated_at: string; changes: string[]; count: number }>
  }
  branches: Record<string, Branch>
  items: Record<string, ExtractedItem[]>
  review: Review | null
  resolutions: Resolution[]
  decisions: ItemDecision[]
  merge: MergeState
  handoff: HandoffState
  snapshots: Snapshot[]
  usage: ModelUsageRun[]
  platform: PlatformInfo
  created_snapshot?: Snapshot
}

export interface ItemDecisionPayload {
  item_id: string
  action: 'adopt' | 'defer' | 'exclude'
  note?: string
}

export interface ResolvePayload {
  action: 'keep' | 'exclude' | 'modify' | 'defer'
  note?: string
  reason?: string
  replacement_text?: string
}