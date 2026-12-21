import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  LockKeyhole,
  PencilLine,
  RefreshCw,
  Save,
  Sparkles,
} from 'lucide-react'
import { api } from '../api'
import type { PageKey, ProjectState } from '../types'
import { branchTone, cn, formatTime, typeLabel } from '../utils'
import { BaselineModal } from '../components/BaselineModal'

interface WorkbenchPageProps {
  state: ProjectState
  onStateChange: (state: ProjectState) => void
  onNavigate: (page: PageKey) => void
  notify: (message: string, tone?: 'success' | 'error' | 'info' | 'warning') => void
}

type Drafts = Record<string, { goal: string; material: string }>

export function WorkbenchPage({ state, onStateChange, onNavigate, notify }: WorkbenchPageProps) {
  const projectId = state.project.id
  const [drafts, setDrafts] = useState<Drafts>({})
  const [savingBranch, setSavingBranch] = useState<string | null>(null)
  const [reviewing, setReviewing] = useState(false)
  const [baselineOpen, setBaselineOpen] = useState(false)

  useEffect(() => {
    const next: Drafts = {}
    for (const branchId of ['A', 'B']) {
      const branch = state.branches[branchId]
      if (branch) next[branchId] = { goal: branch.goal || '', material: branch.material || '' }
    }
    setDrafts(next)
  }, [projectId, state.branches.A?.material, state.branches.B?.material, state.branches.A?.goal, state.branches.B?.goal])

  const dirtyBranches = useMemo(() => {
    return ['A', 'B'].filter((branchId) => {
      const branch = state.branches[branchId]
      const draft = drafts[branchId]
      if (!branch || !draft) return false
      return draft.goal !== branch.goal || draft.material !== branch.material
    })
  }, [drafts, state.branches])

  const missing = ['A', 'B'].some(id => !drafts[id]?.material.trim())
  const busy = reviewing || Boolean(savingBranch)

  const setDraft = (branchId: string, field: 'goal' | 'material', value: string) => {
    setDrafts((current) => ({
      ...current,
      [branchId]: { ...(current[branchId] || { goal: '', material: '' }), [field]: value },
    }))
  }

  const saveAll = async () => {
    let latest = state
    for (const id of dirtyBranches) {
      setSavingBranch(id)
      try {
        latest = await api.updateBranch(projectId, id, drafts[id])
      } catch (err) {
        notify(err instanceof Error ? err.message : '保存失败，请重试', 'error')
        return null
      } finally {
        setSavingBranch(null)
      }
    }
    onStateChange(latest)
    return latest
  }

  const runReview = async () => {
    setReviewing(true)
    try {
      let latest = state
      if (dirtyBranches.length > 0) {
        const saved = await saveAll()
        if (!saved) return
        latest = saved
      }
      const reviewed = await api.review(latest.project.id)
      onStateChange(reviewed)
      const conflicts = reviewed.review?.conflicts.length || 0
      if (reviewed.review?.mode === 'rule_fallback') {
        notify(`AI 检查未完成，已改用本地检查：${reviewed.review.notes}`, 'warning')
      } else {
        notify(conflicts > 0 ? `检查完成，发现 ${conflicts} 处需要你决定。` : '没有发现冲突，请选择要保留的建议。', conflicts > 0 ? 'warning' : 'success')
      }
      onNavigate('review')
    } catch (err) {
      notify(err instanceof Error ? err.message : '检查失败', 'error')
    } finally {
      setReviewing(false)
    }
  }

  return (
    <div className="page-stack">
      <section className="welcome">
        <h1>把两段对话整理成一份摘要</h1>
        <p>分别粘贴聊天记录，再选出想带到新对话里的内容。</p>
      </section>

      <details className="requirements">
        <summary>查看或修改共同要求（{state.baseline.constraints.length} 条）<ChevronDown size={16} /></summary>
      <section className="constraint-panel">
        <div className="constraint-panel-head">
          <div className="constraint-panel-title">
            <span className="baseline-seal">v{state.baseline.version}</span>
            <div>
              <h2>共同要求</h2>
              <p>换了话题？记得一起更新这些要求。</p>
            </div>
          </div>
          <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => setBaselineOpen(true)}>
            <PencilLine size={15} /> 编辑要求
          </button>
        </div>
        <div className="constraint-rail">
          {state.baseline.constraints.map((constraint, index) => (
            <article className="constraint-item" key={constraint.id}>
              <div className="constraint-item-top">
                <span className="code-badge">{constraint.code || `U${index + 1}`}</span>
                <span className="scope-chip">
                  <LockKeyhole size={12} /> {constraint.scope || '当前范围'}
                </span>
              </div>
              <p>{constraint.text}</p>
            </article>
          ))}
        </div>
      </section>

      </details>

      <section className="branch-grid">
        {['A', 'B'].map((branchId) => {
          const branch = state.branches[branchId]
          const draft = drafts[branchId] || { goal: '', material: '' }
          if (!branch) return null
          const items = state.items[branchId] || []
          const dirty = dirtyBranches.includes(branchId)

          return (
            <article className={cn('branch-panel', branchTone(branchId), dirty && 'has-draft')} key={branchId}>
              <header className="branch-panel-head">
                <div className="branch-identity">
                  <span className="branch-letter">{branchId}</span>
                  <div>
                    <h2>{branchId === 'A' ? '第一段对话' : '第二段对话'}</h2>
                  </div>
                </div>
                <span className="item-count">{dirty ? '未保存 · ' : ''}{draft.material.length} 字</span>
              </header>

              <label className="field-stack branch-material-field">
                <textarea
                  aria-label={branchId === 'A' ? '第一段对话' : '第二段对话'}
                  disabled={busy}
                  rows={8}
                  value={draft.material}
                  onChange={(event) => setDraft(branchId, 'material', event.target.value)}
                  placeholder="在这里粘贴聊天记录…"
                />
              </label>

              <details className="input-options">
                <summary>目标和整理详情<ChevronDown size={15} /></summary>
              <label className="field-stack branch-goal-field">
                <span>这段对话想解决什么问题？</span>
                <input disabled={busy}
                  value={draft.goal}
                  onChange={(event) => setDraft(branchId, 'goal', event.target.value)}
                  placeholder="例如：最快交付可演示方案"
                />
              </label>

              <div className="extracted-preview">
                <div className="extracted-head">
                  <span>已保存的内容</span>
                  {dirty ? <span className="dirty-marker">有未保存改动</span> : <span className="saved-marker">已保存</span>}
                </div>
                {items.length > 0 ? (
                  <div className="extracted-list">
                    {items.map((item) => (
                      <div className={cn('extracted-row', item.status === 'deferred' && 'is-deferred')} key={item.id}>
                        <span className="item-code">{item.code}</span>
                        <span className="item-type">{typeLabel[item.type] || item.type}</span>
                        <span className="item-text">{item.text}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="small-empty">保存后在这里查看整理结果。</div>
                )}
              </div>

              </details>
            </article>
          )
        })}
      </section>

      <section className="review-launch-panel">
        <div className="launch-copy">
          <div>
            <p className={missing ? undefined : "check-hint"}>{missing ? '请先填好两段对话。' : '检查对话里的建议是否符合你的要求。'}</p>
            {dirtyBranches.length > 0 ? (
              <span className="launch-warning">
                <AlertTriangle size={14} /> 检查时会保存修改，并更新原来的检查结果。
              </span>
            ) : null}
          </div>
        </div>
        <div className="launch-actions">
          {dirtyBranches.length > 0 && (
            <button className="btn btn-secondary" disabled={busy} onClick={async () => {
              if (await saveAll()) notify('对话已保存', 'success')
            }}><Save size={16} />仅保存</button>
          )}
          <button className="btn btn-primary btn-lg" onClick={runReview} disabled={busy || missing}>
            {reviewing ? <RefreshCw size={17} className="spin" /> : <Sparkles size={17} />}
            {reviewing ? '正在检查…' : state.review ? '重新检查' : '开始检查'}
          </button>
        </div>
      </section>

      {state.review && !dirtyBranches.length ? (
        <button className="last-check" onClick={() => onNavigate('review')}>
          查看上次检查结果 · {formatTime(state.review.created_at)} <ArrowRight size={16} />
        </button>
      ) : null}

      <BaselineModal
        open={baselineOpen}
        projectId={projectId}
        constraints={state.baseline.constraints}
        nextVersion={state.baseline.version + 1}
        onClose={() => setBaselineOpen(false)}
        onSaved={(next, message) => {
          onStateChange(next)
          notify(message, 'warning')
        }}
      />
    </div>
  )
}