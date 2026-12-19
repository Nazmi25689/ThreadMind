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
  assert.equal(before.length, 2)
  assert.ok(before.every((t) => !t.installed))

  // 2. Seed existing configs with unrelated entries
  const agPath = path.join(tmpHome, '.gemini', 'config', 'mcp_config.json')
  fs.mkdirSync(path.dirname(agPath), { recursive: true })
  fs.writeFileSync(agPath, JSON.stringify({ mcpServers: { other: { command: 'echo', args: ['hi'] } } }, null, 2))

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

  const agObj = JSON.parse(fs.readFileSync(agPath, 'utf8'))
  assert.ok(agObj.mcpServers.other)
  assert.ok(agObj.mcpServers.threadmind)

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
  assert.equal(testRes.toolCount, 5)

  // 6. Uninstall preserves unrelated settings
  assert.equal(installer.uninstallTarget('antigravity', opts).ok, true)
  assert.equal(installer.uninstallTarget('codex', opts).ok, true)
  const after = installer.getStatus(opts)
  assert.ok(after.every((t) => !t.installed))

  const agAfter = JSON.parse(fs.readFileSync(agPath, 'utf8'))
  assert.ok(agAfter.mcpServers.other)
  assert.equal(agAfter.mcpServers.threadmind, undefined)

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

  console.log('MCP installer: backup, idempotent install, CODEX_HOME override, live self-test (5 tools) & safe uninstall OK')
} finally {
  try { fs.rmSync(tmpHome, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) } catch {}
}
