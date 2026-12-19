import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  GitBranch,
  Layers3,
  Link2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
} from 'lucide-react'
import type { CheckResult, Conflict, Constraint, ExtractedItem, PageKey, ProjectState } from '../types'
import { branchTone, cn, typeLabel } from '../utils'

interface CanvasPageProps {
  state: ProjectState
  onNavigate: (page: PageKey) => void
}

type SelectedNode =
  | { kind: 'constraint'; id: string }
  | { kind: 'item'; id: string }
  | { kind: 'conflict'; id: string }
  | null

interface PositionedConstraint {
  data: Constraint
  index: number
  x: number
  y: number
  width: number
  height: number
}

interface PositionedItem {
  data: ExtractedItem
  index: number
  x: number
  y: number
  width: number
  height: number
}

interface PositionedConflict {
  data: Conflict
  index: number
  x: number
  y: number
  width: number
  height: number
}

const CANVAS_WIDTH = 1280
const LEFT_X = 42
const LEFT_W = 274
const CENTER_X = 474
const CENTER_W = 312
const RIGHT_X = 924
const RIGHT_W = 314
const NODE_H = 78
const NODE_GAP = 20
const TOP_Y = 68

export function CanvasPage({ state, onNavigate }: CanvasPageProps) {
  const [showSatisfied, setShowSatisfied] = useState(true)
  const [selected, setSelected] = useState<SelectedNode>(null)

  const items = useMemo(
    () => [...(state.items.A || []), ...(state.items.B || [])].filter((item) => item.status !== 'deferred'),
    [state.items],
  )
  const conflicts = state.review?.conflicts || []
  const checks = state.review?.checks || []

  const layout = useMemo(() => {
    const left: PositionedConstraint[] = state.baseline.constraints.map((data, index) => ({
      data,
      index,
      x: LEFT_X,
      y: TOP_Y + index * (NODE_H + NODE_GAP),
      width: LEFT_W,
      height: NODE_H,
    }))

    let itemY = TOP_Y
    let previousBranch = ''
    const center: PositionedItem[] = items.map((data, index) => {
      if (previousBranch && previousBranch !== data.branch) itemY += 28
      const positioned = {
        data,
        index,
        x: CENTER_X,
        y: itemY,
        width: CENTER_W,
        height: NODE_H,
      }
      itemY += NODE_H + NODE_GAP
      previousBranch = data.branch
      return positioned
    })

    const right: PositionedConflict[] = conflicts.map((data, index) => ({
      data,
      index,
      x: RIGHT_X,
      y: TOP_Y + index * (NODE_H + 28),
      width: RIGHT_W,
      height: NODE_H,
    }))

    const rightBottom = right.length ? right[right.length - 1].y + right[right.length - 1].height : TOP_Y + NODE_H
    const height = Math.max(left.length ? left[left.length - 1].y + NODE_H : 0, itemY, rightBottom) + 84
    return { left, center, right, height }
  }, [conflicts, items, state.baseline.constraints])

  const constraintMap = useMemo(() => new Map(layout.left.map((node) => [node.data.id, node])), [layout.left])
  const itemMap = useMemo(() => new Map(layout.center.map((node) => [node.data.id, node])), [layout.center])
  const conflictMap = useMemo(() => new Map(layout.right.map((node) => [node.data.id, node])), [layout.right])

  const selectedDetail = useMemo(() => {
    if (!selected) return null
    if (selected.kind === 'constraint') {
      const constraint = state.baseline.constraints.find((item) => item.id === selected.id)
      if (!constraint) return null
      return {
        kind: 'constraint' as const,
        title: `${constraint.code} · 共同要求`,
        text: constraint.text,
        quote: constraint.quote,
        meta: `${constraint.scope || '当前范围'} · ${constraint.locked ? '已锁定' : '未锁定'}`,
      }
    }
    if (selected.kind === 'item') {
      const item = items.find((candidate) => candidate.id === selected.id)
      if (!item) return null
      const relatedChecks = checks.filter((check) => check.item_id === item.id && check.verdict !== 'not_applicable')
      return {
        kind: 'item' as const,
        title: `${item.branch}${item.code} · ${typeLabel[item.type] || item.type}`,
        text: item.text,
        quote: item.quote,
        meta: `${relatedChecks.length} 条有效检查 · 材料第 ${item.line} 行`,
        item,
        relatedChecks,
      }
    }
    const conflict = conflicts.find((candidate) => candidate.id === selected.id)
    if (!conflict) return null
    return {
      kind: 'conflict' as const,
      title: conflict.title,
      text: conflict.summary,
      quote: conflict.evidence_quote,
      meta: `${conflict.verdict === 'violated' ? '不符合要求' : '待人工核实'} · ${conflict.status === 'resolved' ? '已处理' : conflict.status === 'blocked' ? '检查未通过' : '待处理'}`,
      conflict,
    }
  }, [checks, conflicts, items, selected, state.baseline.constraints])

  const relationshipEdges = useMemo(() => {
    const edges: Array<{ id: string; d: string; kind: 'conflict' | 'satisfied' }> = []
    const seen = new Set<string>()

    for (const conflict of conflicts) {
      const constraint = constraintMap.get(conflict.constraint_id)
      const item = itemMap.get(conflict.item_id)
      const conflictNode = conflictMap.get(conflict.id)
      if (!constraint || !item) continue
      const key = `conflict-${conflict.constraint_id}-${conflict.item_id}`
      if (!seen.has(key)) {
        seen.add(key)
        const x1 = constraint.x + constraint.width
        const y1 = constraint.y + constraint.height / 2
        const x2 = item.x
        const y2 = item.y + item.height / 2
        const bend = Math.max(48, (x2 - x1) * 0.48)
        edges.push({
          id: `${key}-in`,
          d: `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`,
          kind: 'conflict',
        })
      }
      if (conflictNode) {
        const x1 = item.x + item.width
        const y1 = item.y + item.height / 2
        const x2 = conflictNode.x
        const y2 = conflictNode.y + conflictNode.height / 2
        const bend = Math.max(48, (x2 - x1) * 0.48)
        edges.push({
          id: `${key}-out`,
          d: `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`,
          kind: 'conflict',
        })
      }
    }

    if (showSatisfied) {
      for (const check of checks) {
        if (check.verdict !== 'satisfied') continue
        const constraint = constraintMap.get(check.constraint_id)
        const item = itemMap.get(check.item_id)
        if (!constraint || !item) continue
        const key = `satisfied-${check.constraint_id}-${check.item_id}`
        if (seen.has(key)) continue
        seen.add(key)
        const x1 = constraint.x + constraint.width
        const y1 = constraint.y + constraint.height / 2
        const x2 = item.x
        const y2 = item.y + item.height / 2
        const bend = Math.max(48, (x2 - x1) * 0.48)
        edges.push({
          id: key,
          d: `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`,
          kind: 'satisfied',
        })
      }
    }
    return edges
  }, [checks, conflictMap, conflicts, constraintMap, itemMap, showSatisfied])

  const blockedCount = conflicts.filter((conflict) => conflict.status !== 'resolved').length
  const satisfiedCount = checks.filter((check: CheckResult) => check.verdict === 'satisfied').length
  const isSelected = (kind: 'constraint' | 'item' | 'conflict', id: string) => selected?.kind === kind && selected.id === id

  return (
    <div className="page-stack canvas-page">
      <section className="page-intro-row">
        <div>
          <span className="eyebrow">项目思维画布</span>
          <h1>看清约束、建议与冲突的关系</h1>
          <p>点选任意一项，查看原文和判断理由。</p>
        </div>
        <div className="canvas-header-actions">
          <label className="canvas-toggle">
            <input type="checkbox" checked={showSatisfied} onChange={(event) => setShowSatisfied(event.target.checked)} />
            <span>显示满足关系</span>
          </label>
          <button className="btn btn-secondary btn-sm" onClick={() => onNavigate(state.review ? 'review' : 'workbench')}>
            {state.review ? '查看检查结果' : '去检查'} <ArrowRight size={15} />
          </button>
        </div>
      </section>

      <section className="canvas-stat-row">
        <div><span className="stat-icon blue"><Layers3 size={17} /></span><strong>{state.baseline.constraints.length}</strong><small>共同要求</small></div>
        <div><span className="stat-icon indigo"><GitBranch size={17} /></span><strong>{items.length}</strong><small>两路有效条目</small></div>
        <div><span className="stat-icon red"><ShieldAlert size={17} /></span><strong>{blockedCount}</strong><small>待处理冲突</small></div>
        <div><span className="stat-icon green"><CheckCircle2 size={17} /></span><strong>{satisfiedCount}</strong><small>满足关系</small></div>
      </section>

      {!state.review ? (
        <div className="canvas-no-review">
          <Sparkles size={18} />
          <span>检查两段对话后，这里会显示哪些建议可能不符合要求。</span>
          <button className="link-button" onClick={() => onNavigate('workbench')}>去检查 <ArrowRight size={14} /></button>
        </div>
      ) : null}

      <section className="canvas-shell">
        <div className="canvas-legend">
          <span><i className="legend-line is-constraint" />共同要求</span>
          <span><i className="legend-line is-satisfied" />满足检查</span>
          <span><i className="legend-line is-conflict" />冲突关系</span>
          <span className="canvas-readonly"><Link2 size={13} />只读关系图</span>
        </div>

        <div className="canvas-scroll" tabIndex={0} aria-label="项目关系画布，可横向滚动">
          <div className="canvas-board" style={{ width: CANVAS_WIDTH, height: layout.height }}>
            <div className="canvas-lane-title" style={{ left: LEFT_X, width: LEFT_W }}>
              <span>共同要求</span><small>要求版本 v{state.baseline.version}</small>
            </div>
            <div className="canvas-lane-title" style={{ left: CENTER_X, width: CENTER_W }}>
              <span>两段对话</span><small>对话中的建议与事实</small>
            </div>
            <div className="canvas-lane-title" style={{ left: RIGHT_X, width: RIGHT_W }}>
              <span>冲突与待核实</span><small>{conflicts.length} 项检查结果</small>
            </div>

            <svg className="canvas-edges" width={CANVAS_WIDTH} height={layout.height} viewBox={`0 0 ${CANVAS_WIDTH} ${layout.height}`} aria-hidden="true">
              <defs>
                <marker id="arrow-conflict" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 0 L 10 5 L 0 10 z" />
                </marker>
                <marker id="arrow-satisfied" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 0 L 10 5 L 0 10 z" />
                </marker>
              </defs>
              {relationshipEdges.map((edge) => (
                <path
                  key={edge.id}
                  d={edge.d}
                  className={cn('canvas-edge', edge.kind === 'conflict' ? 'is-conflict' : 'is-satisfied')}
                  markerEnd={edge.kind === 'conflict' ? 'url(#arrow-conflict)' : 'url(#arrow-satisfied)'}
                />
              ))}
            </svg>

            {layout.left.map((node) => (
              <button
                key={node.data.id}
                className={cn('canvas-node constraint-node', isSelected('constraint', node.data.id) && 'is-selected')}
                style={{ left: node.x, top: node.y, width: node.width, height: node.height }}
                onClick={() => setSelected({ kind: 'constraint', id: node.data.id })}
              >
                <span className="canvas-node-top"><span className="code-badge">{node.data.code}</span><span>要求</span></span>
                <span className="canvas-node-text">{node.data.text}</span>
              </button>
            ))}

            {layout.center.map((node) => {
              const itemConflict = conflicts.find((conflict) => conflict.item_id === node.data.id)
              const isDeferred = node.data.status === 'deferred'
              return (
                <button
                  key={node.data.id}
                  className={cn(
                    'canvas-node proposal-node',
                    branchTone(node.data.branch),
                    itemConflict && 'has-conflict',
                    isDeferred && 'is-deferred',
                    isSelected('item', node.data.id) && 'is-selected',
                  )}
                  style={{ left: node.x, top: node.y, width: node.width, height: node.height }}
                  onClick={() => setSelected({ kind: 'item', id: node.data.id })}
                >
                  <span className="canvas-node-top">
                    <span className={cn('branch-chip', branchTone(node.data.branch))}>{node.data.branch}</span>
                    <span className="code-badge plain">{node.data.code}</span>
                    <span className="canvas-type">{typeLabel[node.data.type] || node.data.type}</span>
                    {itemConflict ? <AlertTriangle size={13} /> : null}
                  </span>
                  <span className="canvas-node-text">{node.data.text}</span>
                </button>
              )
            })}

            {layout.right.map((node) => (
              <button
                key={node.data.id}
                className={cn(
                  'canvas-node conflict-node',
                  node.data.severity === 'blocking' ? 'is-blocking' : 'is-review',
                  node.data.status === 'resolved' && 'is-resolved',
                  isSelected('conflict', node.data.id) && 'is-selected',
                )}
                style={{ left: node.x, top: node.y, width: node.width, height: node.height }}
                onClick={() => setSelected({ kind: 'conflict', id: node.data.id })}
              >
                <span className="canvas-node-top">
                  <span className="severity-dot" />
                  <span>{node.data.branch}{node.data.item_code} × {node.data.constraint_code}</span>
                  <span className="canvas-status">{node.data.status === 'resolved' ? '已解决' : node.data.status === 'blocked' ? '未通过' : '待处理'}</span>
                </span>
                <span className="canvas-node-text">{node.data.summary}</span>
              </button>
            ))}

            {conflicts.length === 0 && state.review ? (
              <div className="canvas-clean-note" style={{ left: RIGHT_X, top: TOP_Y, width: RIGHT_W }}>
                <CheckCircle2 size={18} />
                <span>没有发现冲突</span>
              </div>
            ) : null}
            {layout.center.length === 0 ? (
              <div className="canvas-empty-lane" style={{ left: CENTER_X, top: TOP_Y, width: CENTER_W }}>暂无材料条目</div>
            ) : null}
          </div>
        </div>
      </section>

      {selectedDetail ? (
        <section className={cn('canvas-detail', `detail-${selectedDetail.kind}`)}>
          <div className="canvas-detail-copy">
            <span className="eyebrow">已选节点</span>
            <h2>{selectedDetail.title}</h2>
            <p>{selectedDetail.text}</p>
            {selectedDetail.quote ? <blockquote>{selectedDetail.quote}</blockquote> : null}
            <span className="canvas-detail-meta">{selectedDetail.meta}</span>
          </div>
          <div className="canvas-detail-side">
            {selectedDetail.kind === 'item' && selectedDetail.relatedChecks.length > 0 ? (
              <div className="canvas-check-list">
                {selectedDetail.relatedChecks.map((check) => (
                  <div key={`${check.constraint_id}-${check.item_id}`} className={cn('canvas-check-row', `verdict-${check.verdict}`)}>
                    <span>{check.constraint_code}</span>
                    <strong>{check.verdict === 'violated' ? '违反' : check.verdict === 'satisfied' ? '满足' : '待核实'}</strong>
                  </div>
                ))}
              </div>
            ) : selectedDetail.kind === 'conflict' ? (
              <button className="btn btn-primary" onClick={() => onNavigate('review')}>
                去处理 <ArrowRight size={15} />
              </button>
            ) : (
              <button className="btn btn-secondary" onClick={() => onNavigate('workbench')}>
                查看原始输入 <ArrowRight size={15} />
              </button>
            )}
          </div>
        </section>
      ) : (
        <div className="canvas-select-hint">
          <RefreshCw size={14} />
          <span>点击任一节点查看原文、判定依据与连接关系。</span>
        </div>
      )}
    </div>
  )
}