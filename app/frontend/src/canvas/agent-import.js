export const AGENT_STATUSES = {
  active: { label: '主力使用中', dot: 'green', desc: '当前高频推进开发' },
  handoff: { label: '交接中 / 待核对', dot: 'amber', desc: '额度紧张或有新进展待确认' },
  synced: { label: '已同步 · 可接手', dot: 'blue', desc: '已对齐最新共享记忆' },
  standby: { label: '较少使用 / 待命', dot: 'gray', desc: '当前低频或暂停等待接力' },
}

export function blankProject(name, id) {
  return { id, name, topics: ['反重力会话'], chats: [], meta: {}, cards: {}, edges: [], history: [], limits: [], pos: {}, agents: {}, organized: {} }
}

function providerLabel(provider) {
  return provider === 'codex' ? 'Codex' : 'Antigravity'
}

function extract(session, provider = 'antigravity') {
  const tag = providerLabel(provider)
  const lines = session.messages.map((m) => m.role + '：' + m.content)
  const meta = session.messages.map((m) => tag + ' · ' + m.at + ' · 步骤 ' + m.step)
  return { lines, meta }
}

export function inspectSession(p, session, provider = 'antigravity') {
  const { lines, meta } = extract(session, provider)
  const map = provider === 'codex' ? p?.codex : p?.antigravity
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
export function ingest(p, sessions, uuid = () => crypto.randomUUID(), provider = 'antigravity', workspacePath = '') {
  const changes = []
  const label = provider === 'codex' ? 'Codex 会话' : '反重力会话'
  const mapKey = provider === 'codex' ? 'codex' : 'antigravity'
  for (const session of sessions) {
    const plan = inspectSession(p, session, provider)
    if (!plan.added) continue
    const { lines, meta } = extract(session, provider)
    const k = plan.chat ?? p.chats.length
    const title = session.title
    p.chats[k] = [title, ...lines]
    p.meta = { ...p.meta }
    p.meta[k] = meta
    p[mapKey] ??= {}
    p[mapKey][session.id] = { chat: k }
    if (plan.chat === undefined) {
      let c = p.topics.indexOf(label)
      if (c < 0) c = p.topics.push(label) - 1
      const first = Math.max(0, session.messages.findIndex((m) => m.role === '用户'))
      p.cards['n' + uuid()] = {
        c,
        type: '会话',
        title,
        summary: lines[Math.max(0, first)].slice(0, 180),
        refs: [[k, Math.max(0, first)]],
        origin: provider,
      }
    }
    changes.push(k)
  }

  p.agents ??= {}
  const prev = p.agents[provider] || {}
  p.agents[provider] = {
    id: provider,
    name: prev.name || providerLabel(provider),
    platform: provider,
    status: prev.status || 'active',
    workspacePath: workspacePath || prev.workspacePath || p.agWorkspace || '',
    currentTask: prev.currentTask || `已同步 ${Object.keys(p[mapKey] || {}).length} 个${providerLabel(provider)}会话`,
    completed: prev.completed || [],
    nextSteps: prev.nextSteps || [],
    updatedAt: new Date().toISOString(),
  }
  return changes
}

export function ensureProjectAgents(p) {
  if (!p) return {}
  if (p.agents && Object.keys(p.agents).length > 0) return p.agents
  const out = {}
  const agCount = Object.keys(p.antigravity || {}).length
  const cxCount = Object.keys(p.codex || {}).length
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
  return out
}

export function getPendingRange(p, k) {
  const total = Math.max(0, (p?.chats?.[k]?.length || 1) - 1)
  const done = Math.min(total, Math.max(0, Number(p?.organized?.[k] || 0)))
  return { total, done, pending: Math.max(0, total - done) }
}

export function buildHandoffMarkdown(p) {
  const agents = Object.entries(ensureProjectAgents(p))
  const cards = Object.values(p.cards || {})
  const topics = Array.isArray(p.topics) ? p.topics : []
  const isRedline = (c) => c.locked || c.type === '约束'
  const isRejected = (c) => c.state === '已否决' || c.state === '暂缓'
  const isPending = (c) => c.state === '待核对' || c.state === '待确认'

  const redlines = cards.filter(isRedline)
  const consensus = cards.filter((c) => !isRedline(c) && !isRejected(c) && !isPending(c))
  const rejected = cards.filter((c) => !isRedline(c) && isRejected(c))
  const pending = cards.filter((c) => !isRedline(c) && isPending(c))
  const handoffs = Array.isArray(p.handoffs) ? p.handoffs.slice(-5).reverse() : []
  const topicOf = (c) => (topics[c.c] ? `${topics[c.c]}·` : '')

  return [
    `# 思绪（ThreadMind）无缝接手包 · ${p.name}`,
    '',
    '## 1. 已连接的 Agent 状态',
    ...(agents.length
      ? agents.map(([k, a]) => {
          const out = [`- **${a.name || k}** [${AGENT_STATUSES[a.status]?.label || '待命'}]${a.stage ? ` · 阶段：${a.stage}` : ''} · 目录：\`${a.workspacePath || '未记录'}\` · 当前：${a.currentTask || '暂无'}`]
          if (Array.isArray(a.completed) && a.completed.length) out.push(`  - 已完成：${a.completed.join('；')}`)
          if (Array.isArray(a.nextSteps) && a.nextSteps.length) out.push(`  - 下一步：${a.nextSteps.join('；')}`)
          return out.join('\n')
        })
      : ['- 暂无已登记的 Agent']),
    '',
    '## 2. 最近接力变更记录（在上一棒基础上的具体修改）',
    ...(handoffs.length
      ? handoffs.map((h) => {
          const out = [`- **${h.agentName || h.agent}**${h.stage ? ` · ${h.stage}` : ''}：${h.currentTask || ''}`]
          if (Array.isArray(h.changedFiles) && h.changedFiles.length) out.push(`  - 改动文件：${h.changedFiles.join('；')}`)
          if (Array.isArray(h.pitfalls) && h.pitfalls.length) out.push(`  - 踩坑与解法：${h.pitfalls.join('；')}`)
          if (Array.isArray(h.verified) && h.verified.length) out.push(`  - 已验证：${h.verified.join('；')}`)
          if (Array.isArray(h.nextSteps) && h.nextSteps.length) out.push(`  - 下一步：${h.nextSteps.join('；')}`)
          return out.join('\n')
        })
      : ['- 暂无多棒次变更记录']),
    '',
    '## 3. 锁定红线与硬约束（绝对不可违背）',
    ...(p.limits || []).map((l) => `- [红线] ${l}`),
    ...redlines.map((c) => `- [${c.locked ? '锁定·' : ''}${c.type}] **${c.title}**：${c.summary}`),
    ...(!redlines.length && !(p.limits || []).length ? ['- 暂无'] : []),
    '',
    '## 4. 现行共识与核心决定',
    ...(consensus.length ? consensus.map((c) => `- [${topicOf(c)}${c.type}] **${c.title}**：${c.summary}`) : ['- 暂无']),
    '',
    '## 5. 已否决 / 暂缓（避免重复踩坑）',
    ...(rejected.length ? rejected.map((c) => `- [${c.state}] **${c.title}**：${c.summary}`) : ['- 暂无']),
    '',
    '## 6. 待人工核对',
    ...(pending.length ? pending.map((c) => `- [${c.state}] **${c.title}**：${c.summary}`) : ['- 暂无']),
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
