import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const installer = require('../desktop/mcp-installer.cjs')

const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-mcp-install-'))
const dbPath = path.join(tmpHome, 'memory.db')
const sourceScript = path.resolve('server/mcp-server.mjs')
const mcpScript = installer.syncStableMcpScript(sourceScript, tmpHome)
assert.equal(path.resolve(mcpScript), path.resolve(tmpHome, 'mcp-server.mjs'))
assert.ok(fs.existsSync(mcpScript))
const nodePath = installer.resolveNodePath()
const opts = { homeDir: tmpHome, dbPath, mcpScript, nodePath }

try {
  // 1. Initially not installed
  const before = installer.getStatus(opts)
  assert.equal(before.length, 3)
  assert.ok(before.every((t) => !t.installed))

  // 2. Seed existing configs with unrelated entries
  const agPath = path.join(tmpHome, '.gemini', 'config', 'mcp_config.json')
  fs.mkdirSync(path.dirname(agPath), { recursive: true })
  fs.writeFileSync(agPath, JSON.stringify({ mcpServers: { other: { command: 'echo', args: ['hi'] } } }, null, 2))

  const wbPath = path.join(tmpHome, '.workbuddy', 'mcp.json')
  fs.mkdirSync(path.dirname(wbPath), { recursive: true })
  fs.writeFileSync(wbPath, JSON.stringify({ mcpServers: { other_wb: { command: 'echo', args: ['wb'] } } }, null, 2))

  const codexPath = path.join(tmpHome, '.codex', 'config.toml')
  fs.mkdirSync(path.dirname(codexPath), { recursive: true })
  fs.writeFileSync(
    codexPath,
    [
      'model = "gpt-test"',
      '',
      '[mcp_servers.node_repl]',
      'command = "node_repl.exe"',
      '',
      "[projects.'D:\\test-proj']",
      'trust_level = "trusted"',
      '',
    ].join('\n')
  )

  // 3. Install all
  const installed = installer.installTarget('all', opts)
  assert.equal(installed.ok, true)
  assert.ok(installed.status.every((t) => t.installed && t.upToDate))
  assert.ok(fs.existsSync(agPath + '.threadmind.bak'))
  assert.ok(fs.existsSync(codexPath + '.threadmind.bak'))
  assert.ok(fs.existsSync(wbPath + '.threadmind.bak'))

  const agObj = JSON.parse(fs.readFileSync(agPath, 'utf8'))
  assert.ok(agObj.mcpServers.other)
  assert.ok(agObj.mcpServers.threadmind)

  const wbObj = JSON.parse(fs.readFileSync(wbPath, 'utf8'))
  assert.ok(wbObj.mcpServers.other_wb)
  assert.ok(wbObj.mcpServers.threadmind)

  const codexText1 = fs.readFileSync(codexPath, 'utf8')
  assert.match(codexText1, /\[mcp_servers\.node_repl\]/)
  assert.match(codexText1, /\[projects\.'D:\\test-proj'\]/)
  assert.equal((codexText1.match(/\[mcp_servers\.threadmind\]/g) || []).length, 1)

  // 4. Idempotent re-install
  const reinstalled = installer.installTarget('all', opts)
  assert.equal(reinstalled.ok, true)
  const codexText2 = fs.readFileSync(codexPath, 'utf8')
  assert.equal((codexText2.match(/\[mcp_servers\.threadmind\]/g) || []).length, 1)

  // 5. Real MCP process self-test
  const testRes = await installer.testMcpServer({ dbPath, mcpScript, nodePath })
  assert.equal(testRes.ok, true, testRes.error)
  assert.equal(testRes.toolCount, 8)

  // 6. Uninstall preserves unrelated settings
  assert.equal(installer.uninstallTarget('antigravity', opts).ok, true)
  assert.equal(installer.uninstallTarget('codex', opts).ok, true)
  assert.equal(installer.uninstallTarget('workbuddy', opts).ok, true)
  const after = installer.getStatus(opts)
  assert.ok(after.every((t) => !t.installed))

  const agAfter = JSON.parse(fs.readFileSync(agPath, 'utf8'))
  assert.ok(agAfter.mcpServers.other)
  assert.equal(agAfter.mcpServers.threadmind, undefined)

  const wbAfter = JSON.parse(fs.readFileSync(wbPath, 'utf8'))
  assert.ok(wbAfter.mcpServers.other_wb)
  assert.equal(wbAfter.mcpServers.threadmind, undefined)

  const codexAfter = fs.readFileSync(codexPath, 'utf8')
  assert.match(codexAfter, /\[mcp_servers\.node_repl\]/)
  assert.match(codexAfter, /\[projects\.'D:\\test-proj'\]/)
  assert.doesNotMatch(codexAfter, /threadmind/)

  // 7. Custom CODEX_HOME override stays isolated from default .codex
  const customCodex = path.join(tmpHome, 'CustomCodexHome')
  fs.mkdirSync(customCodex, { recursive: true })
  const customToml = path.join(customCodex, 'config.toml')
  fs.writeFileSync(customToml, 'model = "custom"\n')
  const customOpts = { ...opts, codexHome: customCodex }
  assert.equal(installer.installTarget('codex', customOpts).ok, true)
  assert.ok(fs.existsSync(customToml + '.threadmind.bak'))
  assert.match(fs.readFileSync(customToml, 'utf8'), /\[mcp_servers\.threadmind\]/)
  assert.doesNotMatch(fs.readFileSync(codexPath, 'utf8'), /threadmind/)

  // 8. Project-level AGENTS.md rule lifecycle (safe, idempotent, preserves user content)
  const projDir = path.join(tmpHome, 'demo-project')
  fs.mkdirSync(projDir, { recursive: true })
  const ruleFile = path.join(projDir, 'AGENTS.md')

  // 8a. Create new AGENTS.md
  const createdRule = installer.syncProjectRule(projDir, { projectName: '盐城比赛', projectId: 'proj_1', homeDir: tmpHome })
  assert.equal(createdRule.ok, true)
  assert.equal(createdRule.created, true)
  assert.equal(createdRule.status.installed, true)
  assert.equal(createdRule.status.upToDate, true)
  assert.ok(fs.existsSync(ruleFile))

  // 8b. Idempotent re-sync
  const resyncRule = installer.syncProjectRule(projDir, { projectName: '盐城比赛', projectId: 'proj_1', homeDir: tmpHome })
  assert.equal(resyncRule.ok, true)
  const ruleText1 = fs.readFileSync(ruleFile, 'utf8')
  assert.equal((ruleText1.match(new RegExp(installer.RULE_START, 'g')) || []).length, 1)

  // 8c. Remove from ThreadMind-only AGENTS.md deletes the file cleanly
  const rmOnly = installer.removeProjectRule(projDir, { homeDir: tmpHome })
  assert.equal(rmOnly.ok, true)
  assert.equal(rmOnly.removed, true)
  assert.equal(rmOnly.deletedFile, true)
  assert.equal(fs.existsSync(ruleFile), false)

  // 8d. Preserve user text BEFORE and AFTER markers across update and removal
  const beforeText = '# My Repo Notes\n\nKeep this top rule.\n'
  const afterText = '\n## Tail Note\n\nKeep this bottom rule.\n'
  const oldBlock = installer.buildProjectRuleBlock({ projectName: '旧项目名', projectId: 'proj_1' })
  fs.writeFileSync(ruleFile, `${beforeText}\n${oldBlock}\n${afterText}`, 'utf8')
  const stale = installer.inspectProjectRule(projDir, { projectName: '盐城比赛', projectId: 'proj_1', homeDir: tmpHome })
  assert.equal(stale.installed, true)
  assert.equal(stale.upToDate, false)

  const updatedRule = installer.syncProjectRule(projDir, { projectName: '盐城比赛', projectId: 'proj_1', homeDir: tmpHome })
  assert.equal(updatedRule.ok, true)
  assert.equal(updatedRule.status.upToDate, true)
  const updatedText = fs.readFileSync(ruleFile, 'utf8')
  assert.match(updatedText, /Keep this top rule\./)
  assert.match(updatedText, /Keep this bottom rule\./)
  assert.match(updatedText, /盐城比赛/)
  assert.doesNotMatch(updatedText, /旧项目名/)

  const rmKeep = installer.removeProjectRule(projDir, { homeDir: tmpHome })
  assert.equal(rmKeep.ok, true)
  assert.equal(rmKeep.removed, true)
  assert.equal(rmKeep.deletedFile, false)
  const afterRm = fs.readFileSync(ruleFile, 'utf8')
  assert.match(afterRm, /Keep this top rule\./)
  assert.match(afterRm, /Keep this bottom rule\./)
  assert.doesNotMatch(afterRm, /ThreadMind Project Rule/)

  // 8e. Safety guards: reject missing dir, homeDir, and filesystem root
  assert.equal(installer.syncProjectRule(path.join(tmpHome, 'does-not-exist'), { projectName: 'X', homeDir: tmpHome }).ok, false)
  assert.equal(installer.syncProjectRule(tmpHome, { projectName: 'X', homeDir: tmpHome }).ok, false)
  assert.equal(installer.syncProjectRule(path.parse(tmpHome).root, { projectName: 'X', homeDir: tmpHome }).ok, false)

  console.log('MCP installer: backup, idempotent install, CODEX_HOME override, project AGENTS.md rules, live self-test (8 tools) & safe uninstall OK')
} finally {
  try { fs.rmSync(tmpHome, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) } catch {}
}
