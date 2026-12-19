import { DatabaseSync } from 'node:sqlite'
import readline from 'node:readline'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

export function defaultDbPath() {
  if (process.env.THREADMIND_DB) return process.env.THREADMIND_DB
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
  return path.join(appData, 'ThreadMind', 'memory.db')
}

export function openWarehouse(dbPath = defaultDbPath()) {
  const dir = path.dirname(dbPath)
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  const db = new DatabaseSync(dbPath)
  db.exec(`
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY, path TEXT UNIQUE NOT NULL);
    CREATE TABLE IF NOT EXISTS sources(id TEXT PRIMARY KEY, body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS workspace(id INTEGER PRIMARY KEY CHECK(id=1), body TEXT NOT NULL);
  `)
  return db
}

function readWorkspace(db) {
  const row = db.prepare('SELECT body FROM workspace WHERE id=1').get()
  if (!row) return null
  return JSON.parse(row.body)
}

function writeWorkspace(db, state, newSources = []) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const insert = db.prepare('INSERT INTO sources VALUES(?,?)')
    for (const [id, lines] of newSources) {
      insert.run(id, JSON.stringify(lines))
    }
    db.prepare('INSERT OR REPLACE INTO workspace VALUES(1,?)').run(JSON.stringify(state))
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}

function findProject(state, query) {
  const projects = state?.data?.projects || []
  if (!projects.length) return null
  if (!query) return projects[state.v?.p ?? 0] || projects[0]
  const q = String(query).trim().toLowerCase()
  return (
    projects.find((p) => p.id === query) ||
    projects.find((p) => p.name.toLowerCase() === q) ||
    projects.find((p) => p.name.toLowerCase().includes(q)) ||
    null
  )
}

function statusLabel(status) {
  switch (status) {
    case 'active': return '🟢 主力使用中'
    case 'handoff': return '🟠 交接中 / 待核对'
    case 'synced': return '🔵 已同步 · 可接手'
    default: return '⚪ 较少使用 / 待命'
  }
}

const TOOLS = [
  {
    name: 'threadmind_list_projects',
    description: '列出思绪（ThreadMind）本地共享记忆仓库中的所有项目及其已连接的 Agent 状态。',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'threadmind_get_handoff',
    description: '1 秒接手指定项目：获取锁定红线、已确认共识、已否决的坑、待核对项、以及各 Agent 的工作区位置与最新交接停点。',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string', description: '项目名称或 ID（留空则返回当前激活项目）' },
      },
    },
  },
  {
    name: 'threadmind_search_evidence',
    description: '按关键词在项目记忆卡片与原始对话记录中检索原话证据，避免读取整份工程目录。',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string', description: '项目名称或 ID（留空则搜当前项目）' },
        query: { type: 'string', description: '检索关键词' },
      },
      required: ['query'],
    },
  },
  {
    name: 'threadmind_save_checkpoint',
    description: '保存当前 Agent 的工作进度与接力停点（状态、工作目录、正在做什么、已完成、下一步），供下一个 Agent 无缝接手。',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string', description: '项目名称或 ID' },
        agent: { type: 'string', description: 'Agent 标识，如 codex、antigravity、claude-code' },
        status: { type: 'string', enum: ['active', 'handoff', 'synced', 'standby'], description: '当前状态颜色' },
        stage: { type: 'string', description: '可选：当前阶段或版本号，如 0.4.5' },
        workspacePath: { type: 'string', description: '当前本地项目目录路径' },
        currentTask: { type: 'string', description: '当前正在做的事' },
        completed: { type: 'array', items: { type: 'string' }, description: '已完成事项' },
        changedFiles: { type: 'array', items: { type: 'string' }, description: '可选：本棒改了哪些文件及说明' },
        pitfalls: { type: 'array', items: { type: 'string' }, description: '可选：本棒踩过的坑与解决方法' },
        verified: { type: 'array', items: { type: 'string' }, description: '可选：已通过的测试/验证' },
        nextSteps: { type: 'array', items: { type: 'string' }, description: '下一步待办' },
      },
      required: ['agent', 'currentTask'],
    },
  },
  {
    name: 'threadmind_propose_memory',
    description: '向思绪共享仓库提议一条新记忆卡片（默认标记为待核对，绝不静默覆盖用户已锁定的红线或决定）。',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string', description: '项目名称或 ID' },
        agent: { type: 'string', description: '提议来源 Agent，如 codex 或 antigravity' },
        topic: { type: 'string', description: '所属主题名（不存在时归入首个主题或未分类）' },
        type: { type: 'string', description: '类型：目标/决定/约束/问题/经验/进展/待办/想法' },
        title: { type: 'string', description: '简短标题' },
        summary: { type: 'string', description: '大白话摘要' },
        quote: { type: 'string', description: '可选：原话依据' },
      },
      required: ['agent', 'title', 'summary'],
    },
  },
]

