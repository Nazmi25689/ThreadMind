import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  ArrowRight,
  BookOpenText,
  CheckCircle2,
  Clock3,
  FileText,
  FolderSearch,
  History,
  Layers3,
  Search,
  Sparkles,
  X,
} from 'lucide-react'
import { api } from '../api'
import type { PageKey, ProjectState, ProjectSummary } from '../types'
import { branchTone, cn, formatTime, typeLabel } from '../utils'

interface SearchPageProps {
  state: ProjectState
  projects: ProjectSummary[]
  onOpenProject: (projectId: string, page: PageKey) => void
  notify: (message: string, tone?: 'success' | 'error' | 'info' | 'warning') => void
}

type ResultKind = 'constraint' | 'material' | 'step' | 'snapshot'

interface SearchHit {
  id: string
  projectId: string
  projectName: string
  kind: ResultKind
  title: string
  text: string
  meta: string
  branch?: string
  page: PageKey
  updatedAt?: string
}

const suggestions = ['票据原图', '短信', '重复提交', '同一时段', '展会', 'CSV']

const kindLabel: Record<ResultKind, string> = {
  constraint: '共同约束',
  material: '讨论材料',
  step: '已确认步骤',
  snapshot: '历史版本',
}

const kindIcon: Record<ResultKind, typeof Search> = {
  constraint: Layers3,
  material: BookOpenText,
  step: CheckCircle2,
  snapshot: History,
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function termsOf(query: string) {
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
}

function matchesAll(haystack: string, terms: string[]) {
  const text = haystack.toLowerCase()
  return terms.every((term) => text.includes(term))
}

function snippet(text: string, terms: string[], maxLength = 150) {
  const compact = text.replace(/\s+/g, ' ').trim()
  if (compact.length <= maxLength) return compact
  const lower = compact.toLowerCase()
  const first = terms
    .map((term) => lower.indexOf(term))
    .filter((index) => index >= 0)
    .sort((a, b) => a - b)[0]
  if (first === undefined) return `${compact.slice(0, maxLength)}…`
  const start = Math.max(0, first - Math.floor(maxLength / 3))
  const end = Math.min(compact.length, start + maxLength)
  return `${start > 0 ? '…' : ''}${compact.slice(start, end)}${end < compact.length ? '…' : ''}`
}

function Highlighted({ text, terms }: { text: string; terms: string[] }): ReactNode {
  if (terms.length === 0) return text
  const pattern = new RegExp(`(${terms.map(escapeRegExp).join('|')})`, 'gi')
  const parts = text.split(pattern)
  return parts.map((part, index) =>
    terms.includes(part.toLowerCase()) ? <mark key={`${part}-${index}`}>{part}</mark> : <span key={`${part}-${index}`}>{part}</span>,
  )
}

export function SearchPage({ state, projects, onOpenProject, notify }: SearchPageProps) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | ResultKind>('all')
  const [states, setStates] = useState<Record<string, ProjectState>>({ [state.project.id]: state })
  const [loading, setLoading] = useState(false)
  const terms = useMemo(() => termsOf(query), [query])

  useEffect(() => {
    let cancelled = false
    const ids = projects.map((project) => project.id)
    setLoading(true)
    Promise.allSettled(ids.map((id) => api.getProject(id)))
      .then((responses) => {
        if (cancelled) return
        const next: Record<string, ProjectState> = {}
        responses.forEach((response) => {
          if (response.status === 'fulfilled') next[response.value.project.id] = response.value
        })
        next[state.project.id] = state
        setStates(next)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [projects])

  useEffect(() => {
    setStates((current) => (current[state.project.id] === state ? current : { ...current, [state.project.id]: state }))
  }, [state])

  const allHits = useMemo<SearchHit[]>(() => {
    if (terms.length === 0) return []
    const rows: SearchHit[] = []
    for (const project of projects) {
      const projectState = states[project.id]
      if (!projectState) continue
      const projectName = projectState.project.name

      for (const constraint of projectState.baseline.constraints) {
        const haystack = `${constraint.code} ${constraint.text} ${constraint.quote} ${constraint.scope}`
        if (!matchesAll(haystack, terms)) continue
        rows.push({
          id: `${project.id}-constraint-${constraint.id}`,
          projectId: project.id,
          projectName,
          kind: 'constraint',
          title: `${constraint.code} · ${constraint.text}`,
          text: constraint.quote || constraint.text,
          meta: `${constraint.scope || '当前范围'} · 要求版本 v${projectState.baseline.version} · 共同要求`,
          page: 'workbench',
          updatedAt: projectState.baseline.updated_at,
        })
      }

      for (const [branchId, branch] of Object.entries(projectState.branches)) {
        const goalHaystack = `${branch.name} ${branch.goal}`
        if (matchesAll(goalHaystack, terms)) {
          rows.push({
            id: `${project.id}-goal-${branchId}`,
            projectId: project.id,
            projectName,
            kind: 'material',
            title: `对话 ${branchId} · ${branch.name}`,
            text: branch.goal || '尚未填写目标',
            meta: `对话目标 · 对话 ${branchId}`,
            branch: branchId,
            page: 'workbench',
          })
        }

        for (const item of projectState.items[branchId] || []) {
          const haystack = `${item.code} ${item.role} ${item.type} ${item.text} ${item.quote}`
          if (!matchesAll(haystack, terms)) continue
          rows.push({
            id: `${project.id}-item-${item.id}`,
            projectId: project.id,
            projectName,
            kind: 'material',
            title: `${branchId}${item.code} · ${typeLabel[item.type] || item.type}`,
            text: item.text,
            meta: `讨论材料第 ${item.line} 行${item.role ? ` · ${item.role}` : ''}${item.status === 'deferred' ? ' · 已暂缓' : ''}`,
            branch: branchId,
            page: 'workbench',
          })
        }
      }

      for (const step of projectState.merge.adopted_steps) {
        const haystack = `${step.code} ${step.branch} ${step.text} ${step.original_text} ${step.note}`
        if (!matchesAll(haystack, terms)) continue
        rows.push({
          id: `${project.id}-step-${step.item_id}`,
          projectId: project.id,
          projectName,
          kind: 'step',
          title: `${step.branch}${step.code} · ${step.modified ? '修改后已采纳' : '已采纳'}`,
          text: step.text,
          meta: step.note || '用户确认进入执行稿',
          branch: step.branch,
          page: 'review',
        })
      }

      for (const snapshot of projectState.snapshots) {
        const haystack = `${snapshot.id} ${snapshot.label} ${snapshot.markdown}`
        if (!matchesAll(haystack, terms)) continue
        rows.push({
          id: `${project.id}-snapshot-${snapshot.id}`,
          projectId: project.id,
          projectName,
          kind: 'snapshot',
          title: `${snapshot.id} · ${snapshot.label}`,
          text: snippet(snapshot.markdown, terms, 180),
          meta: `${snapshot.valid ? '已确认摘要' : '已保存的草稿'} · 要求版本 v${snapshot.baseline_version} · ${snapshot.adopted_count} 条步骤`,
          page: 'history',
          updatedAt: snapshot.created_at,
        })
      }
    }
    return rows.sort((a, b) => {
        const aCurrent = a.projectId === state.project.id ? 1 : 0
        const bCurrent = b.projectId === state.project.id ? 1 : 0
        if (aCurrent !== bCurrent) return bCurrent - aCurrent
        return (b.updatedAt || '').localeCompare(a.updatedAt || '')
      })
  }, [projects, state, states, terms])

  const counts = useMemo(() => {
    const result: Record<ResultKind, number> = { constraint: 0, material: 0, step: 0, snapshot: 0 }
    for (const hit of allHits) result[hit.kind] += 1
    return result
  }, [allHits])

  const hits = useMemo(
    () => allHits.filter((row) => filter === 'all' || row.kind === filter),
    [allHits, filter],
  )

  const openHit = (hit: SearchHit) => {
    if (hit.projectId !== state.project.id) {
      notify(`已切换到「${hit.projectName}」，并定位到对应页面。`, 'info')
    }
    onOpenProject(hit.projectId, hit.page)
  }

  return (
    <div className="page-stack search-page">
      <section className="page-intro-row">
        <div>
          <span className="eyebrow">跨会话找回</span>
          <h1>找回之前的决定</h1>
          <p>跨项目搜索共同约束、讨论原文、已确认步骤和历史版本。</p>
        </div>
        <div className="search-scope-note">
          <FolderSearch size={17} />
          <span>{projects.length} 个项目 · {Object.keys(states).length} 个已载入</span>
        </div>
      </section>

      <section className="search-hero">
        <div className="search-input-wrap">
          <Search size={20} />
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索原句、约束编号、项目名或关键词，例如：原图 上传"
            aria-label="跨会话搜索"
          />
          {query ? (
            <button className="icon-button" onClick={() => setQuery('')} aria-label="清空搜索">
              <X size={17} />
            </button>
          ) : null}
        </div>
        <div className="search-suggestions">
          <span>试试</span>
          {suggestions.map((item) => (
            <button key={item} className={cn('suggestion-chip', query === item && 'is-active')} onClick={() => setQuery(item)}>
              {item}
            </button>
          ))}
        </div>
      </section>

      <div className="search-filter-row" role="group" aria-label="筛选搜索结果">
        {([
          ['all', '全部', Object.values(counts).reduce((sum, value) => sum + value, 0)],
          ['constraint', '共同约束', counts.constraint],
          ['material', '讨论材料', counts.material],
          ['step', '已确认步骤', counts.step],
          ['snapshot', '历史版本', counts.snapshot],
        ] as Array<['all' | ResultKind, string, number]>).map(([key, label, count]) => (
          <button
            key={key}
            className={cn('filter-tab', filter === key && 'is-active')}
            onClick={() => setFilter(key)}
          >
            {label}
            <span>{count}</span>
          </button>
        ))}
        {loading ? <span className="search-loading">正在读取其他项目…</span> : null}
      </div>

      {terms.length === 0 ? (
        <section className="search-empty-card">
          <div className="search-empty-orbit"><Sparkles size={25} /></div>
          <h2>输入关键词，找回当时的原句或决定</h2>
          <p>会同时搜索所有项目的共同约束、讨论材料、确认步骤和历史版本。多个词用空格分隔。</p>
          <div className="search-example-grid">
            <button onClick={() => setQuery('原图 上传')}><strong>风险回溯</strong><span>找回曾触发冲突的原句</span></button>
            <button onClick={() => setQuery('确认')}><strong>决定核对</strong><span>查找已由用户确认的任务</span></button>
            <button onClick={() => setQuery('展会')}><strong>范围隔离</strong><span>区分试点与反例材料</span></button>
          </div>
        </section>
      ) : hits.length === 0 ? (
        <section className="search-empty-card compact">
          <div className="search-empty-orbit"><Search size={23} /></div>
          <h2>没有找到“{query.trim()}”</h2>
          <p>试试减少关键词、切换筛选类别，或只输入一个更短的核心词。</p>
          <button className="btn btn-secondary" onClick={() => { setQuery(''); setFilter('all') }}>清空条件</button>
        </section>
      ) : (
        <section className="search-results">
          <div className="search-result-head">
            <span>找到 <strong>{hits.length}</strong> 条相关记录</span>
            <span>当前项目优先排列</span>
          </div>
          <div className="search-result-list">
            {hits.map((hit) => {
              const Icon = kindIcon[hit.kind]
              return (
                <button className="search-result-row" key={hit.id} onClick={() => openHit(hit)}>
                  <span className={cn('search-result-icon', `kind-${hit.kind}`)}><Icon size={18} /></span>
                  <span className="search-result-main">
                    <span className="search-result-topline">
                      <span className="result-kind">{kindLabel[hit.kind]}</span>
                      {hit.branch ? <span className={cn('branch-chip', branchTone(hit.branch))}>{hit.branch}</span> : null}
                      <span className="result-project">{hit.projectName}</span>
                      <span className="result-meta">{hit.meta}</span>
                    </span>
                    <strong className="search-result-title"><Highlighted text={hit.title} terms={terms} /></strong>
                    <span className="search-result-text"><Highlighted text={snippet(hit.text, terms)} terms={terms} /></span>
                  </span>
                  <span className="search-result-side">
                    {hit.updatedAt ? <span><Clock3 size={12} /> {formatTime(hit.updatedAt)}</span> : null}
                    <span className="result-open">打开 <ArrowRight size={14} /></span>
                  </span>
                </button>
              )
            })}
          </div>
        </section>
      )}
    </div>
  )
}