const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { spawn } = require('node:child_process')
const readline = require('node:readline')

const TOML_START = '# >>> ThreadMind MCP Start >>>'
const TOML_END = '# <<< ThreadMind MCP End <<<'

function normPath(p) {
  return String(p || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
}

function resolveNodePath() {
  const names = process.platform === 'win32' ? ['node.exe', 'node.cmd'] : ['node']
  const pathDirs = String(process.env.PATH || '').split(path.delimiter).filter(Boolean)
  for (const dir of pathDirs) {
    for (const name of names) {
      const full = path.join(dir, name)
      try {
        if (fs.existsSync(full) && fs.statSync(full).isFile()) return full
      } catch {}
    }
  }
  return 'node'
}

function tomlStr(value) {
  const s = String(value ?? '')
  if (!s.includes("'") && !s.includes('\n') && !s.includes('\r')) return `'${s}'`
  return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r/g, '\\r').replace(/\n/g, '\\n')}"`
}

function parseTomlString(raw) {
  const s = String(raw || '').trim()
  if (s.startsWith("'") && s.endsWith("'") && s.length >= 2) return s.slice(1, -1)
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
    try { return JSON.parse(s) } catch { return s.slice(1, -1).replace(/\\\\/g, '\\').replace(/\\"/g, '"') }
  }
  return s
}

function resolveCodexHome(homeDir, explicitCodexHome) {
  if (explicitCodexHome && String(explicitCodexHome).trim()) return String(explicitCodexHome).trim()
  const useDefaultHome = !homeDir || normPath(homeDir) === normPath(os.homedir())
  if (useDefaultHome && process.env.CODEX_HOME && process.env.CODEX_HOME.trim()) {
    return process.env.CODEX_HOME.trim()
  }
  return path.join(homeDir || os.homedir(), '.codex')
}

function getTargets(homeDir = os.homedir(), codexHome) {
  return {
    antigravity: {
      id: 'antigravity',
      name: 'Antigravity',
      configPath: path.join(homeDir, '.gemini', 'config', 'mcp_config.json'),
      format: 'json',
    },
    codex: {
      id: 'codex',
      name: 'Codex',
      configPath: path.join(resolveCodexHome(homeDir, codexHome), 'config.toml'),
      format: 'toml',
    },
  }
}

function ensureBackup(configPath) {
  const bak = configPath + '.threadmind.bak'
  if (fs.existsSync(configPath) && !fs.existsSync(bak)) {
    fs.copyFileSync(configPath, bak)
  }
  return fs.existsSync(bak) ? bak : ''
}

function stripCodexThreadMind(content) {
  const lines = String(content || '').replace(/\r\n/g, '\n').split('\n')
  const out = []
  let inMarkerBlock = false
  let inTmSection = false
  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed === TOML_START) {
      inMarkerBlock = true
      inTmSection = false
      continue
    }
    if (trimmed === TOML_END) {
      inMarkerBlock = false
      inTmSection = false
      continue
    }
    if (inMarkerBlock) continue
    if (/^\[/.test(trimmed)) {
      if (trimmed === '[mcp_servers.threadmind]' || trimmed === '[mcp_servers.threadmind.env]') {
        inTmSection = true
        continue
      }
      inTmSection = false
    }
    if (inTmSection) continue
    out.push(line)
  }
  while (out.length && out[out.length - 1].trim() === '') out.pop()
  return out.join('\n')
}

function buildCodexBlock({ nodePath, mcpScript, dbPath }) {
  return [
    TOML_START,
    '[mcp_servers.threadmind]',
    `command = ${tomlStr(nodePath || 'node')}`,
    `args = [${tomlStr(mcpScript)}]`,
    '',
    '[mcp_servers.threadmind.env]',
    `THREADMIND_DB = ${tomlStr(dbPath)}`,
    TOML_END,
  ].join('\n')
}

