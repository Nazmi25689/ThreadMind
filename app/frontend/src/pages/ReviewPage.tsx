import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CircleDot,
  FileCheck2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Wand2,
} from 'lucide-react'
import { api } from '../api'
import type { Conflict, ExtractedItem, PageKey, ProjectState, ResolvePayload } from '../types'
import { actionLabel, branchTone, cn, formatTime, modeLabel, referenceReplacement, typeLabel } from '../utils'

interface ReviewPageProps {
  state: ProjectState
  onStateChange: (state: ProjectState) => void
  onNavigate: (page: PageKey) => void
  notify: (message: string, tone?: 'success' | 'error' | 'info' | 'warning') => void
}

interface ResolutionForm {
  open: boolean
  action: 'keep' | 'exclude' | 'modify' | 'defer'
  replacement_text: string
  note: string
  reason: string
}

function keyOf(branch: string, code: string) {
  return `${branch}-${code}`
}

function HighlightedText({ text, quote }: { text: string; quote?: string }) {
  if (!quote) return <>{text}</>
  const index = text.indexOf(quote)
  if (index < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, index)}
      <mark className="evidence-mark">{quote}</mark>
      {text.slice(index + quote.length)}
    </>
  )
}

function statusForItem(item: ExtractedItem, state: ProjectState) {
  const branchCode = keyOf(item.branch, item.code)
  const unresolved = (state.review?.conflicts || []).some(
    (conflict) => conflict.item_id === item.id && conflict.status !== 'resolved',
  )
  if (item.status === 'deferred') return { key: 'source_deferred', label: '原文已说明暂时不做', tone: 'neutral', actionable: false }
  if (state.merge.out_of_scope.some((entry) => keyOf(entry.branch, entry.code) === branchCode)) {
    return { key: 'out_of_scope', label: '范围外', tone: 'neutral', actionable: false }
  }
  if (state.merge.excluded.some((entry) => keyOf(entry.branch, entry.code) === branchCode)) {
    return { key: 'excluded', label: '不采用', tone: 'danger', actionable: true }
  }
  if (state.merge.deferred.some((entry) => keyOf(entry.branch, entry.code) === branchCode)) {
    const explicitDecision = state.decisions.some((decision) => decision.item_id === item.id && ['defer', 'exclude'].includes(decision.action))
    return { key: explicitDecision ? 'deferred' : 'source_deferred', label: explicitDecision ? '暂时不做' : '原文已说明暂时不做', tone: 'neutral', actionable: explicitDecision }
  }
  const adopted = state.merge.adopted_steps.find((entry) => entry.item_id === item.id)
  if (adopted) return { key: 'adopted', label: adopted.modified ? '已修改并采纳' : '已采纳', tone: 'success', actionable: true }
  if (unresolved) return { key: 'conflict', label: '待处理', tone: 'warning', actionable: false }
  if (state.merge.pending_steps.some((entry) => entry.item_id === item.id)) {
    return { key: 'pending', label: '待用户确认', tone: 'blue', actionable: true }
  }
  return { key: 'neutral', label: '未确认', tone: 'neutral', actionable: false }
}

