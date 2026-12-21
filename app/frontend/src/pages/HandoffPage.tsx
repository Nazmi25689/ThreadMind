import { useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Copy,
  Download,
  FileText,
  History,
  LockKeyhole,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react'
import { api } from '../api'
import type { Conflict, HandoffSelection, PageKey, ProjectState, Resolution } from '../types'
import { cn, copyText, downloadText, formatTime } from '../utils'
import { isSameMarkdown } from '../markdownDiff'

interface HandoffPageProps {
  state: ProjectState
  onStateChange: (state: ProjectState) => void
  onNavigate: (page: PageKey) => void
  notify: (message: string, tone?: 'success' | 'error' | 'info' | 'warning') => void
}

const TRACE_ACTION_LABEL: Record<string, string> = {
  keep: '保留原步骤',
  exclude: '排除',
  modify: '修改',
  defer: '暂缓',
}

interface ResolutionTrace {
  resolution: Resolution
  conflict: Conflict | null
}

export function HandoffPage({ state, onStateChange, onNavigate, notify }: HandoffPageProps) {
  const projectId = state.project.id
  const [updating, setUpdating] = useState(false)
  const [snapshotLabel, setSnapshotLabel] = useState('')
  const [savingSnapshot, setSavingSnapshot] = useState(false)
  const [traceOpen, setTraceOpen] = useState(false)

  const markdown = state.handoff.markdown
  const selection = state.handoff.selection
  const latestSnapshot = [...state.snapshots].reverse().find((snapshot) => snapshot.id === state.handoff.snapshot_id)
    || state.snapshots[state.snapshots.length - 1]
    || null
  const latestSnapshotInSync = latestSnapshot ? isSameMarkdown(latestSnapshot.markdown, markdown) : false

  const trace = useMemo(() => {
    const conflicts = state.review?.conflicts || []
    const conflictById = new Map(conflicts.map((conflict) => [conflict.id, conflict]))
    const latestByConflict = new Map<string, Resolution>()
    for (const resolution of state.resolutions || []) {
      latestByConflict.set(resolution.conflict_id, resolution)
    }
    const resolutionByItem = new Map<string, Resolution>()
    const resolutions: ResolutionTrace[] = Array.from(latestByConflict.values()).map((resolution) => {
      const conflict = conflictById.get(resolution.conflict_id) || null
      if (conflict) resolutionByItem.set(conflict.item_id, resolution)
      return { resolution, conflict }
    })
    const adopted = state.merge.adopted_steps || []
    const modifiedSteps = adopted
      .filter((step) => step.modified && step.original_text?.trim() && step.original_text !== step.text)
      .map((step) => {
        const resolution = resolutionByItem.get(step.item_id)
        const rationale = step.note?.trim()
          || resolution?.note?.trim()
          || resolution?.reason?.trim()
          || '人工确认改写后采纳'
        return { ...step, rationale }
      })
    return {
      resolutions,
      modifiedSteps,
      unmodifiedCount: adopted.length - modifiedSteps.length,
    }
  }, [state.review?.conflicts, state.resolutions, state.merge.adopted_steps])

  useEffect(() => {
    setTraceOpen(false)
  }, [projectId])

  const toggleSelection = async (key: keyof HandoffSelection) => {
    if (key === 'include_constraints') return
    setUpdating(true)
    try {
      const nextSelection = { ...selection, [key]: !selection[key], include_constraints: true }
      const updated = await api.updateHandoffSelection(projectId, nextSelection)
      onStateChange(updated)
    } catch (err) {
      notify(err instanceof Error ? err.message : '更新摘要包含什么失败', 'error')
    } finally {
      setUpdating(false)
    }
  }

  const handleCopy = async () => {
    try {
      await copyText(markdown)
      notify(`已复制完整摘要（${markdown.length} 字符）。`, 'success')
    } catch {
      notify('复制失败，请选中预览文字手动复制。', 'error')
    }
  }

  const handleDownload = () => {
    downloadText('handoff.md', markdown)
    notify('已下载文件。', 'success')
  }

  const handleSnapshot = async () => {
    setSavingSnapshot(true)
    try {
      const updated = await api.saveSnapshot(projectId, snapshotLabel)
      onStateChange(updated)
      setSnapshotLabel('')
      const snapshot = updated.created_snapshot
      notify(
        snapshot ? `已保存 ${snapshot.id} · ${snapshot.label}。` : '已保存新版本。',
        snapshot?.valid ? 'success' : 'warning',
      )
    } catch (err) {
      notify(err instanceof Error ? err.message : '保存版本失败', 'error')
    } finally {
      setSavingSnapshot(false)
    }
  }

  return (
    <div className="page-stack">
      <section className="page-intro-row">
        <div>

          <h1>在新对话里接着聊</h1>
          <p>复制下方摘要，粘贴到新的 AI 对话里，就能接着聊。</p>
        </div>
      </section>

      <div className="handoff-layout">
        <aside className="handoff-sidebar">
          <section className={cn('handoff-status-card', state.merge.valid ? 'is-valid' : 'is-draft')}>
            <div className="status-card-head">
              <span className="status-card-icon">
                {state.merge.valid ? <CheckCircle2 size={21} /> : <ShieldAlert size={21} />}
              </span>
              <div>
                <span className="eyebrow">{state.merge.valid ? '检查通过' : '草稿状态'}</span>
                <h2>{state.merge.valid ? '摘要已准备好' : '这份摘要还没确认完'}</h2>
              </div>
            </div>
            <p>
              {state.merge.valid
                ? '你选择的建议都符合要求。'
                : '还有内容需要确认。复制或下载的内容会标为草稿。'}
            </p>
            <div className="status-card-meta">
              <span>要求版本 v{state.baseline.version}</span>
              <span>{state.merge.adopted_steps.length} 条已采纳步骤</span>
              {trace.modifiedSteps.length > 0 ? <span>{trace.modifiedSteps.length} 条改写</span> : null}
              <span>{state.baseline.constraints.length} 条要求</span>
            </div>
            {!state.merge.valid ? (
              <button className="link-button" onClick={() => onNavigate('review')}>
                返回检查结果 <ArrowRight size={14} />
              </button>
            ) : null}
          </section>

          <details className="summary-settings">
            <summary>选择摘要内容<ChevronDown size={16} /></summary>
          <section className="handoff-option-card">
            <div className="option-card-head">
              <div>
                <h2>摘要包含什么</h2>
                <p>勾选后自动更新预览。</p>
              </div>
              {updating ? <RefreshCw size={15} className="spin" /> : null}
            </div>
            <div className="option-list">
              <label className="option-row is-locked">
                <span className="option-copy">
                  <strong><LockKeyhole size={14} /> 必须遵守的要求</strong>
                  <small>始终保留</small>
                </span>
                <span className="toggle is-on is-disabled"><Check size={13} /></span>
              </label>
              <label className="option-row">
                <span className="option-copy">
                  <strong>已采纳步骤</strong>
                  <small>仅包含用户确认或修改后的步骤</small>
                </span>
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={selection.include_decisions}
                  onChange={() => toggleSelection('include_decisions')}
                  disabled={updating}
                />
                <span className={cn('toggle', selection.include_decisions && 'is-on')}><Check size={13} /></span>
              </label>
              <label className="option-row">
                <span className="option-copy">
                  <strong>如何检查完成情况</strong>
                  <small>按每条要求逐项列出</small>
                </span>
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={selection.include_acceptance}
                  onChange={() => toggleSelection('include_acceptance')}
                  disabled={updating}
                />
                <span className={cn('toggle', selection.include_acceptance && 'is-on')}><Check size={13} /></span>
              </label>
              <label className="option-row">
                <span className="option-copy">
                  <strong>暂时不做的事</strong>
                  <small>默认不包含，避免把未做事项带入任务</small>
                </span>
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={selection.include_deferred}
                  onChange={() => toggleSelection('include_deferred')}
                  disabled={updating}
                />
                <span className={cn('toggle', selection.include_deferred && 'is-on')}><Check size={13} /></span>
              </label>
            </div>
          </section>

          </details>
          <details className="summary-settings">
            <summary>保存和查看版本<ChevronDown size={16} /></summary>
          <section className="handoff-option-card">
            <div className="option-card-head">
              <div>
                <h2>保存版本</h2>
                <p>保存这份摘要和你做过的选择。</p>
              </div>
              <History size={17} />
            </div>
            <div className="snapshot-form">
              <input
                value={snapshotLabel}
                onChange={(event) => setSnapshotLabel(event.target.value)}
                placeholder={`例如：对话摘要 v${state.snapshots.length + 1}`}
              />
              <button className="btn btn-primary" onClick={handleSnapshot} disabled={savingSnapshot || !markdown}>
                {savingSnapshot ? <RefreshCw size={15} className="spin" /> : <Save size={15} />}
                {savingSnapshot ? '保存中…' : '保存当前版本'}
              </button>
            </div>
            {state.snapshots.length > 0 ? (
              <div className="latest-snapshots">
                {state.snapshots.slice(-2).reverse().map((snapshot) => (
                  <div className="snapshot-mini" key={snapshot.id}>
                    <span className={cn('snapshot-dot', snapshot.valid ? 'is-valid' : 'is-draft')} />
                    <div>
                      <strong>{snapshot.id} · {snapshot.label}</strong>
                      <small>{formatTime(snapshot.created_at)} · {snapshot.stats.chars} 字符</small>
                    </div>
                  </div>
                ))}
                <button className="link-button" onClick={() => onNavigate('history')}>
                  查看全部版本 <ArrowRight size={13} />
                </button>
              </div>
            ) : null}
          </section>
          </details>
        </aside>

        <main className="handoff-preview-panel">
          <header className="preview-toolbar">
            <div className="preview-title">
              <span className="file-icon"><FileText size={18} /></span>
              <div>
                <h2>{state.merge.valid ? '续聊摘要' : '续聊摘要（草稿）'}</h2>
                <p>
                  {markdown.length} 字符 · {markdown.split(/\r?\n/).length} 行
                </p>
              </div>
            </div>
            <div className="preview-actions">
              <button className="btn btn-primary" onClick={handleCopy} disabled={!markdown || updating}>
                <Copy size={15} /> {state.merge.valid ? '复制摘要' : '复制草稿'}
              </button>
              <button className="btn btn-secondary" onClick={handleDownload} disabled={!markdown || updating}>
                <Download size={15} /> 下载文件
              </button>
            </div>
          </header>
          <div className="preview-source-strip">
            <ClipboardCheck size={15} />
            <span>复制和下载的内容与预览一致。</span>
            {latestSnapshot ? (
              <span
                className={cn('source-snapshot', !latestSnapshotInSync && 'is-changed')}
                title={latestSnapshotInSync ? '当前摘要与最近快照一致（忽略生成时间）' : '当前摘要已在最近快照后发生变化，快照本身保持冻结'}
              >
                {latestSnapshotInSync ? `${latestSnapshot.id} 已同步` : `${latestSnapshot.id} 后有修改`}
              </span>
            ) : null}
          </div>

          <section className={cn('handoff-trace-panel', traceOpen && 'is-open')}>
            <div className="handoff-trace-bar">
              <div className="trace-title">
                <span className="trace-icon"><ShieldCheck size={16} /></span>
                <div>
                  <strong>修改记录</strong>
                  <span>
                    {state.baseline.constraints.length} 条要求 · {state.merge.adopted_steps.length} 步已采纳
                    {trace.modifiedSteps.length > 0 ? `（${trace.modifiedSteps.length} 步改写）` : ''}
                    {' '}· {trace.resolutions.length} 条最新选择
                  </span>
                </div>
              </div>
              <button
                type="button"
                className="trace-toggle"
                onClick={() => setTraceOpen((current) => !current)}
                aria-expanded={traceOpen}
                aria-controls="handoff-trace-body"
              >
                {traceOpen ? '收起' : '查看原句与理由'}
                <ChevronDown size={14} className={cn(traceOpen && 'is-open')} />
              </button>
            </div>

            {traceOpen ? (
              <div className="handoff-trace-body" id="handoff-trace-body">
                <div className="trace-grid">
                  <section className="trace-section">
                    <div className="trace-section-head">
                      <span>原句改写与采纳理由</span>
                      <small>按最终采纳版本展示</small>
                    </div>
                    {trace.modifiedSteps.length > 0 ? (
                      <div className="trace-rewrite-list">
                        {trace.modifiedSteps.map((step) => (
                          <article className="trace-rewrite-card" key={step.item_id}>
                            <div className="trace-card-head">
                              <span className="code-badge plain">{step.branch}{step.code}</span>
                              <span className="modified-chip">已改写</span>
                            </div>
                            <div className="trace-change-row">
                              <div className="trace-change-cell is-original">
                                <small>原建议</small>
                                <p>{step.original_text}</p>
                              </div>
                              <ArrowRight size={14} className="trace-change-arrow" />
                              <div className="trace-change-cell is-final">
                                <small>摘要</small>
                                <p>{step.text}</p>
                              </div>
                            </div>
                            <div className="trace-reason">
                              <small>采纳理由</small>
                              <span>{step.rationale}</span>
                            </div>
                          </article>
                        ))}
                      </div>
                    ) : (
                      <p className="trace-empty">本版没有改写原句；已采纳步骤均保持原始表述。</p>
                    )}
                    {state.merge.adopted_steps.length > 0 ? (
                      <p className="trace-adopt-note">
                        其余 {trace.unmodifiedCount} 条未改写步骤均由用户明确确认后进入摘要。
                      </p>
                    ) : null}
                  </section>

                  <section className="trace-section">
                    <div className="trace-section-head">
                      <span>人工选择依据</span>
                      <small>同一冲突按最新选择去重</small>
                    </div>
                    {trace.resolutions.length > 0 ? (
                      <div className="trace-resolution-list">
                        {trace.resolutions.map(({ resolution, conflict }) => {
                          const label = conflict ? `${conflict.branch}${conflict.item_code}` : '冲突项'
                          const constraint = conflict?.constraint_code ? ` × 约束 ${conflict.constraint_code}` : ''
                          const note = resolution.note?.trim() || resolution.reason?.trim()
                          const replacement = resolution.replacement_text?.trim()
                          const summary = note || (resolution.action === 'modify' && replacement) || '已记录人工选择'
                          return (
                            <article className="trace-resolution-card" key={resolution.id}>
                              <div className="trace-card-head">
                                <span className={cn('trace-action', `action-${resolution.action}`)}>
                                  {TRACE_ACTION_LABEL[resolution.action] || resolution.action}
                                </span>
                                <strong>{label}{constraint}</strong>
                              </div>
                              {conflict?.title ? <small className="trace-resolution-title">{conflict.title}</small> : null}
                              <p>{summary}</p>
                              {resolution.action === 'modify' && replacement && note ? (
                                <div className="trace-replacement">
                                  <small>改写为</small>
                                  <span>{replacement}</span>
                                </div>
                              ) : null}
                            </article>
                          )
                        })}
                      </div>
                    ) : (
                      <p className="trace-empty">当前没有冲突选择记录。</p>
                    )}
                  </section>
                </div>
                <p className="trace-footnote">以上摘要只用于本地追溯，不会写入 handoff.md，避免把讨论过程带入新会话。</p>
              </div>
            ) : null}
          </section>

          <div className="markdown-viewport" tabIndex={0} aria-label="摘要预览">
            <pre className="handoff-markdown">{markdown || '正在生成摘要…'}</pre>
          </div>
        </main>
      </div>
    </div>
  )
}