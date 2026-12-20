const path = require('node:path')
const fs = require('node:fs')
const codexAdapter = require('./codex.cjs')
const wbAdapter = require('./workbuddy.cjs')

const uuidRe = /[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/i
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build'])
const MAX_FILES = 500

const normalizeCwd = codexAdapter.normalizeCwd
const isInjectedMessage = wbAdapter.isInjectedMessage
const cleanUserText = wbAdapter.cleanUserText

function extractText(content, role = 'assistant') {
  if (typeof content === 'string') {
    const cleaned = role === 'user' ? cleanUserText(content) : content.trim()
    return role === 'user' && isInjectedMessage(cleaned) ? '' : cleaned
  }
  if (!Array.isArray(content)) return ''
  const parts = []
  let hasImage = false
  for (const part of content) {
    if (typeof part === 'string') {
      const cleaned = role === 'user' ? cleanUserText(part) : part.trim()
      if (cleaned && !(role === 'user' && isInjectedMessage(cleaned))) parts.push(cleaned)
      continue
    }
    if (!part || typeof part !== 'object') continue
    if ((part.type === 'text' || part.type === 'input_text' || part.type === 'output_text') && typeof part.text === 'string') {
      const cleaned = role === 'user' ? cleanUserText(part.text) : part.text.trim()
      if (cleaned && !(role === 'user' && isInjectedMessage(cleaned))) parts.push(cleaned)
    } else if (part.type === 'image' || part.type === 'input_image') {
      hasImage = true
    }
  }
  const text = parts.join('\n').trim()
  if (text) return text
  return hasImage ? '[仅附件，未导入图片]' : ''
}

function rowToMessage(row) {
  if (!row || typeof row !== 'object') return null
  // 1. Codex response_item
  if (row.type === 'response_item' && row.payload?.type === 'message') {
    const role = row.payload.role
    if (role !== 'user' && role !== 'assistant') return null
    const content = extractText(row.payload.content, role)
    return content ? { role, content, timestamp: row.timestamp } : null
  }
  // 2. WorkBuddy / CodeBuddy message
  if (row.type === 'message' && (row.role === 'user' || row.role === 'assistant')) {
    const content = extractText(row.content, row.role)
    return content ? { role: row.role, content, timestamp: row.timestamp } : null
  }
  // 3. Claude Code user/assistant rows
  if ((row.type === 'user' || row.type === 'assistant') && !row.isMeta) {
    const rawContent = row.message?.content ?? row.content
    const content = extractText(rawContent, row.type)
    return content ? { role: row.type, content, timestamp: row.timestamp } : null
  }
  // 4. Generic flat JSONL ({ role: 'user'|'assistant', content: '...' })
  if ((row.role === 'user' || row.role === 'assistant') && row.content !== undefined) {
    const content = extractText(row.content, row.role)
    return content ? { role: row.role, content, timestamp: row.timestamp } : null
  }
  return null
}

function toIso(ts) {
  if (typeof ts === 'string' && ts.trim()) return ts.trim()
  if (typeof ts === 'number' && Number.isFinite(ts)) return new Date(ts).toISOString()
  return ''
}

function walkJsonl(dir, out = []) {
  if (!fs.existsSync(dir) || out.length >= MAX_FILES) return out
  let entries
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const entry of entries) {
    if (out.length >= MAX_FILES) break
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue
      walkJsonl(full, out)
    } else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
      out.push(full)
    }
  }
  return out
}

function readHeadText(filePath, maxBytes = 1024 * 1024) {
  const fd = fs.openSync(filePath, 'r')
  try {
    const buf = Buffer.alloc(Math.min(maxBytes, Math.max(1, fs.statSync(filePath).size)))
    const bytes = fs.readSync(fd, buf, 0, buf.length, 0)
    return buf.subarray(0, bytes).toString('utf8').replace(/^\uFEFF/, '')
  } finally {
    fs.closeSync(fd)
  }
}

function readMeta(filePath) {
  let id = ''
  let cwd = ''
  let title = ''
  let firstUserSnippet = ''
  let timestamp = ''
  try {
    const head = readHeadText(filePath)
    let scanned = 0
    for (const raw of head.split(/\r?\n/)) {
      if (!raw.trim()) continue
      scanned++
      if (scanned > 80 && id && cwd && (title || firstUserSnippet)) break
      try {
        const row = JSON.parse(raw)
        if (!id) {
          if (typeof row.sessionId === 'string' && row.sessionId.trim()) id = row.sessionId.trim()
          else if (typeof row.payload?.id === 'string' && row.payload.id.trim()) id = row.payload.id.trim()
        }
        if (!cwd) {
          const rawCwd = row.cwd || row.payload?.cwd
          if (typeof rawCwd === 'string' && rawCwd.trim()) cwd = normalizeCwd(rawCwd)
        }
        if (!title) {
          if (row.type === 'ai-title' && typeof row.aiTitle === 'string' && row.aiTitle.trim()) title = row.aiTitle.trim()
          else if (typeof row.title === 'string' && row.title.trim()) title = row.title.trim()
        }
        if (!firstUserSnippet) {
          const msg = rowToMessage(row)
          if (msg && msg.role === 'user') firstUserSnippet = msg.content.replace(/\s+/g, ' ').slice(0, 36)
        }
        const iso = toIso(row.timestamp || row.payload?.timestamp)
        if (iso) timestamp = iso
      } catch {}
    }
    if (!timestamp) {
      try { timestamp = fs.statSync(filePath).mtime.toISOString() } catch {}
    }
    if (!id) id = uuidRe.exec(path.basename(filePath))?.[0] || path.basename(filePath, '.jsonl')
    return {
      id,
      cwd,
      title: title || firstUserSnippet || path.basename(filePath, '.jsonl').slice(0, 32),
      timestamp,
    }
  } catch {
    return null
  }
}

