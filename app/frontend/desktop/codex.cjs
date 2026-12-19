const path = require('node:path')
const fs = require('node:fs')

const uuidRe = /[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/i

function normalizeCwd(cwd) {
  if (typeof cwd !== 'string' || !cwd.trim()) return ''
  return cwd.replace(/\\/g, '/').replace(/\/+$/, '').replace(/^([a-z]):/i, (_, d) => d.toUpperCase() + ':')
}

function readIndex(root) {
  const map = new Map()
  const idxFile = path.join(root, 'session_index.jsonl')
  if (!fs.existsSync(idxFile)) return map
  const lines = fs.readFileSync(idxFile, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)
  for (const raw of lines) {
    if (!raw.trim()) continue
    try {
      const row = JSON.parse(raw)
      if (row && typeof row.id === 'string') {
        map.set(row.id, {
          title: typeof row.thread_name === 'string' && row.thread_name.trim() ? row.thread_name.trim() : '',
          updatedAt: typeof row.updated_at === 'string' ? row.updated_at : '',
        })
      }
    } catch {}
  }
  return map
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

function readMeta(filePath) {
  const fd = fs.openSync(filePath, 'r')
  try {
    const buf = Buffer.alloc(16384)
    const bytes = fs.readSync(fd, buf, 0, buf.length, 0)
    const chunk = buf.toString('utf8', 0, bytes).replace(/^\uFEFF/, '')
    for (const raw of chunk.split(/\r?\n/)) {
      if (!raw.trim()) continue
      try {
        const row = JSON.parse(raw)
        if (row.type === 'session_meta' && row.payload) {
          return {
            id: row.payload.id || row.payload.session_id || '',
            cwd: normalizeCwd(row.payload.cwd),
            timestamp: row.payload.timestamp || '',
          }
        }
      } catch {}
    }
  } finally {
    fs.closeSync(fd)
  }
  return null
}

function catalog(root) {
  const sessionsDir = path.join(root, 'sessions')
  if (!fs.existsSync(sessionsDir)) {
    throw Error('未找到当前 Windows 用户的 Codex 会话目录。请先在本机打开一次 Codex，再刷新。')
  }
  const indexMap = readIndex(root)
  const files = walkJsonl(sessionsDir)
  const projects = new Map()

  for (const file of files) {
    const meta = readMeta(file)
    const id = meta?.id || (uuidRe.exec(path.basename(file))?.[0] ?? '')
    if (!id) continue
    const idx = indexMap.get(id)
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
      title: idx?.title || path.basename(file, '.jsonl').slice(0, 32),
      modified: idx?.updatedAt || meta?.timestamp || '',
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

function extractParts(content) {
  if (typeof content === 'string') return content.trim()
  if (!Array.isArray(content)) return ''
  const parts = []
  let hasImage = false
  for (const part of content) {
    if (!part || typeof part !== 'object') continue
    if ((part.type === 'input_text' || part.type === 'output_text' || part.type === 'text') && typeof part.text === 'string') {
      const t = part.text.trim()
      if (t) parts.push(t)
    } else if (part.type === 'input_image') {
      hasImage = true
    }
  }
  const text = parts.join('\n').trim()
  if (text) return text
  return hasImage ? '[仅附件，未导入图片]' : ''
}

function parseRollout(text) {
  const messages = []
  let count = 0
  let step = 0
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (!raw.trim()) continue
    const row = JSON.parse(raw)
    count++
    if (row.type !== 'response_item' || row.payload?.type !== 'message') continue
    const role = row.payload.role
    if (role !== 'user' && role !== 'assistant') continue
    const content = extractParts(row.payload.content)
    if (!content) continue
    step++
    messages.push({
      role: role === 'user' ? '用户' : 'AI',
      step,
      at: typeof row.timestamp === 'string' ? row.timestamp : '',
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
    if (e.code === 'ENOENT') return { ...session, error: '未找到 Codex 会话文件' }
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

module.exports = { catalog, parseRollout, readSelected }
