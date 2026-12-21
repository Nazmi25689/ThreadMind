import { classifyCards, isEnvInjectionText } from './memory.js'

export const AGENT_STATUSES = {
  active: { label: '主力使用中', dot: 'green', desc: '当前高频推进开发' },
  handoff: { label: '交接中 / 待核对', dot: 'amber', desc: '额度紧张或有新进展待确认' },
  synced: { label: '已同步 · 可接手', dot: 'blue', desc: '已对齐最新共享记忆' },
  standby: { label: '较少使用 / 待命', dot: 'gray', desc: '当前低频或暂停等待接力' },
}

export function blankProject(name, id) {
  return { id, name, topics: ['反重力会话'], chats: [], meta: {}, cards: {}, edges: [], history: [], limits: [], pos: {}, agents: {}, organized: {} }
}

const BUILTIN_PROVIDERS = new Set(['antigravity', 'codex', 'workbuddy'])

function providerLabel(provider, displayName = '') {
  if (displayName) return displayName
  return provider === 'codex' ? 'Codex' : provider === 'workbuddy' ? 'WorkBuddy' : provider === 'antigravity' ? 'Antigravity' : String(provider || 'Agent')
}

function providerTopicLabel(provider, displayName = '') {
  if (provider === 'codex') return 'Codex 会话'
  if (provider === 'workbuddy') return 'WorkBuddy 会话'
  if (provider === 'antigravity') return '反重力会话'
  return `${displayName || provider || '自定义'} 会话`
}

function getSessionMap(p, provider) {
  if (!p) return null
  if (BUILTIN_PROVIDERS.has(provider)) return p[provider]
  return p.customSessions?.[provider]
}

function setSessionMap(p, provider, sessionId, chatIndex) {
  if (BUILTIN_PROVIDERS.has(provider)) {
    p[provider] ??= {}
    p[provider][sessionId] = { chat: chatIndex }
  } else {
    p.customSessions ??= {}
    p.customSessions[provider] ??= {}
    p.customSessions[provider][sessionId] = { chat: chatIndex }
  }
}

function extract(session, provider = 'antigravity', displayName = '') {
  const tag = providerLabel(provider, displayName)
  const lines = session.messages.map((m) => m.role + '：' + m.content)
  const meta = session.messages.map((m) => tag + ' · ' + m.at + ' · 步骤 ' + m.step)
  return { lines, meta }
}

export function inspectSession(p, session, provider = 'antigravity', displayName = '') {
  const { lines, meta } = extract(session, provider, displayName)
  const map = getSessionMap(p, provider)
  const previous = map?.[session.id]
  if (!previous) return { kind: '新增', added: lines.length }
  const k = previous.chat
  const old = p.chats[k].slice(1)
  const prefix = old.every((line, i) => line === lines[i] && p.meta?.[k]?.[i] === meta[i])
  if (!prefix) return { kind: '有改写，另存新版', added: lines.length }
  if (lines.length === old.length) return { kind: '已导入', added: 0 }
  return { kind: '追加', added: lines.length - old.length, chat: k }
}