function parseRollout(text) {
  const messages = []
  let count = 0
  let step = 0
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (!raw.trim()) continue
    let row
    try {
      row = JSON.parse(raw)
    } catch {
      continue
    }
    count++
    const msg = rowToMessage(row)
    if (!msg) continue
    step++
    messages.push({
      role: msg.role === 'user' ? '用户' : 'AI',
      step,
      at: toIso(msg.timestamp),
      content: msg.content,
    })
  }
  if (!messages.length) throw Error('没有可读取的对话文字')
  return { messages, count }
}

function catalogGeneric(root) {
  if (!fs.existsSync(root)) {
    throw Error('未找到填写的聊天记录文件夹，请检查路径是否正确。')
  }
  const files = walkJsonl(root)
  const projects = new Map()
  for (const file of files) {
    const meta = readMeta(file)
    if (!meta?.id) continue
    const location = meta.cwd || '未关联目录'
    const key = location.toLowerCase()
    if (!projects.has(key)) {
      projects.set(key, {
        label: location === '未关联目录' ? location : location.split('/').at(-1) || location,
        location,
        sessions: [],
      })
    }
    projects.get(key).sessions.push({
      id: meta.id,
      title: meta.title,
      modified: meta.timestamp || '',
      file,
    })
  }
  for (const group of projects.values()) {
    group.sessions.sort((a, b) => String(b.modified).localeCompare(String(a.modified)))
  }
  return [...projects.values()].sort((a, b) => {
    const am = a.sessions[0]?.modified || ''
    const bm = b.sessions[0]?.modified || ''
    return String(bm).localeCompare(String(am))
  })
}

function catalog(root, format = 'auto') {
  if (format === 'codex' && fs.existsSync(path.join(root, 'sessions'))) {
    return codexAdapter.catalog(root)
  }
  if (format === 'workbuddy' && fs.existsSync(path.join(root, 'projects'))) {
    return wbAdapter.catalog(root)
  }
  return catalogGeneric(root)
}

async function readOne(root, session) {
  try {
    const realRoot = await fs.promises.realpath(root)
    const realFile = await fs.promises.realpath(session.file)
    const rel = path.relative(realRoot, realFile)
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw Error('路径越界')
    if ((await fs.promises.stat(realFile)).size > 64 * 1024 * 1024) {
      return { ...session, error: '日志超过 64 MiB，请分段处理' }
    }
    const result = parseRollout(await fs.promises.readFile(realFile, 'utf8'))
    return { ...session, ...result, reduced: false }
  } catch (e) {
    if (e.code === 'ENOENT') return { ...session, error: '未找到会话文件' }
    return { ...session, error: e.message || '记录正在写入、格式不完整或不可读，请稍后刷新' }
  }
}

async function readSelected(root, location, ids, format = 'auto') {
  if (format === 'codex' && fs.existsSync(path.join(root, 'sessions'))) {
    return codexAdapter.readSelected(root, location, ids)
  }
  if (format === 'workbuddy' && fs.existsSync(path.join(root, 'projects'))) {
    return wbAdapter.readSelected(root, location, ids)
  }
  const group = catalogGeneric(root).find((p) => p.location === location)
  if (!group || !Array.isArray(ids) || !ids.length) throw Error('请重新选择项目与会话')
  const sessions = []
  for (const id of new Set(ids)) {
    const item = group.sessions.find((s) => s.id === id)
    if (!item) throw Error('会话列表有变化，请刷新')
    sessions.push(await readOne(root, item))
  }
  return sessions
}

async function readBound(root, { workspacePaths = [], sessionIds = [], limit = 20, format = 'auto' } = {}) {
  if (format === 'codex' && fs.existsSync(path.join(root, 'sessions'))) {
    return codexAdapter.readBound(root, { workspacePaths, sessionIds, limit })
  }
  if (format === 'workbuddy' && fs.existsSync(path.join(root, 'projects'))) {
    return wbAdapter.readBound(root, { workspacePaths, sessionIds, limit })
  }
  let groups
  try {
    groups = catalogGeneric(root)
  } catch (err) {
    return { ok: true, items: [], matchedCount: 0, skipped: true, reason: err.message }
  }
  const normList = [...new Set((workspacePaths || []).map((p) => normalizeCwd(p).toLowerCase()).filter(Boolean))]
  const idSet = new Set((sessionIds || []).map((x) => String(x || '').trim()).filter(Boolean))
  if (!normList.length && !idSet.size) return { ok: true, items: [], matchedCount: 0, boundWorkspaces: normList, matchedSessions: [] }

  const picked = []
  const seen = new Set()
  for (const g of groups) {
    const locKey = normalizeCwd(g.location).toLowerCase()
    const matchDir = Boolean(locKey && locKey !== '未关联目录' && normList.some((ws) => locKey === ws || locKey.startsWith(ws + '/')))
    for (const s of g.sessions) {
      if (!matchDir && !idSet.has(s.id)) continue
      if (seen.has(s.id)) continue
      seen.add(s.id)
      picked.push(s)
    }
  }
  picked.sort((a, b) => String(b.modified).localeCompare(String(a.modified)))
  const slice = picked.slice(0, Math.max(1, Math.min(50, Number(limit) || 20)))
  const items = []
  for (const s of slice) {
    items.push(await readOne(root, s))
  }
  return {
    ok: true,
    items,
    matchedCount: picked.length,
    boundWorkspaces: normList,
    matchedSessions: slice.map((s) => ({ id: s.id, title: s.title })),
  }
}

module.exports = { catalog, parseRollout, readSelected, readBound }
