const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const crypto = require('node:crypto')

const BUILTIN_IDS = new Set(['antigravity', 'codex', 'workbuddy', 'all'])

const AGENT_PRESETS = [
  {
    id: 'claude-code',
    name: 'Claude Code',
    configPath: '~/.claude.json',
    format: 'json',
    sessionsDir: '~/.claude/projects',
    sessionFormat: 'auto',
    hint: 'Anthropic 官方命令行助手',
  },
  {
    id: 'cursor',
    name: 'Cursor',
    configPath: '~/.cursor/mcp.json',
    format: 'json',
    sessionsDir: '',
    sessionFormat: 'auto',
    hint: '常见 AI 编程编辑器',
  },
  {
    id: 'windsurf',
    name: 'Windsurf',
    configPath: '~/.codeium/windsurf/mcp_config.json',
    format: 'json',
    sessionsDir: '',
    sessionFormat: 'auto',
    hint: 'Codeium AI 编程编辑器',
  },
  {
    id: 'trae',
    name: 'Trae',
    configPath: '~/.trae/mcp.json',
    format: 'json',
    sessionsDir: '',
    sessionFormat: 'auto',
    hint: '字节 AI 编程编辑器',
  },
  {
    id: 'codebuddy',
    name: 'CodeBuddy',
    configPath: '~/.codebuddy/mcp.json',
    format: 'json',
    sessionsDir: '~/.codebuddy/projects',
    sessionFormat: 'workbuddy',
    hint: '腾讯 AI 编程助手',
  },
]

function expandPath(rawPath, homeDir = os.homedir()) {
  let s = String(rawPath || '').trim()
  if (!s) return ''
  const home = homeDir || os.homedir()
  if (s === '~') {
    s = home
  } else if (s.startsWith('~/') || s.startsWith('~\\')) {
    s = path.join(home, s.slice(2))
  }
  s = s.replace(/%APPDATA%/gi, process.env.APPDATA || path.join(home, 'AppData', 'Roaming'))
  s = s.replace(/%LOCALAPPDATA%/gi, process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'))
  s = s.replace(/%USERPROFILE%/gi, home)
  return path.resolve(s)
}

function slugifyId(rawId, name) {
  const base = String(rawId || name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
  return base || 'custom-' + crypto.randomBytes(3).toString('hex')
}

function loadCustomAgents(filePath) {
  try {
    if (!filePath || !fs.existsSync(filePath)) return []
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'))
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((item) => item && typeof item === 'object' && item.id && item.name && item.configPath)
      .filter((item) => !BUILTIN_IDS.has(String(item.id).toLowerCase()))
      .map((item) => ({
        id: String(item.id),
        name: String(item.name).trim(),
        configPath: String(item.configPath).trim(),
        format: item.format === 'toml' ? 'toml' : 'json',
        sessionsDir: typeof item.sessionsDir === 'string' ? item.sessionsDir.trim() : '',
        sessionFormat: ['auto', 'codex', 'workbuddy'].includes(item.sessionFormat) ? item.sessionFormat : 'auto',
        updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : '',
      }))
  } catch {
    return []
  }
}

function writeList(filePath, list) {
  const dir = path.dirname(filePath)
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  const tmp = filePath + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2) + '\n', 'utf8')
  fs.renameSync(tmp, filePath)
}

function saveCustomAgent(filePath, input = {}, { homeDir = os.homedir() } = {}) {
  const name = String(input.name || '').trim()
  const configPath = String(input.configPath || '').trim()
  const format = input.format === 'toml' ? 'toml' : 'json'
  const sessionsDir = String(input.sessionsDir || '').trim()
  const sessionFormat = ['auto', 'codex', 'workbuddy'].includes(input.sessionFormat) ? input.sessionFormat : 'auto'

  if (!name) return { ok: false, error: '请填写工具名称' }
  if (name.length > 36) return { ok: false, error: '工具名称最多 36 个字' }
  if (!configPath) return { ok: false, error: '请填写配置文件位置' }

  const expandedCfg = expandPath(configPath, homeDir)
  if (!expandedCfg || path.parse(expandedCfg).root.toLowerCase() === expandedCfg.toLowerCase()) {
    return { ok: false, error: '配置文件位置无效，请指向具体的 .json 或 .toml 文件' }
  }

  const list = loadCustomAgents(filePath)
  const requestedEditId = String(input.editId || '').trim().toLowerCase()
  const existingIdx = requestedEditId ? list.findIndex((a) => a.id.toLowerCase() === requestedEditId) : -1

  let id
  if (existingIdx >= 0) {
    id = list[existingIdx].id
  } else {
    const rawCandidate = String(input.id || '').trim().toLowerCase()
    if (rawCandidate && BUILTIN_IDS.has(rawCandidate)) {
      return { ok: false, error: `「${rawCandidate}」已是内置 Agent，无需重复添加` }
    }
    const base = slugifyId(rawCandidate, name)
    if (BUILTIN_IDS.has(base)) {
      id = base + '-custom'
    } else {
      id = base
    }
    let suffix = 2
    while (BUILTIN_IDS.has(id) || list.some((a) => a.id.toLowerCase() === id.toLowerCase())) {
      id = `${base}-${suffix++}`
    }
  }

  const entry = {
    id,
    name,
    configPath,
    format,
    sessionsDir,
    sessionFormat,
    updatedAt: new Date().toISOString(),
  }

  if (existingIdx >= 0) list[existingIdx] = entry
  else list.push(entry)

  writeList(filePath, list)
  return { ok: true, agent: entry, agents: list }
}

function deleteCustomAgent(filePath, id) {
  const target = String(id || '').trim().toLowerCase()
  if (!target) return { ok: false, error: '缺少要删除的 Agent 标识' }
  const list = loadCustomAgents(filePath)
  const next = list.filter((a) => a.id.toLowerCase() !== target)
  const removed = next.length !== list.length
  if (removed) writeList(filePath, next)
  return { ok: true, removed, agents: next }
}

module.exports = {
  AGENT_PRESETS,
  BUILTIN_IDS,
  expandPath,
  loadCustomAgents,
  saveCustomAgent,
  deleteCustomAgent,
}
