import type {
  BootstrapData,
  ItemDecisionPayload,
  ProjectState,
  ResolvePayload,
  HandoffSelection,
} from './types'
import type { Constraint } from './types'

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`/api${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
  })
  if (!response.ok) {
    let detail = `请求失败（${response.status}）`
    try {
      const payload = await response.json()
      if (typeof payload?.detail === 'string') detail = payload.detail
    } catch {
      // Keep the status-based fallback.
    }
    throw new Error(detail)
  }
  return response.json() as Promise<T>
}

export const api = {
  bootstrap: () => request<BootstrapData>('/bootstrap'),
  getProject: (projectId: string) => request<ProjectState>(`/projects/${projectId}`),
  resetProject: (projectId: string, scenarioId?: string) =>
    request<ProjectState>(`/projects/${projectId}/reset`, {
      method: 'POST',
      body: JSON.stringify({ scenario_id: scenarioId }),
    }),
  updateBaseline: (projectId: string, constraints: Constraint[], confirmNewBaseline: boolean) =>
    request<ProjectState>(`/projects/${projectId}/baseline`, {
      method: 'PUT',
      body: JSON.stringify({ constraints, confirm_new_baseline: confirmNewBaseline }),
    }),
  updateBranch: (projectId: string, branchId: string, payload: { goal?: string; material?: string }) =>
    request<ProjectState>(`/projects/${projectId}/branches/${branchId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  extract: (projectId: string) =>
    request<ProjectState>(`/projects/${projectId}/extract`, { method: 'POST' }),
  review: (projectId: string) =>
    request<ProjectState>(`/projects/${projectId}/review`, { method: 'POST' }),
  resolveConflict: (projectId: string, conflictId: string, payload: ResolvePayload) =>
    request<ProjectState>(`/projects/${projectId}/conflicts/${conflictId}/resolve`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateDecisions: (projectId: string, decisions: ItemDecisionPayload[]) =>
    request<ProjectState>(`/projects/${projectId}/decisions`, {
      method: 'PUT',
      body: JSON.stringify({ decisions }),
    }),
  recheck: (projectId: string) =>
    request<ProjectState>(`/projects/${projectId}/recheck`, { method: 'POST' }),
  updateHandoffSelection: (projectId: string, selection: HandoffSelection) =>
    request<ProjectState>(`/projects/${projectId}/handoff/selection`, {
      method: 'PUT',
      body: JSON.stringify(selection),
    }),
  saveSnapshot: (projectId: string, label: string) =>
    request<ProjectState>(`/projects/${projectId}/snapshots`, {
      method: 'POST',
      body: JSON.stringify({ label }),
    }),
}