// Never mutate previously committed arrays. Undo and SQLite snapshots share their identity.
export function ingest(p, sessions, uuid = () => crypto.randomUUID(), provider = 'antigravity', workspacePath = '', displayName = '') {
  const changes = []
  const label = providerTopicLabel(provider, displayName)
  for (const session of sessions) {
    const plan = inspectSession(p, session, provider, displayName)
    if (!plan.added) continue
    const { lines, meta } = extract(session, provider, displayName)
    const k = plan.chat ?? p.chats.length
    const title = session.title
    p.chats[k] = [title, ...lines]
    p.meta = { ...p.meta }
    p.meta[k] = meta
    setSessionMap(p, provider, session.id, k)
    if (plan.chat === undefined) {
      if (!Array.isArray(p.topics) || !p.topics.length) p.topics = ['未分类']
      let c = p.topics.indexOf(label)
      if (c < 0) c = p.topics.push(label) - 1
      const firstReal = session.messages.findIndex((m) => m.role === '用户' && !isEnvInjectionText(m.content))
      const firstAny = session.messages.findIndex((m) => m.role === '用户')
      const first = firstReal >= 0 ? firstReal : Math.max(0, firstAny)
      p.cards['n' + uuid()] = {
        c,
        type: '会话',
        title,
        summary: (lines[first] || '').slice(0, 180),
        refs: [[k, first]],
        origin: provider,
      }
    }
    changes.push(k)
  }

  p.agents ??= {}
  const prev = p.agents[provider] || {}
  const totalCount = Object.keys(getSessionMap(p, provider) || {}).length
  p.agents[provider] = {
    // Session imports must preserve checkpoint metadata, including nested tasks.
    ...prev,
    id: provider,
    name: prev.name || providerLabel(provider, displayName),
    platform: provider,
    status: prev.status || 'active',
    workspacePath: workspacePath || prev.workspacePath || p.agWorkspace || '',
    currentTask: prev.currentTask ?? `已同步 ${totalCount} 个${providerLabel(provider, displayName)}会话`,
    completed: prev.completed || [],
    nextSteps: prev.nextSteps || [],
    updatedAt: prev.updatedAt ?? new Date().toISOString(),
  }
  return changes
}

export function ensureProjectAgents(p) {
  if (!p) return {}
  if (p.agents && Object.keys(p.agents).length > 0) return p.agents
  const out = {}
  const agCount = Object.keys(p.antigravity || {}).length
  const cxCount = Object.keys(p.codex || {}).length
  const wbCount = Object.keys(p.workbuddy || {}).length
  if (agCount > 0 || p.agWorkspace) {
    out.antigravity = {
      id: 'antigravity',
      name: 'Antigravity',
      platform: 'antigravity',
      status: 'standby',
      workspacePath: p.agWorkspace || '',
      currentTask: agCount ? `已导入 ${agCount} 个会话，待命随时接手` : '待命状态',
      completed: [],
      nextSteps: [],
      updatedAt: '',
    }
  }
  if (cxCount > 0) {
    out.codex = {
      id: 'codex',
      name: 'Codex',
      platform: 'codex',
      status: 'active',
      workspacePath: '',
      currentTask: `已导入 ${cxCount} 个会话`,
      completed: [],
      nextSteps: [],
      updatedAt: '',
    }
  }
  if (wbCount > 0) {
    out.workbuddy = {
      id: 'workbuddy',
      name: 'WorkBuddy',
      platform: 'workbuddy',
      status: 'standby',
      workspacePath: '',
      currentTask: `已导入 ${wbCount} 个会话`,
      completed: [],
      nextSteps: [],
      updatedAt: '',
    }
  }
  for (const [cid, cmap] of Object.entries(p.customSessions || {})) {
    const cnt = Object.keys(cmap || {}).length
    if (cnt > 0 && !out[cid]) {
      out[cid] = {
        id: cid,
        name: cid,
        platform: cid,
        status: 'standby',
        workspacePath: '',
        currentTask: `已导入 ${cnt} 个会话`,
        completed: [],
        nextSteps: [],
        updatedAt: '',
      }
    }
  }
  return out
}

export function getPendingRange(p, k) {
  const total = Math.max(0, (p?.chats?.[k]?.length || 1) - 1)
  const done = Math.min(total, Math.max(0, Number(p?.organized?.[k] || 0)))
  return { total, done, pending: Math.max(0, total - done) }
}