function inspectCodexToml(content) {
  const lines = String(content || '').replace(/\r\n/g, '\n').split('\n')
  let section = ''
  let found = false
  let argsRaw = ''
  let dbRaw = ''
  for (const line of lines) {
    const trimmed = line.trim()
    if (/^\[/.test(trimmed)) {
      section = trimmed
      if (section === '[mcp_servers.threadmind]') found = true
      continue
    }
    if (!trimmed || trimmed.startsWith('#')) continue
    if (section === '[mcp_servers.threadmind]') {
      const m = trimmed.match(/^args\s*=\s*\[(.*)\]\s*$/)
      if (m) argsRaw = m[1].split(',')[0] || ''
    } else if (section === '[mcp_servers.threadmind.env]') {
      const m = trimmed.match(/^THREADMIND_DB\s*=\s*(.+)$/)
      if (m) dbRaw = m[1]
    }
  }
  return {
    installed: found,
    script: parseTomlString(argsRaw),
    dbPath: parseTomlString(dbRaw),
  }
}

function inspectTarget(target, { dbPath, mcpScript }) {
  const dirExists = fs.existsSync(path.dirname(target.configPath))
  const fileExists = fs.existsSync(target.configPath)
  const backupPath = fs.existsSync(target.configPath + '.threadmind.bak')
    ? target.configPath + '.threadmind.bak'
    : ''
  const base = {
    id: target.id,
    name: target.name,
    configPath: target.configPath,
    dirExists,
    fileExists,
    installed: false,
    upToDate: false,
    backupPath,
    error: '',
  }
  if (!fileExists) return base
  try {
    const raw = fs.readFileSync(target.configPath, 'utf8')
    if (!raw.trim()) return base
    if (target.format === 'json') {
      const parsed = JSON.parse(raw)
      const entry = parsed?.mcpServers?.threadmind
      if (!entry) return base
      const currentScript = Array.isArray(entry.args) ? entry.args[0] : ''
      const currentDb = entry.env?.THREADMIND_DB || ''
      base.installed = true
      base.upToDate =
        normPath(currentScript) === normPath(mcpScript) &&
        normPath(currentDb) === normPath(dbPath)
      return base
    }
    const info = inspectCodexToml(raw)
    if (!info.installed) return base
    base.installed = true
    base.upToDate =
      normPath(info.script) === normPath(mcpScript) &&
      normPath(info.dbPath) === normPath(dbPath)
    return base
  } catch (err) {
    base.error = `配置文件解析失败：${err.message}`
    return base
  }
}

function getStatus(opts = {}) {
  const targets = getTargets(opts.homeDir, opts.codexHome)
  return Object.values(targets).map((t) => inspectTarget(t, opts))
}

function resolveTargetIds(targetId) {
  if (targetId === 'all') return ['antigravity', 'codex']
  if (targetId === 'antigravity' || targetId === 'codex') return [targetId]
  throw Error(`不支持的目标：${targetId}`)
}

function installTarget(targetId, opts = {}) {
  try {
    const ids = resolveTargetIds(targetId)
    const targets = getTargets(opts.homeDir, opts.codexHome)
    const nodePath = opts.nodePath || resolveNodePath()
    const mcpScript = opts.mcpScript
    const dbPath = opts.dbPath
    if (!mcpScript || !dbPath) throw Error('缺少 MCP 脚本或数据库路径')

    const touched = []
    for (const id of ids) {
      const target = targets[id]
      const dir = path.dirname(target.configPath)
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
      const hadFile = fs.existsSync(target.configPath)
      const existing = hadFile ? fs.readFileSync(target.configPath, 'utf8') : ''

      if (target.format === 'json') {
        let obj = { mcpServers: {} }
        if (existing.trim()) {
          try {
            obj = JSON.parse(existing)
          } catch (err) {
            throw Error(`${target.name} 配置文件 JSON 格式损坏，已中止写入以保护原文件（${err.message}）`)
          }
          if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
            throw Error(`${target.name} 配置文件顶层不是对象，已中止写入`)
          }
        }
        if (hadFile) ensureBackup(target.configPath)
        obj.mcpServers = obj.mcpServers && typeof obj.mcpServers === 'object' ? obj.mcpServers : {}
        obj.mcpServers.threadmind = {
          command: nodePath,
          args: [mcpScript],
          env: { THREADMIND_DB: dbPath },
        }
        fs.writeFileSync(target.configPath, JSON.stringify(obj, null, 2) + '\n', 'utf8')
      } else {
        if (hadFile) ensureBackup(target.configPath)
        const cleaned = stripCodexThreadMind(existing)
        const block = buildCodexBlock({ nodePath, mcpScript, dbPath })
        const next = cleaned ? `${cleaned}\n\n${block}\n` : `${block}\n`
        fs.writeFileSync(target.configPath, next, 'utf8')
      }
      touched.push(target.name)
    }
    return {
      ok: true,
      message: `已自动接入 ${touched.join(' 和 ')}（已自动备份原配置，重启对应 Agent 后永久生效）`,
      status: getStatus(opts),
    }
  } catch (err) {
    return {
      ok: false,
      error: err.message,
      status: getStatus(opts),
    }
  }
}

