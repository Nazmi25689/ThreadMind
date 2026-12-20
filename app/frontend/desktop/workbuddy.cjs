const path = require('node:path')
const fs = require('node:fs')

const uuidRe = /[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/i

function normalizeCwd(cwd) {
  if (typeof cwd !== 'string' || !cwd.trim()) return ''
  return cwd.replace(/\\/g, '/').replace(/\/+$/, '').replace(/^([a-z]):/i, (_, d) => d.toUpperCase() + ':')
}

function isInjectedMessage(content) {
  const s = String(content || '').trim()
  if (!s) return true
  if (/^#\s*AGENTS\.md instructions\b/i.test(s)) return true
  if (/<INSTRUCTIONS>[\s\S]*<\/INSTRUCTIONS>/i.test(s)) return true
  if (/^<(?:system-reminder|environment_context|permissions instructions|collaboration_mode|skills_instructions|turn_aborted|app-context|user_instructions)[\s>]/i.test(s)) return true
  return false
}

function cleanUserText(raw) {
  let s = String(raw || '')
  if (!s.trim()) return ''
  s = s.replace(/<system-reminder\b[^>]*>[\s\S]*?<\/system-reminder>/gi, '').trim()
  if (!s) return ''
  const queries = [...s.matchAll(/<user_query>([\s\S]*?)<\/user_query>/gi)]
  if (queries.length) {
    return queries.map((m) => m[1].trim()).filter(Boolean).join('\n\n').trim()
  }
  return s.trim()
}

function extractParts(content, role = 'assistant') {
  if (typeof content === 'string') {
    const t = role === 'user' ? cleanUserText(content) : content.trim()
    return role === 'user' && isInjectedMessage(t) ? '' : t
  }
  if (!Array.isArray(content)) return ''
  const parts = []
  let hasImage = false
  for (const part of content) {
    if (!part || typeof part !== 'object') continue
    if ((part.type === 'input_text' || part.type === 'output_text' || part.type === 'text') && typeof part.text === 'string') {
      const cleaned = role === 'user' ? cleanUserText(part.text) : part.text.trim()
      if (!cleaned) continue
      if (role === 'user' && isInjectedMessage(cleaned)) continue
      parts.push(cleaned)
    } else if (part.type === 'input_image' || part.type === 'image') {
      hasImage = true
    }
  }
  const text = parts.join('\n').trim()
  if (text) return text
  return hasImage ? '[仅附件，未导入图片]' : ''
}

function walkJsonl(dir, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walkJsonl(full, out)
    else if (entry.isFile() && entry.name.endsWith('.jsonl')) out.push(full)
  }
  return out
}

function readHeadText(filePath, maxBytes = 1024 * 1024) {
  const fd = fs.openSync(filePath, 'r')
  try {
    const stepSize = 65536
    const chunks = []
    let total = 0
    while (total < maxBytes) {
      const buf = Buffer.alloc(Math.min(stepSize, maxBytes - total))
      const bytes = fs.readSync(fd, buf, 0, buf.length, total)
      if (bytes <= 0) break
      chunks.push(buf.subarray(0, bytes))
      total += bytes
      if (bytes < buf.length) break
    }
    return Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, '')
  } finally {
    fs.closeSync(fd)
  }
}

function readMeta(filePath) {
  let id = ''
  let cwd = ''
  let title = ''
  let timestamp = ''
  try {
    const head = readHeadText(filePath)
    const lines = head.split(/\r?\n/)
    let scanned = 0
    for (const raw of lines) {
      if (!raw.trim()) continue
      scanned++
      if (scanned > 60 && id && cwd && title) break
      try {
        const row = JSON.parse(raw)
        if (!id && typeof row.sessionId === 'string' && row.sessionId.trim()) id = row.sessionId.trim()
        if (!cwd && typeof row.cwd === 'string' && row.cwd.trim()) cwd = normalizeCwd(row.cwd)
        if (!title && row.type === 'ai-title' && typeof row.aiTitle === 'string' && row.aiTitle.trim()) {
          title = row.aiTitle.trim()
        }
        if (typeof row.timestamp === 'string' && row.timestamp.trim()) {
          timestamp = row.timestamp.trim()
        } else if (typeof row.timestamp === 'number' && Number.isFinite(row.timestamp)) {
          timestamp = new Date(row.timestamp).toISOString()
        }
        if (scanned >= 80 && id && cwd) break
      } catch {
        // Ignore truncated trailing line within head buffer
      }
    }
    if (!timestamp) {
      try { timestamp = fs.statSync(filePath).mtime.toISOString() } catch {}
    }
    if (!id) id = uuidRe.exec(path.basename(filePath))?.[0] || ''
    return { id, cwd, title, timestamp }
  } catch {
    return null
  }
}

function catalog(root) {
  const projectsDir = path.join(root, 'projects')
  if (!fs.existsSync(projectsDir)) {
    throw Error('未找到当前 Windows 用户的 WorkBuddy 会话目录。请先在本机打开一次 WorkBuddy，再刷新。')
  }
  const files = walkJsonl(projectsDir)
  const projects = new Map()

  for (const file of files) {
    const meta = readMeta(file)
    const id = meta?.id || (uuidRe.exec(path.basename(file))?.[0] ?? '')
    if (!id) continue
    const location = meta?.cwd || '未关联目录'
    const key = location.toLowerCase()
    if (!projects.has(key)) {
      projects.set(key, {
        label: location === '未关联目录' ? location : location.split('/').at(-1) || location,
        location,
        sessions: [],
      })
    }
    projects.get(key).sessions.push({
      id,
      title: meta?.title || path.basename(file, '.jsonl').slice(0, 32),
      modified: meta?.timestamp || '',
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

function parseRollout(text) {
  const messages = []
  let count = 0
  let step = 0
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (!raw.trim()) continue
    const row = JSON.parse(raw)
    count++
    if (row.type !== 'message') continue
    const role = row.role
    if (role !== 'user' && role !== 'assistant') continue
    const content = extractParts(row.content, role)
    if (!content) continue
    const at = typeof row.timestamp === 'string'
      ? row.timestamp
      : typeof row.timestamp === 'number' && Number.isFinite(row.timestamp)
        ? new Date(row.timestamp).toISOString()
        : ''
    step++
    messages.push({
      role: role === 'user' ? '用户' : 'AI',
      step,
      at,
      content,
    })
  }
  if (!messages.length) throw Error('没有可读取的对话文字')
  return { messages, count }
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
    if (e.code === 'ENOENT') return { ...session, error: '未找到 WorkBuddy 会话文件' }
    return { ...session, error: e.message || '记录正在写入、格式不完整或不可读，请稍后刷新' }
  }
}

async function readSelected(root, location, ids) {
  const group = catalog(root).find((p) => p.location === location)
  if (!group || !Array.isArray(ids) || !ids.length) throw Error('请重新选择项目与会话')
  const sessions = []
  for (const id of new Set(ids)) {
    const item = group.sessions.find((s) => s.id === id)
    if (!item) throw Error('会话列表有变化，请刷新')
    sessions.push(await readOne(root, item))
  }
  return sessions
}

async function readBound(root, { workspacePaths = [], sessionIds = [], limit = 20 } = {}) {
  let groups
  try {
    groups = catalog(root)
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

module.exports = { catalog, parseRollout, readSelected, readBound, isInjectedMessage, normalizeCwd, cleanUserText, extractParts }
