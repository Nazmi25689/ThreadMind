import { useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Copy,
  FileClock,
  FileText,
  History,
  Layers3,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Timer,
} from 'lucide-react'
import type { ModelUsageRun, PageKey, ProjectState, Snapshot } from '../types'
import { actionLabel, cn, copyText, formatDuration, formatNumber, formatTime, modeLabel, purposeLabel } from '../utils'
import { diffMarkdown } from '../markdownDiff'

interface HistoryPageProps {
  state: ProjectState
  onNavigate: (page: PageKey) => void
  notify: (message: string, tone?: 'success' | 'error' | 'info' | 'warning') => void
}

function statusLabel(status: string) {
  if (status === 'ok') return '成功'
  if (status === 'error') return '失败'
  return status || '未知'
}

function UsageCost({ run }: { run: ModelUsageRun }) {
  if (run.cost === null || run.cost === undefined) return <span className="cost-unknown">未知</span>
  return <span>¥{run.cost.toFixed(4)}</span>
}

function snapshotStatus(snapshot: Snapshot | null) {
  if (!snapshot) return '当前草稿'
  return snapshot.valid ? '有效执行稿' : '草稿快照'
}

export function HistoryPage({ state, onNavigate, notify }: HistoryPageProps) {
  const snapshots = state.snapshots || []
  const usage = state.usage || []
  const [selectedId, setSelectedId] = useState<string>(snapshots[snapshots.length - 1]?.id || '')
  const [compareTargetId, setCompareTargetId] = useState<string>('current')
  const [viewMode, setViewMode] = useState<'diff' | 'markdown'>('diff')
  const [copiedId, setCopiedId] = useState<string | null>(null)

  useEffect(() => {
    if (snapshots.length === 0) {
      setSelectedId('')
      return
    }
    if (!snapshots.some((snapshot) => snapshot.id === selectedId)) {
      setSelectedId(snapshots[snapshots.length - 1].id)
    }
  }, [selectedId, snapshots])

  useEffect(() => {
    if (compareTargetId !== 'current' && (compareTargetId === selectedId || !snapshots.some((snapshot) => snapshot.id === compareTargetId))) {
      setCompareTargetId('current')
    }
  }, [compareTargetId, selectedId, snapshots])

  useEffect(() => {
    setViewMode('diff')
  }, [selectedId])

  const selected = snapshots.find((snapshot) => snapshot.id === selectedId) || snapshots[snapshots.length - 1] || null
  const compareSnapshot = compareTargetId === 'current'
    ? null
    : snapshots.find((snapshot) => snapshot.id === compareTargetId) || null
  const targetMarkdown = compareSnapshot ? compareSnapshot.markdown : state.handoff.markdown
  const targetLabel = compareSnapshot ? `${compareSnapshot.id} · ${compareSnapshot.label}` : '当前交接稿'
  const targetIsCurrent = compareTargetId === 'current' || !compareSnapshot
  const targetValid = compareSnapshot ? compareSnapshot.valid : state.merge.valid
  const targetStatus = compareSnapshot ? snapshotStatus(compareSnapshot) : state.merge.valid ? '有效执行稿' : '当前草稿'

  const totals = useMemo(() => ({
    calls: usage.length,
    ok: usage.filter((run) => run.status === 'ok').length,
    prompt: usage.reduce((sum, run) => sum + (run.prompt_tokens || 0), 0),
    completion: usage.reduce((sum, run) => sum + (run.completion_tokens || 0), 0),
    total: usage.reduce((sum, run) => sum + (run.total_tokens || 0), 0),
    latency: usage.reduce((sum, run) => sum + (run.latency_ms || 0), 0),
  }), [usage])

  const diff = useMemo(
    () => (selected ? diffMarkdown(selected.markdown, targetMarkdown) : { lines: [], added: 0, removed: 0, unchanged: 0 }),
    [selected, targetMarkdown],
  )

  const baselineHistory = state.baseline.history || []
  const selectedStatus = snapshotStatus(selected)
  const hasStatusChange = Boolean(selected && (selected.valid !== targetValid))

  const copyRequestId = async (requestId: string) => {
    try {
      await copyText(requestId)
      setCopiedId(requestId)
      window.setTimeout(() => setCopiedId((current) => (current === requestId ? null : current)), 1600)
      notify('已复制请求 ID，可直接用于调用排查。', 'success')
    } catch {
      notify('复制失败，请手动选择请求 ID。', 'error')
    }
  }

  return (
    <div className="page-stack history-page">
      <section className="page-intro-row">
        <div>
          <span className="eyebrow">版本与用量</span>
          <h1>每次交接与调用，都留有记录</h1>
          <p>查看以前的摘要、做过的选择和 AI 用量。</p>
        </div>
        <button className="btn btn-secondary" onClick={() => onNavigate('handoff')}>
          返回上下文交接 <ArrowRight size={15} />
        </button>
      </section>

      <section className="history-summary-grid">
        <article className="history-summary-card">
          <span className="summary-icon blue"><History size={19} /></span>
          <div><small>冻结版本</small><strong>{snapshots.length}</strong><span>共 {snapshots.filter((item) => item.valid).length} 个有效执行稿</span></div>
        </article>
        <article className="history-summary-card">
          <span className="summary-icon indigo"><Layers3 size={19} /></span>
          <div><small>当前基线</small><strong>v{state.baseline.version}</strong><span>{state.baseline.constraints.length} 条约束 · {baselineHistory.length} 次变更</span></div>
        </article>
        <article className="history-summary-card">
          <span className="summary-icon green"><BarChart3 size={19} /></span>
          <div><small>模型调用</small><strong>{totals.calls}</strong><span>{totals.ok} 次成功 · {formatNumber(totals.total)} tokens</span></div>
        </article>
        <article className="history-summary-card">
          <span className="summary-icon amber"><Timer size={19} /></span>
          <div><small>累计耗时</small><strong>{formatDuration(totals.latency)}</strong><span>输入 {formatNumber(totals.prompt)} / 输出 {formatNumber(totals.completion)}</span></div>
        </article>
      </section>

      <section className="section-block snapshot-section">
        <div className="section-heading">
          <div>
            <h2>已冻结的交接版本</h2>
            <p>选择一个版本，看看它和现在的摘要或其他版本有什么不同。</p>
          </div>
          <span className="count-pill">{snapshots.length} 个版本</span>
        </div>

        {snapshots.length === 0 ? (
          <div className="empty-state-card compact">
            <div className="empty-state-icon"><FileClock size={25} /></div>
            <h2>还没有历史版本</h2>
            <p>完成裁决与建议确认后，在上下文交接页保存一次快照，即可在这里追溯与比较。</p>
            <button className="btn btn-primary" onClick={() => onNavigate('handoff')}>前往上下文交接 <ArrowRight size={15} /></button>
          </div>
        ) : (
          <div className="snapshot-workspace">
            <aside className="snapshot-list" aria-label="历史版本列表">
              {[...snapshots].reverse().map((snapshot) => (
                <button
                  key={snapshot.id}
                  className={cn('snapshot-list-item', selected?.id === snapshot.id && 'is-active')}
                  onClick={() => setSelectedId(snapshot.id)}
                >
                  <span className={cn('snapshot-version-badge', snapshot.valid ? 'is-valid' : 'is-draft')}>{snapshot.id}</span>
                  <span className="snapshot-list-copy">
                    <strong>{snapshot.label}</strong>
                    <small>{formatTime(snapshot.created_at)} · 要求版本 v{snapshot.baseline_version}</small>
                    <span className="snapshot-mini-tags">
                      <i>{snapshot.valid ? '有效' : '草稿'}</i>
                      <i>{snapshot.adopted_count} 条步骤</i>
                    </span>
                  </span>
                </button>
              ))}
            </aside>

            {selected ? (
              <div className="snapshot-detail-panel">
                <header className="snapshot-detail-head">
                  <div>
                    <div className="snapshot-title-line">
                      <span className={cn('version-status', selected.valid ? 'is-valid' : 'is-draft')}>
                        {selected.valid ? <CheckCircle2 size={14} /> : <ShieldAlert size={14} />}
                        {selected.valid ? '有效执行稿' : '草稿快照'}
                      </span>
                      <span>{selected.id} · {selected.label}</span>
                    </div>
                    <h3>{formatTime(selected.created_at)} 冻结</h3>
                    <p>要求版本 v{selected.baseline_version} · {selected.constraint_count} 条要求 · {selected.adopted_count} 条已确认步骤 · {selected.stats.chars} 字符</p>
                  </div>
                  <button className="btn btn-secondary btn-sm" onClick={() => onNavigate('handoff')}>
                    查看当前交接稿
                  </button>
                </header>

                <div className="snapshot-compare-strip">
                  <div className="snapshot-compare-main">
                    <div className="snapshot-compare-picker">
                      <label htmlFor="snapshot-compare-target">对比对象</label>
                      <div className="select-shell compare-select-shell">
                        <select
                          id="snapshot-compare-target"
                          value={targetIsCurrent ? 'current' : compareTargetId}
                          onChange={(event) => setCompareTargetId(event.target.value)}
                        >
                          <option value="current">当前交接稿（{state.merge.valid ? '有效' : '草稿'}）</option>
                          {[...snapshots].reverse().filter((snapshot) => snapshot.id !== selected.id).map((snapshot) => (
                            <option key={snapshot.id} value={snapshot.id}>
                              {snapshot.id} · {snapshot.label}（{snapshot.valid ? '有效' : '草稿'}）
                            </option>
                          ))}
                        </select>
                        <ChevronDown size={14} />
                      </div>
                    </div>
                    <div className="compare-deltas" aria-label="差异行数">
                      <span className="compare-direction">{targetLabel} 相对 {selected.id}</span>
                      <strong className={cn('compare-delta', diff.added > 0 && 'is-added')}>+{diff.added} 行</strong>
                      <strong className={cn('compare-delta', diff.removed > 0 && 'is-removed')}>−{diff.removed} 行</strong>
                      {diff.added === 0 && diff.removed === 0 ? <span className="compare-same"><Check size={12} /> 内容一致</span> : null}
                    </div>
                  </div>
                  <div className="snapshot-meta-pills">
                    {hasStatusChange ? (
                      <span className={cn('snapshot-state-change', !targetValid && 'is-draft')}>
                        {selectedStatus} → {targetStatus}
                      </span>
                    ) : null}
                    <span className={cn('mode-pill', selected.review_mode && 'is-platform')}>{modeLabel[selected.review_mode || ''] || selected.review_mode || '未复核'}</span>
                    <span className="time-pill"><Clock3 size={12} /> {formatTime(selected.created_at)}</span>
                    <span className="time-pill">{selected.review_model || '未记录模型'}</span>
                  </div>
                </div>

                <div className="snapshot-detail-grid">
                  <section className="snapshot-markdown-panel">
                    <div className="snapshot-panel-head">
                      <div className="panel-mini-head">
                        <FileText size={15} />
                        <span>{viewMode === 'diff' ? '版本差异' : '冻结交接稿'}</span>
                      </div>
                      <div className="snapshot-view-tabs" role="group" aria-label="快照内容视图">
                        <button
                          type="button"
                          className={cn(viewMode === 'diff' && 'is-active')}
                          aria-pressed={viewMode === 'diff'}
                          onClick={() => setViewMode('diff')}
                        >
                          变更对比
                        </button>
                        <button
                          type="button"
                          className={cn(viewMode === 'markdown' && 'is-active')}
                          aria-pressed={viewMode === 'markdown'}
                          onClick={() => setViewMode('markdown')}
                        >
                          完整正文
                        </button>
                      </div>
                    </div>

                    {viewMode === 'markdown' ? (
                      <pre>{selected.markdown || '该快照没有保存交接稿文本。'}</pre>
                    ) : (
                      <div className="snapshot-diff-stage">
                        <div className="snapshot-diff-caption">
                          <span><b>{selected.id}</b> → <b>{targetLabel}</b></span>
                          <small>按行比较，已忽略生成时间；状态：{selectedStatus} → {targetStatus}</small>
                        </div>
                        {hasStatusChange ? (
                          <div className={cn('snapshot-state-banner', !targetValid && 'is-draft')}>
                            {targetValid
                              ? `对比对象已从草稿变为有效执行稿。`
                              : `对比对象仍为草稿；与有效执行稿的差异可能来自未裁决项或未确认建议。`}
                          </div>
                        ) : null}
                        {diff.lines.length === 0 ? (
                          <div className="snapshot-diff-empty">
                            <CheckCircle2 size={21} />
                            <div>
                              <strong>有效内容一致</strong>
                              <p>除生成时间外，{selected.id} 与{targetLabel}没有逐行差异。</p>
                            </div>
                          </div>
                        ) : (
                          <div className="snapshot-diff-view" role="list" aria-label="版本行级差异">
                            {diff.lines.map((line, index) => {
                              if (line.type === 'collapsed') {
                                return (
                                  <div className="snapshot-diff-row is-collapsed" role="listitem" key={`collapsed-${index}`}>
                                    <span className="diff-marker" aria-hidden="true">…</span>
                                    <span>省略 {line.omitted} 行未变化内容</span>
                                  </div>
                                )
                              }
                              const marker = line.type === 'added' ? '+' : line.type === 'removed' ? '−' : ' '
                              return (
                                <div className={cn('snapshot-diff-row', `is-${line.type}`)} role="listitem" key={`${line.type}-${index}`}>
                                  <span className="diff-marker" aria-hidden="true">{marker}</span>
                                  <code>{line.text}</code>
                                </div>
                              )
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </section>

                  <aside className="snapshot-audit-column">
                    <section className="audit-card">
                      <div className="panel-mini-head"><Check size={15} /><span>已采纳步骤</span></div>
                      {selected.accepted_steps.length > 0 ? (
                        <div className="audit-step-list">
                          {selected.accepted_steps.map((step) => (
                            <div key={step.item_id} className="audit-step-row">
                              <span className="code-badge plain">{step.branch}{step.code}</span>
                              <p>{step.text}</p>
                              {step.modified ? <span className="modified-chip">已修改</span> : null}
                            </div>
                          ))}
                        </div>
                      ) : <p className="audit-empty">该版本没有已确认步骤。</p>}
                    </section>

                    <section className="audit-card">
                      <div className="panel-mini-head"><ShieldAlert size={15} /><span>我的选择</span></div>
                      {selected.resolutions.length > 0 ? (
                        <div className="audit-resolution-list">
                          {selected.resolutions.map((resolution) => (
                            <div key={resolution.id} className="audit-resolution-row">
                              <strong>{actionLabel[resolution.action] || resolution.action}</strong>
                              <span>{resolution.replacement_text || resolution.note || resolution.reason || '已记录裁决'}</span>
                            </div>
                          ))}
                        </div>
                      ) : <p className="audit-empty">该版本没有处理记录。</p>}
                    </section>
                  </aside>
                </div>
              </div>
            ) : null}
          </div>
        )}
      </section>

      <section className="section-block usage-section">
        <div className="section-heading">
          <div>
            <h2>模型调用与用量</h2>
            <p>记录请求 ID、模型、耗时与 token 用量。平台未返回价格时，单次成本保持为“未知”，不估算成零。</p>
          </div>
          <span className="count-pill">{totals.calls} 次调用</span>
        </div>

        {usage.length === 0 ? (
          <div className="usage-empty">
            <BarChart3 size={20} />
            <span>当前项目还没有模型调用记录。运行一次语义复核后，这里会出现平台请求明细。</span>
          </div>
        ) : (
          <div className="usage-table-wrap">
            <table className="usage-table">
              <thead>
                <tr>
                  <th>时间</th>
                  <th>用途</th>
                  <th>模型 / 模式</th>
                  <th>状态</th>
                  <th className="numeric">输入</th>
                  <th className="numeric">输出</th>
                  <th className="numeric">总计</th>
                  <th className="numeric">耗时</th>
                  <th>请求 ID</th>
                  <th>成本</th>
                </tr>
              </thead>
              <tbody>
                {usage.map((run) => (
                  <tr key={run.id}>
                    <td>{formatTime(run.created_at)}</td>
                    <td>{purposeLabel[run.purpose] || run.purpose}</td>
                    <td>
                      <strong>{run.model}</strong>
                      <small>{modeLabel[run.mode || ''] || run.mode || '—'}</small>
                    </td>
                    <td>
                      <span className={cn('run-status', run.status === 'ok' ? 'is-ok' : 'is-error')}>
                        {run.status === 'ok' ? <CheckCircle2 size={12} /> : <RefreshCw size={12} />}
                        {statusLabel(run.status)}
                      </span>
                      {run.error ? <small className="run-error" title={run.error}>{run.error}</small> : null}
                    </td>
                    <td className="numeric">{formatNumber(run.prompt_tokens)}</td>
                    <td className="numeric">{formatNumber(run.completion_tokens)}</td>
                    <td className="numeric total-cell">{formatNumber(run.total_tokens)}</td>
                    <td className="numeric">{formatDuration(run.latency_ms)}</td>
                    <td>
                      {run.request_id ? (
                        <button className="request-id-button" onClick={() => copyRequestId(run.request_id || '')} title={run.request_id}>
                          <span>{run.request_id}</span>
                          {copiedId === run.request_id ? <Check size={13} /> : <Copy size={13} />}
                        </button>
                      ) : <span className="muted-dash">—</span>}
                    </td>
                    <td><UsageCost run={run} /></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={4}>当前项目合计</td>
                  <td className="numeric">{formatNumber(totals.prompt)}</td>
                  <td className="numeric">{formatNumber(totals.completion)}</td>
                  <td className="numeric">{formatNumber(totals.total)}</td>
                  <td className="numeric">{formatDuration(totals.latency)}</td>
                  <td colSpan={2}>成本：未知（平台未提供单价）</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {baselineHistory.length > 0 ? (
          <div className="baseline-history-strip">
            <div className="panel-mini-head"><Sparkles size={15} /><span>基线变更记录</span></div>
            <div className="baseline-history-list">
              {baselineHistory.map((entry, index) => (
                <div key={`${entry.version}-${index}`} className="baseline-history-row">
                  <span>v{entry.version}</span>
                  <small>{formatTime(entry.updated_at)}</small>
                  <strong>{entry.count} 条约束</strong>
                  <span>{entry.changes.length ? `变更 ${entry.changes.length} 条要求` : '非锁定内容调整'}</span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </section>
    </div>
  )
}