function uninstallTarget(targetId, opts = {}) {
  try {
    const ids = resolveTargetIds(targetId)
    const targets = getTargets(opts.homeDir, opts.codexHome)
    const removed = []
    for (const id of ids) {
      const target = targets[id]
      if (!fs.existsSync(target.configPath)) continue
      const existing = fs.readFileSync(target.configPath, 'utf8')
      if (!existing.trim()) continue
      if (target.format === 'json') {
        const obj = JSON.parse(existing)
        if (obj?.mcpServers && Object.prototype.hasOwnProperty.call(obj.mcpServers, 'threadmind')) {
          ensureBackup(target.configPath)
          delete obj.mcpServers.threadmind
          fs.writeFileSync(target.configPath, JSON.stringify(obj, null, 2) + '\n', 'utf8')
          removed.push(target.name)
        }
      } else {
        const cleaned = stripCodexThreadMind(existing)
        if (cleaned !== existing.replace(/\r\n/g, '\n').trimEnd()) {
          ensureBackup(target.configPath)
          fs.writeFileSync(target.configPath, cleaned ? `${cleaned}\n` : '', 'utf8')
          removed.push(target.name)
        }
      }
    }
    return {
      ok: true,
      message: removed.length ? `已从 ${removed.join(' 和 ')} 移除 ThreadMind MCP` : '未发现可移除的配置',
      status: getStatus(opts),
    }
  } catch (err) {
    return {
      ok: false,
      error: err.message,
      status: getStatus(opts),
    }
  }
}

function testMcpServer({ dbPath, mcpScript, nodePath } = {}) {
  const started = Date.now()
  return new Promise((resolve) => {
    let settled = false
    let stderr = ''
    let child
    const finish = (res) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try { child?.kill() } catch {}
      resolve(res)
    }
    const timer = setTimeout(() => {
      finish({ ok: false, error: `MCP 进程响应超时（6 秒）${stderr ? '：' + stderr.trim().slice(0, 160) : ''}` })
    }, 6000)

    try {
      child = spawn(nodePath || resolveNodePath(), [mcpScript], {
        env: { ...process.env, THREADMIND_DB: dbPath },
        stdio: ['pipe', 'pipe', 'pipe'],
      })
    } catch (err) {
      return finish({ ok: false, error: `无法启动 Node 进程：${err.message}` })
    }

    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8') })
    child.on('error', (err) => finish({ ok: false, error: `MCP 启动失败：${err.message}` }))
    child.on('exit', (code) => {
      if (!settled) {
        finish({ ok: false, error: `MCP 进程提前退出（code ${code}）${stderr ? '：' + stderr.trim().slice(0, 160) : ''}` })
      }
    })

    const rl = readline.createInterface({ input: child.stdout })
    const send = (payload) => child.stdin.write(JSON.stringify(payload) + '\n')
    let tools = []

    rl.on('line', (line) => {
      const text = line.trim()
      if (!text) return
      let msg
      try { msg = JSON.parse(text) } catch { return }
      if (msg.id === 1) {
        if (msg.error) return finish({ ok: false, error: msg.error.message || '初始化失败' })
        send({ jsonrpc: '2.0', method: 'notifications/initialized' })
        send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })
      } else if (msg.id === 2) {
        if (msg.error) return finish({ ok: false, error: msg.error.message || '获取工具列表失败' })
        tools = (msg.result?.tools || []).map((t) => t.name)
        send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'threadmind_list_projects', arguments: {} } })
      } else if (msg.id === 3) {
        if (msg.error) return finish({ ok: false, error: msg.error.message || '调用工具失败' })
        const summary = msg.result?.content?.[0]?.text || '连接正常'
        finish({
          ok: true,
          latencyMs: Date.now() - started,
          toolCount: tools.length,
          tools,
          projectSummary: summary.slice(0, 260),
        })
      }
    })

    send({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'threadmind-self-check', version: '0.4.3' },
      },
    })
  })
}

function syncStableMcpScript(sourceScript, targetDir) {
  if (!sourceScript || !targetDir) return sourceScript
  try {
    if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true })
    const dest = path.join(targetDir, 'mcp-server.mjs')
    const srcBuf = fs.readFileSync(sourceScript)
    if (fs.existsSync(dest)) {
      const dstBuf = fs.readFileSync(dest)
      if (srcBuf.equals(dstBuf)) return dest
    }
    fs.writeFileSync(dest, srcBuf)
    return dest
  } catch {
    return sourceScript
  }
}

module.exports = {
  resolveNodePath,
  resolveCodexHome,
  syncStableMcpScript,
  getStatus,
  installTarget,
  uninstallTarget,
  testMcpServer,
  TOML_START,
  TOML_END,
}