export function buildHandoffMarkdown(p) {
  const agents = Object.entries(ensureProjectAgents(p))
  const topics = Array.isArray(p.topics) ? p.topics : []
  const buckets = classifyCards(p.cards || {})
  const handoffs = Array.isArray(p.handoffs) ? p.handoffs.slice(-5).reverse() : []
  const topicOf = (c) => (topics[c.c] ? `${topics[c.c]}·` : '')
  const evidenceTag = (c) => (!Array.isArray(c.refs) || !c.refs.length ? ' [依据待补]' : '')

  return [
    `# 思绪（ThreadMind）无缝接手包 · ${p.name}`,
    '',
    '## 1. Agent 停点与最近变更',
    ...(agents.length
      ? agents.map(([k, a]) => {
          const out = [`- **${a.name || k}** [${AGENT_STATUSES[a.status]?.label || '待命'}]${a.stage ? ` · 阶段：${a.stage}` : ''} · 目录：\`${a.workspacePath || '未记录'}\` · 当前：${a.primaryTask?a.primaryTask+' · ':''}${a.currentTask || '暂无'}`]
          if (Array.isArray(a.completed) && a.completed.length) out.push(`  - 已完成：${a.completed.join('；')}`)
          if (Array.isArray(a.nextSteps) && a.nextSteps.length) out.push(`  - 下一步：${a.nextSteps.join('；')}`)
          for(const t of a.tasks||[]) out.push('  - '+t.taskName+' · '+t.currentTask+(t.nextSteps?.length?'（下一步：'+t.nextSteps.join('；')+'）':''))
          return out.join('\n')
        })
      : ['- 暂无已登记的 Agent']),
    ...(handoffs.length
      ? ['', '### 最近接力变更记录', ...handoffs.map((h) => {
          const out = [`- **${h.agentName || h.agent}**${h.taskName?' · '+h.taskName:''}${h.stage ? ` · ${h.stage}` : ''}：${h.currentTask || ''}`]
          if (Array.isArray(h.changedFiles) && h.changedFiles.length) out.push(`  - 改动文件：${h.changedFiles.join('；')}`)
          if (Array.isArray(h.pitfalls) && h.pitfalls.length) out.push(`  - 踩坑与解法：${h.pitfalls.join('；')}`)
          if (Array.isArray(h.verified) && h.verified.length) out.push(`  - 已验证：${h.verified.join('；')}`)
          if (Array.isArray(h.nextSteps) && h.nextSteps.length) out.push(`  - 下一步：${h.nextSteps.join('；')}`)
          return out.join('\n')
        })]
      : []),
    '',
    '## 2. 锁定红线（明确锁定且有效）',
    ...(p.limits || []).map((l) => `- [红线] ${l}`),
    ...buckets.redlines.map(({ card: c, state }) => `- [锁定·${state}·${c.type}] **${c.title}**：${c.summary}${evidenceTag(c)}`),
    ...(!buckets.redlines.length && !(p.limits || []).length ? ['- 暂无'] : []),
    '',
    '## 3. 已确认决定（现行共识）',
    ...(buckets.consensus.length
      ? buckets.consensus.map(({ card: c, state }) => `- [${topicOf(c)}${state}·${c.type}] **${c.title}**：${c.summary}${evidenceTag(c)}`)
      : ['- 暂无']),
    '',
    '## 4. 待确认 / 待人工复核',
    ...buckets.pending.map(({ card: c, state }) => `- [${state}${c.locked ? '·锁定冲突' : ''}] **${c.title}**：${c.summary}${evidenceTag(c)}`),
    ...buckets.review.map(({ card: c }) => `- [旧卡待复核${c.locked ? '·已锁定' : ''}] **${c.title}**：${c.summary}${evidenceTag(c)}`),
    ...(!buckets.pending.length && !buckets.review.length ? ['- 暂无'] : []),
    '',
    '## 5. 历史（已否决 / 暂缓 / 已替代）',
    ...(buckets.history.length
      ? buckets.history.map(({ card: c, state }) => `- [${c.locked ? '锁定·' : ''}${state}] **${c.title}**：${c.summary}`)
      : ['- 暂无']),
  ].join('\n')
}

export function asMarkdown(sessions) {
  const plain = (s) => s.replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[ch])
  return sessions
    .map(
      (s) =>
        '# ' +
        plain(s.title.replace(/[\r\n]+/g, ' ')) +
        '\n\n' +
        s.messages
          .map(
            (m) =>
              '## ' +
              m.role +
              ' · ' +
              plain(m.at) +
              ' · ' +
              m.step +
              '\n\n' +
              m.content
                .split('\n')
                .map((l) => '    ' + l)
                .join('\n')
          )
          .join('\n\n')
    )
    .join('\n\n---\n\n')
}
