import { classifyCard, normalizeCardState } from './memory.js'
import { taskTree } from './task-tree.js'

const clean = (s) => String(s ?? '').trim().replace(/\s+/g, ' ')

const STOP_WORDS = new Set([
  '使用', '支持', '可以', '需要', '进行', '完成', '开始', '继续', '确认', '当前',
  '项目', '这个', '我们', '已经', '一个', '一些', '然后', '或者', '但是', '因为',
  '所以', '如果', '这样', '那样', '用户', '决定', '方案', '记录', '新增', '更新',
  '修改', '修复', '验证', '测试', '通过', '保留', '默认', '自动', '直接', '提供',
  '相关', '内容', '功能', '问题', '方式', '逻辑', '数据', '代码', '文件', '目录',
  '会话', '对话', '卡片', '状态', '提示', '界面', '页面', '信息',
])

function extractKeywords(text) {
  const s = clean(text).normalize('NFKC').toLowerCase()
  const out = new Set()
  for (const token of s.match(/[a-z0-9_]{2,}|[\p{Script=Han}]{2,}/gu) || []) {
    if (/^[a-z0-9_]/.test(token)) {
      if (!STOP_WORDS.has(token)) out.add(token)
    } else if (token.length <= 4) {
      if (!STOP_WORDS.has(token)) out.add(token)
    } else {
      for (let i = 0; i < token.length - 1; i++) {
        const g = token.slice(i, i + 2)
        if (!STOP_WORDS.has(g)) out.add(g)
      }
    }
  }
  return out
}

export function branchProgress(cards) {
  let done = 0
  let confirmed = 0
  let pending = 0
  let locked = 0
  let history = 0
  let total = 0

  for (const c of cards || []) {
    const bucket = classifyCard(c)
    if (bucket === 'source') continue
    total++
    const st = normalizeCardState(c?.state)
    if (c?.locked === true && (bucket === 'redline' || bucket === 'consensus')) {
      locked++
    }
    if (bucket === 'history') {
      history++
    } else if (st === '已完成') {
      done++
    } else if (bucket === 'redline' || bucket === 'consensus') {
      confirmed++
    } else {
      pending++
    }
  }

  const activeTotal = Math.max(0, total - history)
  const settled = done + confirmed
  const percent = activeTotal > 0 ? Math.round((settled / activeTotal) * 100) : 0
  return { total, activeTotal, done, confirmed, pending, locked, history, percent }
}

export function branchSources(project, cards) {
  const origins = new Set()
  const sessions = new Set()
  let refCount = 0

  for (const c of cards || []) {
    if (c?.origin && String(c.origin).trim()) origins.add(String(c.origin).trim())
    if (c?.sourceSession && String(c.sourceSession).trim()) sessions.add(String(c.sourceSession).trim())
    const refs = Array.isArray(c?.refs) ? c.refs : []
    for (const ref of refs) {
      if (!Array.isArray(ref)) continue
      refCount++
      const k = ref[0]
      const title = project?.chats?.[k]?.[0]
      if (typeof title === 'string' && title.trim()) sessions.add(title.trim())
    }
  }

  return {
    origins: [...origins],
    sessions: [...sessions],
    refCount,
    crossSession: sessions.size >= 2,
    crossAgent: origins.size >= 2,
  }
}

function collectTaskHints(project) {
  const hints = []
  const seen = new Set()
  for (const [agentKey, agent] of Object.entries(project?.agents || {})) {
    const { paths } = taskTree(agent)
    for (const p of paths) {
      const leaf = clean(p.split('/').at(-1))
      if (!leaf || leaf === '主任务' || leaf === '产品开发' || leaf.length < 2) continue
      const key = leaf.toLowerCase()
      if (seen.has(key)) {
        const hit = hints.find((h) => h.key === key)
        if (hit && !hit.agents.includes(agentKey)) hit.agents.push(agentKey)
        continue
      }
      seen.add(key)
      hints.push({
        key,
        name: leaf,
        path: p,
        agents: [agentKey],
        terms: extractKeywords(leaf),
      })
    }
  }
  return hints
}

function findMatchingTaskHint(card, taskHints) {
  const hay = clean(`${card.title || ''} ${card.summary || ''} ${card.sourceSession || ''}`).toLowerCase()
  if (!hay) return null
  let best = null
  let bestScore = 0
  for (const hint of taskHints) {
    let score = 0
    if (hay.includes(hint.key)) score += 6
    else {
      for (const term of hint.terms) {
        if (term.length >= 2 && hay.includes(term)) score += 2
      }
    }
    if (score >= 4 && score > bestScore) {
      bestScore = score
      best = hint
    }
  }
  return best
}