export function ReviewPage({ state, onStateChange, onNavigate, notify }: ReviewPageProps) {
  const review = state.review
  const projectId = state.project.id
  const [forms, setForms] = useState<Record<string, ResolutionForm>>({})
  const [resolvingId, setResolvingId] = useState<string | null>(null)
  const [selectedPending, setSelectedPending] = useState<Set<string>>(new Set())
  const [deciding, setDeciding] = useState(false)
  const [expandedBlockers, setExpandedBlockers] = useState(false)

  useEffect(() => {
    const next: Record<string, ResolutionForm> = {}
    for (const conflict of review?.conflicts || []) {
      const resolution = conflict.resolution
      next[conflict.id] = {
        open: conflict.status !== 'resolved',
        action: (resolution?.action as ResolutionForm['action']) || 'modify',
        replacement_text: resolution?.replacement_text || '',
        note: resolution?.note || '',
        reason: resolution?.reason || '',
      }
    }
    setForms(next)
    setSelectedPending(new Set())
    setExpandedBlockers(false)
  }, [projectId, review?.id])

  const allItems = useMemo(
    () => [...(state.items.A || []), ...(state.items.B || [])],
    [state.items],
  )
  const unresolvedCount = review?.conflicts.filter((conflict) => conflict.status !== 'resolved').length || 0
  const pendingCount = state.merge.pending_steps.length
  const blockedCount = state.merge.blocked_steps.length

  const updateForm = (conflictId: string, patch: Partial<ResolutionForm>) => {
    setForms((current) => ({
      ...current,
      [conflictId]: {
        ...(current[conflictId] || { open: true, action: 'modify', replacement_text: '', note: '', reason: '' }),
        ...patch,
      },
    }))
  }

  const submitResolution = async (conflict: Conflict) => {
    const form = forms[conflict.id]
    if (!form) return
    if (form.action === 'modify' && !form.replacement_text.trim()) {
      notify('选择修改时需要填写修改后的建议。', 'warning')
      return
    }
    setResolvingId(conflict.id)
    try {
      const payload: ResolvePayload = {
        action: form.action,
        note: form.note.trim(),
        reason: form.reason.trim(),
        replacement_text: form.action === 'modify' ? form.replacement_text.trim() : undefined,
      }
      const updated = await api.resolveConflict(projectId, conflict.id, payload)
      onStateChange(updated)
      const currentConflict = updated.review?.conflicts.find((item) => item.id === conflict.id)
      if (currentConflict?.status === 'resolved') {
        updateForm(conflict.id, { open: false })
        notify(`已保存「${actionLabel[form.action]}」并重新检查。`, 'success')
      } else {
        notify('已保存你的选择，仍有不符合要求的地方，请修改。', 'warning')
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : '保存选择失败', 'error')
    } finally {
      setResolvingId(null)
    }
  }

  const applyDecisions = async (items: ExtractedItem[], action: 'adopt' | 'defer' | 'exclude') => {
    if (items.length === 0) return
    setDeciding(true)
    try {
      const updated = await api.updateDecisions(
        projectId,
        items.map((item) => ({
          item_id: item.id,
          action,
          note: action === 'adopt' ? '用户确认采纳' : action === 'defer' ? '用户确认暂时不做' : '用户确认不采用',
        })),
      )
      onStateChange(updated)
      setSelectedPending(new Set())
      if (updated.merge.valid) {
        notify('已确认，所有要求都已满足。', 'success')
      } else {
        notify(`已记录 ${items.length} 条「${actionLabel[action]}」选择。`, 'success')
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : '确认建议失败', 'error')
    } finally {
      setDeciding(false)
    }
  }

  if (!review) {
    return (
      <div className="page-stack">
        <div className="empty-state-card">
          <div className="empty-state-icon"><Sparkles size={26} /></div>
          <h1>还没有检查结果</h1>
          <p>先粘贴两段对话，再点「开始检查」。</p>
          <button className="btn btn-primary" onClick={() => onNavigate('workbench')}>
            去粘贴对话 <ArrowRight size={16} />
          </button>
        </div>
      </div>
    )
  }

  const checks = review.checks || []
  const violatedChecks = checks.filter((check) => check.verdict === 'violated').length
  const satisfiedChecks = checks.filter((check) => check.verdict === 'satisfied').length

  return (
    <div className="page-stack">
      <section className="page-intro-row">
        <div>

          <h1>哪些建议值得保留？</h1>
          <p>先处理不一致的地方，再选择要放进摘要的建议。</p>
        </div>
        <button className="btn btn-secondary" onClick={() => onNavigate('workbench')}>
          修改对话
        </button>
      </section>

      {review.notes && review.mode === 'rule_fallback' ? (
        <div className="inline-warning"><AlertTriangle size={14} /> {review.notes}</div>
      ) : null}
      <details className="check-details">
        <summary>查看检查详情和统计<ChevronDown size={16} /></summary>
      <section className="review-overview">
        <div className="overview-main">
          <div className="overview-mode-row">
            <span className={cn('mode-pill', review.mode === 'rule_fallback' && 'is-warning')}>
              {modeLabel[review.mode] || review.mode}
            </span>
            <span className="overview-model">{review.model}</span>
            <span className="overview-time">{formatTime(review.created_at)}</span>
            <span className="overview-baseline">要求版本 v{review.baseline_version}</span>
          </div>
          <p className="overview-summary">{review.summary || review.notes || '检查完成，尚未决定。'}</p>
        </div>
        <div className="overview-stats">
          <div className="overview-stat is-danger">
            <strong>{review.conflicts.length}</strong>
            <span>冲突项</span>
          </div>
          <div className="overview-stat is-blue">
            <strong>{review.constraint_count}</strong>
            <span>必须遵守的要求</span>
          </div>
          <div className="overview-stat is-green">
            <strong>{satisfiedChecks}</strong>
            <span>满足项</span>
          </div>
          <div className="overview-stat">
            <strong>{checks.length}</strong>
            <span>逐条检查</span>
          </div>
        </div>
      </section>
      </details>

      <section className="section-block">
        <div className="section-heading">
          <div>
            <h2>检查有没有矛盾</h2>
            <p>{review.conflicts.length > 0 ? '对照原来的要求，决定要修改建议还是先放一放。' : '没有发现违反要求的建议。'}</p>
          </div>
          {unresolvedCount > 0 ? <span className="count-pill is-warning">{unresolvedCount} 项待处理</span> : null}
        </div>

        {review.conflicts.length === 0 ? (
          <div className="clean-check-card">
            <CheckCircle2 size={24} />
            <div>
              <h3>所有必须遵守的要求均已通过</h3>
              <p>接下来，选出要放进摘要的建议。</p>
            </div>
          </div>
        ) : (
          <div className="conflict-list">
            {review.conflicts.map((conflict) => {
              const form = forms[conflict.id] || { open: true, action: 'modify', replacement_text: '', note: '', reason: '' }
              const resolution = conflict.resolution
              return (
                <article className={cn('conflict-card', conflict.status === 'resolved' && 'is-resolved', conflict.status === 'blocked' && 'is-blocked')} key={conflict.id}>
                  <header className="conflict-head">
                    <div className="conflict-title-row">
                      <span className={cn('severity-badge', conflict.severity === 'blocking' ? 'is-blocking' : 'is-review')}>
                        {conflict.severity === 'blocking' ? '必须处理' : '需要核实'}
                      </span>
                      <h3>对话 {conflict.branch} 中的建议{conflict.severity === 'blocking' ? '不符合要求' : '需要你确认'}</h3>
                    </div>
                    <div className="conflict-meta-chips">
                      <span className={cn('source-chip', conflict.source.includes('platform') && 'is-platform')}>
                        {conflict.source === 'platform' ? '平台发现' : conflict.source === 'rule+platform' ? '规则 + 平台' : '本地规则'}
                      </span>
                      <span className={cn('conflict-status-chip', `status-${conflict.status}`)}>
                        {conflict.status === 'resolved' ? '已通过' : conflict.status === 'blocked' ? '再次检查未通过' : '待处理'}
                      </span>
                    </div>
                  </header>

                  <div className="conflict-evidence-grid">
                    <div className="evidence-panel constraint-evidence">
                      <span className="evidence-label">你的要求 · {conflict.constraint_code}</span>
                      <p>{conflict.constraint_text}</p>
                      {conflict.constraint_quote ? <blockquote>{conflict.constraint_quote}</blockquote> : null}
                    </div>
                    <div className={cn('evidence-panel proposal-evidence', branchTone(conflict.branch))}>
                      <span className="evidence-label">对话 {conflict.branch} · {conflict.item_code} 原建议</span>
                      <p><HighlightedText text={conflict.left_quote || conflict.proposed_text} quote={conflict.evidence_quote} /></p>
                      {conflict.evidence_quote ? (
                        <div className="quote-proof">
                          <span>相关原文</span>
                          <q>{conflict.evidence_quote}</q>
                        </div>
                      ) : null}
                    </div>
                  </div>

                  <div className="conflict-reason">
                    <span className="reason-label">原因</span>
                    <p>{conflict.summary}</p>
                    {conflict.platform_reason && conflict.platform_reason !== conflict.summary ? (
                      <p className="platform-reason">平台检查：{conflict.platform_reason}</p>
                    ) : null}
                  </div>

                  {!form.open && resolution ? (
                    <div className={cn('resolution-summary', conflict.status === 'blocked' && 'is-blocked')}>
                      <div>
                        <span className="resolution-tag">{actionLabel[resolution.action]}</span>
                        <span>{resolution.replacement_text || resolution.note || resolution.reason || '已保留原建议'}</span>
                      </div>
                      <button className="btn btn-secondary btn-sm" onClick={() => updateForm(conflict.id, { open: true })}>
                        修改选择
                      </button>
                    </div>
                  ) : (
                    <div className="resolution-editor">
                      <div className="resolution-actions" role="group" aria-label="如何处理这条建议">
                        {([
                          ['modify', '修改建议'],
                          ['exclude', '不采用'],
                          ['defer', '暂时不做'],
                          ['keep', '保留原建议'],
                        ] as Array<[ResolutionForm['action'], string]>).map(([action, label]) => (
                          <button
                            className={cn('resolution-action', form.action === action && 'is-selected', action === 'keep' && 'is-risky')}
                            key={action}
                            onClick={() => updateForm(conflict.id, { action })}
                          >
                            {form.action === action ? <Check size={14} /> : null}
                            {label}
                          </button>
                        ))}
                      </div>

                      {form.action === 'modify' ? (
                        <div className="replacement-field">
                          <div className="replacement-head">
                            <label htmlFor={`replacement-${conflict.id}`}>修改后的建议</label>
                            <button
                              className="link-button"
                              onClick={() => updateForm(conflict.id, { replacement_text: referenceReplacement(conflict) })}
                            >
                              <Wand2 size={13} /> 试试这个改法
                            </button>
                          </div>
                          <textarea
                            id={`replacement-${conflict.id}`}
                            rows={3}
                            value={form.replacement_text}
                            onChange={(event) => updateForm(conflict.id, { replacement_text: event.target.value })}
                            placeholder="输入修改后的内容，保存时会再次检查。"
                          />
                        </div>
                      ) : null}

                      {form.action === 'keep' ? (
                        <div className="inline-warning">
                          <ShieldAlert size={15} />
                          {conflict.verdict === 'violated'
                            ? '这条建议不符合要求。请修改建议，或返回第一步更新要求。'
                            : '保留仅表示你已人工核实该风险，仍需确认该步骤是否纳入本次任务。'}
                        </div>
                      ) : null}

                      <div className="resolution-note-row">
                        <input
                          value={form.note}
                          onChange={(event) => updateForm(conflict.id, { note: event.target.value })}
                          placeholder="为什么这么选？（可不填）"
                        />
                        <button
                          className="btn btn-primary"
                          onClick={() => submitResolution(conflict)}
                          disabled={resolvingId === conflict.id}
                        >
                          {resolvingId === conflict.id ? <RefreshCw size={15} className="spin" /> : <FileCheck2 size={15} />}
                          {resolvingId === conflict.id ? '正在检查…' : '确认并再次检查'}
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              )
            })}
          </div>
        )}
      </section>

      <section className="section-block">
        <div className="section-heading">
          <div>
            <h2>选择要保留的建议</h2>
            <p>只有你采纳的建议才会写进摘要。</p>
          </div>
          <div className="heading-actions">
            {pendingCount > 0 ? (
              <button
                className="link-button"
                onClick={() => setSelectedPending(new Set(state.merge.pending_steps.map((item) => item.item_id)))}
              >
                全选待确认的建议
              </button>
            ) : null}
            <span className="count-pill">{pendingCount} 项待确认</span>
          </div>
        </div>

        <div className="decision-toolbar">
          <div>
            <strong>{state.merge.adopted_steps.length}</strong> 条已确认进入摘要
            <span className="toolbar-divider" />
            <span>{state.merge.deferred.length} 条暂时不做</span>
            <span className="toolbar-divider" />
            <span>{state.merge.excluded.length} 条不采用</span>
          </div>
          <button
            className="btn btn-primary"
            disabled={selectedPending.size === 0 || deciding}
            onClick={() => applyDecisions(allItems.filter((item) => selectedPending.has(item.id)), 'adopt')}
          >
            {deciding ? <RefreshCw size={15} className="spin" /> : <Check size={15} />}
            采纳所选（{selectedPending.size}）
          </button>
        </div>

        <div className="merge-item-list">
          {allItems.map((item) => {
            const meta = statusForItem(item, state)
            const isPending = meta.key === 'pending'
            const selected = selectedPending.has(item.id)
            const isModified = meta.key === 'adopted' && state.merge.adopted_steps.find((entry) => entry.item_id === item.id)?.modified
            return (
              <div className={cn('merge-item-row', `item-status-${meta.key}`, selected && 'is-selected')} key={item.id}>
                {isPending ? (
                  <label className="check-control">
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={(event) => {
                        setSelectedPending((current) => {
                          const next = new Set(current)
                          if (event.target.checked) next.add(item.id)
                          else next.delete(item.id)
                          return next
                        })
                      }}
                      aria-label={`选择 ${item.branch}${item.code}`}
                    />
                    <span className="custom-check"><Check size={12} /></span>
                  </label>
                ) : (
                  <span className="check-placeholder" />
                )}
                <span className={cn('branch-chip', branchTone(item.branch))}>{item.branch}</span>
                <span className="item-code">{item.code}</span>
                <div className="merge-item-copy">
                  <div className="merge-item-meta">
                    <span className="item-type">{typeLabel[item.type] || item.type}</span>
                    {isModified ? <span className="modified-chip">已修改</span> : null}
                  </div>
                  <p>{item.text}</p>
                </div>
                <span className={cn('status-badge', `tone-${meta.tone}`)}>{meta.label}</span>
                <div className="row-actions">
                  {meta.actionable && meta.key !== 'adopted' ? (
                    <button className="mini-action primary" disabled={deciding} onClick={() => applyDecisions([item], 'adopt')}>
                      采纳
                    </button>
                  ) : null}
                  {meta.actionable && meta.key === 'adopted' ? (
                    <>
                      <button className="mini-action" disabled={deciding} onClick={() => applyDecisions([item], 'defer')}>暂时不做</button>
                      <button className="mini-action danger" disabled={deciding} onClick={() => applyDecisions([item], 'exclude')}>不采用</button>
                    </>
                  ) : null}
                  {meta.actionable && (meta.key === 'deferred' || meta.key === 'excluded') ? (
                    <button className="mini-action primary" disabled={deciding} onClick={() => applyDecisions([item], 'adopt')}>
                      改为采纳
                    </button>
                  ) : null}
                  {meta.key === 'conflict' ? <span className="row-hint">请先处理上面的矛盾</span> : null}
                  {meta.key === 'out_of_scope' || meta.key === 'source_deferred' ? <span className="row-hint">不参与本次合并</span> : null}
                </div>
              </div>
            )
          })}
        </div>
      </section>

      <section className={cn('merge-verdict-card', state.merge.valid ? 'is-valid' : 'is-draft')}>
        <div className="verdict-icon">
          {state.merge.valid ? <CheckCircle2 size={24} /> : <CircleDot size={24} />}
        </div>
        <div className="verdict-copy">
          <span className="eyebrow">{state.merge.valid ? '已确认' : '当前为草稿'}</span>
          <h2>{state.merge.valid ? '摘要已准备好' : '还有内容需要确认'}</h2>
          {state.merge.valid ? (
            <p>已采纳 {state.merge.adopted_steps.length} 条步骤，保留 {state.baseline.constraints.length} 条要求和检查方法。</p>
          ) : (
            <>
              <p>
                {blockedCount > 0 ? `仍有 ${blockedCount} 项需要处理` : '已处理所有冲突'}
                {pendingCount > 0 ? `，另有 ${pendingCount} 条建议等待用户确认` : ''}。
              </p>
              {state.merge.blocked_steps.length > 0 ? (
                <div className="blocker-list">
                  {(expandedBlockers ? state.merge.blocked_steps : state.merge.blocked_steps.slice(0, 2)).map((blocker) => (
                    <div className="blocker-row" key={`${blocker.conflict_id}-${blocker.item_id}`}>
                      <AlertTriangle size={14} />
                      <span><strong>{blocker.code}</strong>：{blocker.reason}</span>
                    </div>
                  ))}
                  {state.merge.blocked_steps.length > 2 ? (
                    <button className="link-button" onClick={() => setExpandedBlockers((value) => !value)}>
                      {expandedBlockers ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                      {expandedBlockers ? '收起' : `查看全部 ${state.merge.blocked_steps.length} 项`}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </>
          )}
        </div>
        <div className="verdict-actions">
          <button className={cn('btn', state.merge.valid ? 'btn-primary' : 'btn-secondary')} onClick={() => onNavigate('handoff')}>
            {state.merge.valid ? '查看续聊摘要' : '预览草稿'} <ArrowRight size={16} />
          </button>
        </div>
      </section>
    </div>
  )
}