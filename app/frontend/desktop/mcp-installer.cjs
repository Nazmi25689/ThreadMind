const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { spawn } = require('node:child_process')
const readline = require('node:readline')
const { expandPath, BUILTIN_IDS } = require('./custom-agents.cjs')

const TOML_START = '# >>> ThreadMind MCP Start >>>'
const TOML_END = '# <<< ThreadMind MCP End <<<'
const RULE_START = '<!-- >>> ThreadMind Project Rule Start >>> -->'
const RULE_END = '<!-- <<< ThreadMind Project Rule End <<< -->'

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

function getTargets(homeDir = os.homedir(), codexHome, customAgents = []) {
  const targets = {
    antigravity: {
      id: 'antigravity',
      name: 'Antigravity',
      configPath: path.join(homeDir, '.gemini', 'config', 'mcp_config.json'),
      format: 'json',
      custom: false,
    },
    codex: {
      id: 'codex',
      name: 'Codex',
      configPath: path.join(resolveCodexHome(homeDir, codexHome), 'config.toml'),
      format: 'toml',
      custom: false,
    },
    workbuddy: {
      id: 'workbuddy',
      name: 'WorkBuddy',
      configPath: path.join(homeDir, '.workbuddy', 'mcp.json'),
      format: 'json',
      custom: false,
    },
  }
  if (Array.isArray(customAgents)) {
    for (const a of customAgents) {
      if (!a || !a.id || !a.name || !a.configPath) continue
      const id = String(a.id).trim()
      if (!id || BUILTIN_IDS.has(id.toLowerCase()) || targets[id]) continue
      targets[id] = {
        id,
        name: String(a.name).trim(),
        configPath: expandPath(a.configPath, homeDir),
        rawConfigPath: String(a.configPath).trim(),
        format: a.format === 'toml' ? 'toml' : 'json',
        custom: true,
        sessionsDir: typeof a.sessionsDir === 'string' ? a.sessionsDir.trim() : '',
        sessionFormat: ['auto', 'codex', 'workbuddy'].includes(a.sessionFormat) ? a.sessionFormat : 'auto',
      }
    }
  }
  return targets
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
    rawConfigPath: target.rawConfigPath || target.configPath,
    format: target.format,
    custom: Boolean(target.custom),
    sessionsDir: target.sessionsDir || '',
    sessionFormat: target.sessionFormat || 'auto',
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
  const targets = getTargets(opts.homeDir, opts.codexHome, opts.customAgents)
  return Object.values(targets).map((t) => inspectTarget(t, opts))
}

function resolveTargetIds(targetId, targets) {
  if (targetId === 'all') return Object.keys(targets)
  if (Object.prototype.hasOwnProperty.call(targets, targetId)) return [targetId]
  throw Error(`不支持的目标：${targetId}`)
}