function findKeywordClusterName(unassignedEntries) {
  if (unassignedEntries.length < 2) return null
  const termToEntries = new Map()
  for (const entry of unassignedEntries) {
    const terms = extractKeywords(`${entry.card.title || ''} ${entry.card.summary || ''}`)
    for (const t of terms) {
      if (!termToEntries.has(t)) termToEntries.set(t, [])
      termToEntries.get(t).push(entry)
    }
  }

  let best = null
  for (const [term, list] of termToEntries.entries()) {
    if (list.length < 2 || term.length < 2) continue
    // Prefer terms appearing across multiple sessions or multiple cards
    const sessions = new Set(list.map((e) => (e.card.sourceSession || e.card.refs?.[0]?.[0]) ?? e.id))
    const score = list.length * 2 + sessions.size * 3 + Math.min(2, term.length - 1)
    if (!best || score > best.score) {
      best = { term, list, score }
    }
  }
  return best
}

/**
 * Discover content topics, sub-branches, multi-source attribution, and independent progress
 * locally and deterministically without mandatory external API calls.
 */
export function discoverBranches(project) {
  const topics = Array.isArray(project?.topics) && project.topics.length ? project.topics : ['未分类']
  const taskHints = collectTaskHints(project)
  const allEntries = Object.entries(project?.cards || {})
    .filter(([, card]) => classifyCard(card) !== 'source')
    .map(([id, card]) => ({ id, card }))

  const topicResults = topics.map((topicName, topicIndex) => {
    const entries = allEntries.filter((e) => (Number.isInteger(e.card.c) ? e.card.c : 0) === topicIndex)
    const branchMap = new Map()
    const proposals = []
    const unassigned = []

    const addToBranch = (name, entry, taskPath = '') => {
      const bName = clean(name) || '默认主线'
      if (!branchMap.has(bName)) branchMap.set(bName, { name: bName, entries: [], taskLinks: new Set() })
      const slot = branchMap.get(bName)
      slot.entries.push(entry)
      if (taskPath) slot.taskLinks.add(taskPath)
    }

    for (const entry of entries) {
      const explicitBranch = clean(entry.card.branch)
      if (explicitBranch) {
        addToBranch(explicitBranch, entry)
        continue
      }
      if (topicName.includes('/')) {
        const sub = clean(topicName.split('/').slice(1).join('/'))
        if (sub) {
          addToBranch(sub, entry)
          continue
        }
      }
      const hint = findMatchingTaskHint(entry.card, taskHints)
      if (hint) {
        addToBranch(hint.name, entry, hint.path)
        if (!entry.card.locked) {
          proposals.push({
            cardId: entry.id,
            cardTitle: entry.card.title,
            currentBranch: '',
            suggestedBranch: hint.name,
            reason: `匹配任务分支「${hint.path}」`,
            locked: false,
          })
        }
      } else {
        unassigned.push(entry)
      }
    }

    // Cluster remaining unassigned cards that share strong cross-card/cross-session keywords
    let pool = unassigned.slice()
    for (let round = 0; round < 3 && pool.length >= 2; round++) {
      const hit = findKeywordClusterName(pool)
      if (!hit) break
      const clusterIds = new Set(hit.list.map((e) => e.id))
      const label = hit.term
      for (const entry of hit.list) {
        addToBranch(label, entry)
        if (!entry.card.locked) {
          proposals.push({
            cardId: entry.id,
            cardTitle: entry.card.title,
            currentBranch: '',
            suggestedBranch: label,
            reason: `与同板块 ${hit.list.length} 张卡片共享关键词「${label}」`,
            locked: false,
          })
        }
      }
      pool = pool.filter((e) => !clusterIds.has(e.id))
    }

    for (const entry of pool) {
      addToBranch('未细分', entry)
    }

    const subBranches = [...branchMap.values()]
      .map((b) => {
        const cards = b.entries.map((e) => e.card)
        return {
          name: b.name,
          cardIds: b.entries.map((e) => e.id),
          progress: branchProgress(cards),
          sources: branchSources(project, cards),
          taskLinks: [...b.taskLinks],
        }
      })
      .sort((a, b) => {
        if (a.name === '未细分' && b.name !== '未细分') return 1
        if (b.name === '未细分' && a.name !== '未细分') return -1
        return b.cardIds.length - a.cardIds.length || a.name.localeCompare(b.name, 'zh-CN')
      })

    const topicCards = entries.map((e) => e.card)
    return {
      topicIndex,
      topicName,
      progress: branchProgress(topicCards),
      sources: branchSources(project, topicCards),
      subBranches,
      proposals,
    }
  })

  const proposals = topicResults.flatMap((t) => t.proposals)
  return {
    topics: topicResults,
    proposals,
    totalBranches: topicResults.reduce((s, t) => s + t.subBranches.filter((b) => b.name !== '未细分').length, 0),
    totalCards: allEntries.length,
  }
}

export function applyBranchProposals(project, selectedProposals) {
  let applied = 0
  let skippedLocked = 0
  const nextCards = { ...(project?.cards || {}) }

  for (const prop of selectedProposals || []) {
    const id = prop?.cardId
    const branch = clean(prop?.suggestedBranch)
    if (!id || !branch || !nextCards[id]) continue
    const card = nextCards[id]
    if (card.locked === true) {
      skippedLocked++
      continue
    }
    if (clean(card.branch) === branch) continue
    nextCards[id] = { ...card, branch }
    applied++
  }

  return { cards: nextCards, applied, skippedLocked }
}