export function callTool(db, name, args = {}) {
  const state = readWorkspace(db)
  if (!state) {
    return { isError: true, content: [{ type: 'text', text: '思绪本地仓库尚未初始化，请先打开一次 ThreadMind 桌面端。' }] }
  }

  if (name === 'threadmind_list_projects') {
    const list = (state.data?.projects || []).map((p, idx) => ({
      id: p.id,
      name: p.name,
      isCurrent: idx === (state.v?.p ?? 0),
      cardCount: Object.keys(p.cards || {}).length,
      chatCount: (p.chats || []).length,
      agents: Object.entries(p.agents || {}).map(([k, a]) => ({
        id: k,
        name: a.name || k,
        status: statusLabel(a.status),
        workspacePath: a.workspacePath || '',
        currentTask: a.currentTask || '',
      })),
    }))
    return { content: [{ type: 'text', text: JSON.stringify(list, null, 2) }] }
  }

  const p = findProject(state, args.project)
  if (!p) {
    return { isError: true, content: [{ type: 'text', text: `未找到项目：${args.project}` }] }
  }

  if (name === 'threadmind_get_handoff') {
    const entries = Object.entries(p.cards || {})
    const topics = Array.isArray(p.topics) ? p.topics : []
    const isRedline = (c) => c.locked || c.type === '约束'
    const isRejected = (c) => c.state === '已否决' || c.state === '暂缓'
    const isPending = (c) => c.state === '待核对' || c.state === '待确认'

    const redlines = entries.map(([, c]) => c).filter(isRedline)
    const consensus = entries.map(([, c]) => c).filter((c) => !isRedline(c) && !isRejected(c) && !isPending(c))
    const rejected = entries.map(([, c]) => c).filter((c) => !isRedline(c) && isRejected(c))
    const pending = entries.map(([, c]) => c).filter((c) => !isRedline(c) && isPending(c))
    const evolved = entries.map(([, c]) => c).filter((c) => Array.isArray(c.trail) && c.trail.length > 0)
    const agents = Object.entries(p.agents || {})
    const handoffs = Array.isArray(p.handoffs) ? p.handoffs.slice(-5).reverse() : []

    const fmtAgent = ([k, a]) => {
      const stageTag = a.stage ? ` · 阶段：${a.stage}` : ''
      const out = [`- **${a.name || k}** [${statusLabel(a.status)}]${stageTag} · 目录：\`${a.workspacePath || '未记录'}\` · 当前：${a.currentTask || '暂无'}`]
      if (Array.isArray(a.completed) && a.completed.length) out.push(`  - 已完成：${a.completed.join('；')}`)
      if (Array.isArray(a.nextSteps) && a.nextSteps.length) out.push(`  - 下一步：${a.nextSteps.join('；')}`)
      return out.join('\n')
    }

    const fmtHandoff = (h) => {
      const head = `- **${h.agentName || h.agent}**${h.stage ? ` · ${h.stage}` : ''}（${(h.at || '').slice(0, 16).replace('T', ' ')}）：${h.currentTask || ''}`
      const out = [head]
      if (Array.isArray(h.changedFiles) && h.changedFiles.length) out.push(`  - 改动文件：${h.changedFiles.join('；')}`)
      if (Array.isArray(h.pitfalls) && h.pitfalls.length) out.push(`  - 踩坑与解法：${h.pitfalls.join('；')}`)
      if (Array.isArray(h.verified) && h.verified.length) out.push(`  - 已验证：${h.verified.join('；')}`)
      if (Array.isArray(h.nextSteps) && h.nextSteps.length) out.push(`  - 下一步：${h.nextSteps.join('；')}`)
      return out.join('\n')
    }

    const topicOf = (c) => (topics[c.c] ? `${topics[c.c]}·` : '')

    const lines = [
      `# 思绪（ThreadMind）无缝接手包 · ${p.name}`,
      '',
      '## 1. 已连接的 Agent 状态',
      ...(agents.length ? agents.map(fmtAgent) : ['- 暂无已登记的 Agent']),
      '',
      '## 2. 最近接力变更记录（在上一棒基础上的具体修改）',
      ...(handoffs.length ? handoffs.map(fmtHandoff) : ['- 暂无多棒次变更记录（后续 Agent 保存停点时会自动沉淀）']),
      '',
      '## 3. 锁定红线与硬约束（绝对不可违背）',
      ...(p.limits || []).map((l) => `- [红线] ${l}`),
      ...redlines.map((c) => `- [${c.locked ? '锁定·' : ''}${c.type}] **${c.title}**：${c.summary}`),
      ...(!redlines.length && !(p.limits || []).length ? ['- 暂无锁定红线'] : []),
      '',
      '## 4. 现行共识与核心决定',
      ...(consensus.length ? consensus.map((c) => `- [${topicOf(c)}${c.type}] **${c.title}**：${c.summary}`) : ['- 暂无']),
      '',
      '## 5. 最近想法演变',
      ...(evolved.length
        ? evolved.map((c) => `- **${c.title}**：${c.trail.slice(-3).map((t) => (typeof t === 'string' ? t : t.title || t.to || JSON.stringify(t))).join(' → ')}`)
        : ['- 暂无']),
      '',
      '## 6. 已否决 / 暂缓（避免重复踩坑）',
      ...(rejected.length ? rejected.map((c) => `- [${c.state}] **${c.title}**：${c.summary}`) : ['- 暂无']),
      '',
      '## 7. 待人工核对',
      ...(pending.length ? pending.map((c) => `- [${c.state}] **${c.title}**：${c.summary}`) : ['- 暂无']),
    ]
    return { content: [{ type: 'text', text: lines.join('\n') }] }
  }

  if (name === 'threadmind_search_evidence') {
    const q = String(args.query || '').trim().toLowerCase()
    if (!q) return { content: [{ type: 'text', text: '请提供检索关键词。' }] }
    const hits = []
    for (const [id, c] of Object.entries(p.cards || {})) {
      if (`${c.title} ${c.summary} ${c.type}`.toLowerCase().includes(q)) {
        hits.push({ kind: 'card', id, title: c.title, state: c.state || '未标记', locked: !!c.locked, summary: c.summary })
      }
    }
    const findSrc = db.prepare('SELECT body FROM sources WHERE id=?')
    for (const [idx, sourceId] of (p.chats || []).entries()) {
      const row = typeof sourceId === 'string' ? findSrc.get(sourceId) : null
      const chat = row ? JSON.parse(row.body) : Array.isArray(sourceId) ? sourceId : null
      if (!chat) continue
      const chatTitle = chat[0] || `会话 ${idx + 1}`
      for (let i = 1; i < chat.length; i++) {
        if (String(chat[i]).toLowerCase().includes(q)) {
          hits.push({ kind: 'quote', chat: chatTitle, line: i, text: String(chat[i]).slice(0, 260) })
          if (hits.length >= 15) break
        }
      }
      if (hits.length >= 15) break
    }
    return { content: [{ type: 'text', text: hits.length ? JSON.stringify(hits, null, 2) : `未找到与「${args.query}」相关的证据。` }] }
  }

  if (name === 'threadmind_save_checkpoint') {
    const key = String(args.agent || '').trim().toLowerCase()
    if (!key) return { isError: true, content: [{ type: 'text', text: '缺少 agent 参数' }] }
    p.agents = p.agents || {}
    const prev = p.agents[key] || {}
    const now = new Date().toISOString()
    const nextAgent = {
      ...prev,
      id: key,
      name: prev.name || (key === 'codex' ? 'Codex' : key === 'antigravity' ? 'Antigravity' : args.agent),
      platform: prev.platform || key,
      status: args.status || prev.status || 'active',
      stage: args.stage || prev.stage || '',
      workspacePath: args.workspacePath || prev.workspacePath || '',
      currentTask: args.currentTask,
      completed: Array.isArray(args.completed) ? args.completed : (prev.completed || []),
      changedFiles: Array.isArray(args.changedFiles) ? args.changedFiles : (prev.changedFiles || []),
      pitfalls: Array.isArray(args.pitfalls) ? args.pitfalls : (prev.pitfalls || []),
      verified: Array.isArray(args.verified) ? args.verified : (prev.verified || []),
      nextSteps: Array.isArray(args.nextSteps) ? args.nextSteps : (prev.nextSteps || []),
      updatedAt: now,
    }
    p.agents[key] = nextAgent
    const handoffEntry = {
      id: 'hf_' + crypto.randomBytes(4).toString('hex'),
      at: now,
      agent: key,
      agentName: nextAgent.name,
      stage: args.stage || nextAgent.stage || '',
      status: nextAgent.status,
      workspacePath: nextAgent.workspacePath,
      currentTask: nextAgent.currentTask,
      completed: Array.isArray(args.completed) ? args.completed : [],
      changedFiles: Array.isArray(args.changedFiles) ? args.changedFiles : [],
      pitfalls: Array.isArray(args.pitfalls) ? args.pitfalls : [],
      verified: Array.isArray(args.verified) ? args.verified : [],
      nextSteps: Array.isArray(args.nextSteps) ? args.nextSteps : [],
    }
    p.handoffs = [...(Array.isArray(p.handoffs) ? p.handoffs : []), handoffEntry].slice(-30)
    writeWorkspace(db, state)
    return {
      content: [{ type: 'text', text: `已保存 ${nextAgent.name} 在「${p.name}」的接力停点与变更记录（状态：${statusLabel(nextAgent.status)}，累计 ${p.handoffs.length} 棒）。` }],
    }
  }

  if (name === 'threadmind_propose_memory') {
    const title = String(args.title || '').trim()
    const summary = String(args.summary || '').trim()
    if (!title || !summary) return { isError: true, content: [{ type: 'text', text: 'title 和 summary 不能为空' }] }
    p.cards = p.cards || {}
    const conflictLocked = Object.values(p.cards).find((c) => c.locked && c.title.trim() === title)
    if (conflictLocked) {
      return {
        isError: true,
        content: [{ type: 'text', text: `拒绝覆盖：卡片「${title}」已被用户锁定，请人工在思绪桌面端解锁后再修改。` }],
      }
    }

    const topics = p.topics || ['未分类']
    let c = args.topic ? topics.findIndex((t) => t.toLowerCase() === String(args.topic).trim().toLowerCase()) : 0
    if (c < 0) c = 0

    const newSources = []
    const refs = []
    if (args.quote) {
      const sourceId = crypto.randomUUID()
      const chatIdx = (p.chats || []).length
      p.chats = [...(p.chats || []), sourceId]
      newSources.push([sourceId, [`${args.agent} 提议 · ${title}`, String(args.quote)]])
      refs.push([chatIdx, 0])
    }

    const cardId = 'mcp_' + crypto.randomUUID().slice(0, 8)
    p.cards[cardId] = {
      c,
      type: args.type || '想法',
      title,
      summary,
      refs,
      origin: String(args.agent || 'mcp'),
      state: '待核对',
      locked: false,
    }
    writeWorkspace(db, state, newSources)
    return {
      content: [{ type: 'text', text: `已将候选记忆「${title}」写入「${p.name}」（状态：待核对，卡片 ID：${cardId}）。` }],
    }
  }

  return { isError: true, content: [{ type: 'text', text: `未知工具：${name}` }] }
}

export function handleRpc(db, msg) {
  if (!msg || typeof msg !== 'object') return null
  const { id, method, params } = msg
  if (method === 'notifications/initialized') return null
  if (method === 'ping') return { jsonrpc: '2.0', id, result: {} }
  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'threadmind-mcp', version: '0.4.0' },
      },
    }
  }
  if (method === 'tools/list') {
    return { jsonrpc: '2.0', id, result: { tools: TOOLS } }
  }
  if (method === 'tools/call') {
    const result = callTool(db, params?.name, params?.arguments || {})
    return { jsonrpc: '2.0', id, result }
  }
  if (id !== undefined) {
    return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } }
  }
  return null
}

function startStdio() {
  const db = openWarehouse()
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity })
  rl.on('line', (line) => {
    if (!line.trim()) return
    try {
      const msg = JSON.parse(line)
      const resp = handleRpc(db, msg)
      if (resp) process.stdout.write(JSON.stringify(resp) + '\n')
    } catch (err) {
      process.stderr.write(`threadmind-mcp error: ${err.message}\n`)
    }
  })
  rl.on('close', () => db.close())
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  startStdio()
}