function installTarget(targetId, opts = {}) {
  try {
    const targets = getTargets(opts.homeDir, opts.codexHome, opts.customAgents)
    const ids = resolveTargetIds(targetId, targets)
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
    const targets = getTargets(opts.homeDir, opts.codexHome, opts.customAgents)
    const ids = resolveTargetIds(targetId, targets)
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

function isSafeProjectDir(dirPath, homeDir = os.homedir()) {
  const raw = String(dirPath || '').trim()
  if (!raw) return { ok: false, reason: '未填写项目目录' }
  const resolved = path.resolve(raw)
  let stat
  try {
    stat = fs.statSync(resolved)
  } catch {
    return { ok: false, reason: '目录不存在' }
  }
  if (!stat.isDirectory()) return { ok: false, reason: '路径不是文件夹' }
  const root = path.parse(resolved).root
  if (normPath(resolved) === normPath(root)) {
    return { ok: false, reason: '不允许在磁盘根目录写入规则' }
  }
  if (normPath(resolved) === normPath(path.resolve(homeDir || os.homedir()))) {
    return { ok: false, reason: '不允许在用户主目录写入项目级规则' }
  }
  return { ok: true, dir: resolved }
}

function buildProjectRuleBlock({ projectName, projectId } = {}) {
  const name = String(projectName || '').trim() || '当前项目'
  const ref = projectId ? `\`${name}\`（项目 ID：\`${projectId}\`）` : `\`${name}\``
  const targetArg = projectId ? `project: "${name}"（或 ID "${projectId}"）` : `project: "${name}"`
  return [
    RULE_START,
    `## ThreadMind（思绪）项目级跨对话记忆规则`,
    ``,
    `本项目已绑定到思绪共享仓库中的 ${ref}。以下规则**仅对当前项目目录及其子目录生效**，不会影响其他项目：`,
    ``,
    `- **新对话开始时**：先调用 \`threadmind_get_handoff\`（${targetArg}）读取最新进度、已确认共识、锁定红线与已否决方案，再开始动手。`,
    `- **收到具体任务时**：如有 \`threadmind_get_context\`，传入 ${targetArg} 和 task。优先遵守有效约束，历史与待核对项不能当作已确认决定。按需用 \`threadmind_get_related\` 查找出处。`,
    `- **核查历史原因或原话时**：按需调用 \`threadmind_search_evidence\` 检索原话依据，避免凭印象猜。`,
    `- **阶段完成或交接前**：调用 \`threadmind_save_checkpoint\` 记录停点、改动、验证与踩坑。同一 Agent 保持 agent 标识不变，用 taskName 指定任务路径，子任务用 / 分隔，省略时更新主任务。复用当前上下文提取最多 8 条新增决定、要求、经验或待办，通过 memories 数组一并提交，缺少证据时不编造原话。旧版不支持时再用 \`threadmind_propose_memory\` 提交待核对记忆（切勿覆盖已锁定条目）。`,
    RULE_END,
  ].join('\n')
}

function stripProjectRuleBlock(content) {
  const normalized = String(content || '').replace(/\r\n/g, '\n')
  const startIdx = normalized.indexOf(RULE_START)
  if (startIdx === -1) return normalized
  const endIdx = normalized.indexOf(RULE_END, startIdx)
  if (endIdx === -1) return normalized
  const before = normalized.slice(0, startIdx).replace(/[ \t]+$/g, '').replace(/\n+$/g, '')
  const after = normalized.slice(endIdx + RULE_END.length).replace(/^[ \t]*\n+/g, '')
  if (!before && !after) return ''
  if (!before) return after.replace(/\n+$/g, '')
  if (!after) return before
  return `${before}\n\n${after.replace(/\n+$/g, '')}`
}

function extractProjectRuleBlock(content) {
  const normalized = String(content || '').replace(/\r\n/g, '\n')
  const startIdx = normalized.indexOf(RULE_START)
  if (startIdx === -1) return ''
  const endIdx = normalized.indexOf(RULE_END, startIdx)
  if (endIdx === -1) return ''
  return normalized.slice(startIdx, endIdx + RULE_END.length)
}

function inspectProjectRule(workspacePath, { projectName, projectId, homeDir } = {}) {
  const check = isSafeProjectDir(workspacePath, homeDir)
  if (!check.ok) {
    return { ok: true, validDir: false, filePath: '', installed: false, upToDate: false, reason: check.reason }
  }
  const filePath = path.join(check.dir, 'AGENTS.md')
  if (!fs.existsSync(filePath)) {
    return { ok: true, validDir: true, filePath, installed: false, upToDate: false, reason: '' }
  }
  try {
    const raw = fs.readFileSync(filePath, 'utf8')
    const found = extractProjectRuleBlock(raw)
    if (!found) {
      return { ok: true, validDir: true, filePath, installed: false, upToDate: false, reason: '' }
    }
    const expected = buildProjectRuleBlock({ projectName, projectId })
    return {
      ok: true,
      validDir: true,
      filePath,
      installed: true,
      upToDate: found === expected,
      reason: '',
    }
  } catch (err) {
    return { ok: false, validDir: true, filePath, installed: false, upToDate: false, reason: `读取 AGENTS.md 失败：${err.message}` }
  }
}

function syncProjectRule(workspacePath, { projectName, projectId, homeDir } = {}) {
  const check = isSafeProjectDir(workspacePath, homeDir)
  if (!check.ok) {
    return { ok: false, error: check.reason, status: inspectProjectRule(workspacePath, { projectName, projectId, homeDir }) }
  }
  if (!String(projectName || '').trim()) {
    return { ok: false, error: '缺少项目名称', status: inspectProjectRule(workspacePath, { projectName, projectId, homeDir }) }
  }
  const filePath = path.join(check.dir, 'AGENTS.md')
  const block = buildProjectRuleBlock({ projectName, projectId })
  try {
    const existed = fs.existsSync(filePath)
    const current = existed ? fs.readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n') : ''
    let next = `${block}\n`
    if (existed && current.trim()) {
      const startIdx = current.indexOf(RULE_START)
      const endIdx = startIdx !== -1 ? current.indexOf(RULE_END, startIdx) : -1
      if (startIdx !== -1 && endIdx !== -1) {
        next = `${current.slice(0, startIdx)}${block}${current.slice(endIdx + RULE_END.length)}`
        if (!next.endsWith('\n')) next += '\n'
      } else {
        next = `${current.replace(/\s+$/g, '')}\n\n${block}\n`
      }
    }
    fs.writeFileSync(filePath, next, 'utf8')
    return {
      ok: true,
      filePath,
      created: !existed,
      message: existed ? '已更新项目级 AGENTS.md 规则（保留原有内容）' : '已自动写入项目级 AGENTS.md 规则',
      status: inspectProjectRule(workspacePath, { projectName, projectId, homeDir }),
    }
  } catch (err) {
    return {
      ok: false,
      error: `写入 AGENTS.md 失败：${err.message}`,
      status: inspectProjectRule(workspacePath, { projectName, projectId, homeDir }),
    }
  }
}

function removeProjectRule(workspacePath, { projectName, projectId, homeDir } = {}) {
  const check = isSafeProjectDir(workspacePath, homeDir)
  if (!check.ok) {
    return { ok: false, error: check.reason, status: inspectProjectRule(workspacePath, { projectName, projectId, homeDir }) }
  }
  const filePath = path.join(check.dir, 'AGENTS.md')
  if (!fs.existsSync(filePath)) {
    return {
      ok: true,
      removed: false,
      deletedFile: false,
      message: '未检测到思绪项目规则',
      status: inspectProjectRule(workspacePath, { projectName, projectId, homeDir }),
    }
  }
  try {
    const raw = fs.readFileSync(filePath, 'utf8')
    const found = extractProjectRuleBlock(raw)
    if (!found) {
      return {
        ok: true,
        removed: false,
        deletedFile: false,
        message: '未检测到思绪项目规则',
        status: inspectProjectRule(workspacePath, { projectName, projectId, homeDir }),
      }
    }
    const cleaned = stripProjectRuleBlock(raw)
    if (!cleaned.trim()) {
      fs.unlinkSync(filePath)
      return {
        ok: true,
        removed: true,
        deletedFile: true,
        message: '已移除项目级规则并清理空的 AGENTS.md',
        status: inspectProjectRule(workspacePath, { projectName, projectId, homeDir }),
      }
    }
    fs.writeFileSync(filePath, `${cleaned}\n`, 'utf8')
    return {
      ok: true,
      removed: true,
      deletedFile: false,
      message: '已移除思绪项目规则（保留原有 AGENTS.md 内容）',
      status: inspectProjectRule(workspacePath, { projectName, projectId, homeDir }),
    }
  } catch (err) {
    return {
      ok: false,
      error: `移除 AGENTS.md 规则失败：${err.message}`,
      status: inspectProjectRule(workspacePath, { projectName, projectId, homeDir }),
    }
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
  buildProjectRuleBlock,
  stripProjectRuleBlock,
  inspectProjectRule,
  syncProjectRule,
  removeProjectRule,
  TOML_START,
  TOML_END,
  RULE_START,
  RULE_END,
}
