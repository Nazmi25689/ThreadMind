import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { runIncrementalSync } from '../src/canvas/incremental-sync.js'

const require = createRequire(import.meta.url)
const customAgents = require('../desktop/custom-agents.cjs')
const installer = require('../desktop/mcp-installer.cjs')
const genericJsonl = require('../desktop/generic-jsonl.cjs')

const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-custom-agent-'))
const storeFile = path.join(tmpHome, 'custom-agents.json')
const dbPath = path.join(tmpHome, 'memory.db')
const sourceScript = path.resolve('server/mcp-server.mjs')
const mcpScript = installer.syncStableMcpScript(sourceScript, tmpHome)
const nodePath = installer.resolveNodePath()

try {
  // 1. expandPath
  const expanded = customAgents.expandPath('~/.claude.json', tmpHome)
  assert.equal(path.resolve(expanded), path.resolve(tmpHome, '.claude.json'))

  // 2. Reject built-in ID collision
  const collide = customAgents.saveCustomAgent(storeFile, { id: 'codex', name: 'Codex', configPath: '~/.codex/config.toml' }, { homeDir: tmpHome })
  assert.equal(collide.ok, false)

  // 3. Save custom JSON agent (Claude Code preset) and custom TOML agent
  const savedJson = customAgents.saveCustomAgent(storeFile, {
    id: 'claude-code',
    name: 'Claude Code',
    configPath: '~/.claude.json',
    format: 'json',
    sessionsDir: '~/.claude/projects',
    sessionFormat: 'auto',
  }, { homeDir: tmpHome })
  assert.equal(savedJson.ok, true)
  assert.equal(savedJson.agent.id, 'claude-code')

  const savedToml = customAgents.saveCustomAgent(storeFile, {
    id: 'my-toml-agent',
    name: 'My TOML Agent',
    configPath: '~/.mytoml/config.toml',
    format: 'toml',
  }, { homeDir: tmpHome })
  assert.equal(savedToml.ok, true)

  // 4. Edit existing agent
  const edited = customAgents.saveCustomAgent(storeFile, {
    editId: 'my-toml-agent',
    name: 'My TOML Agent v2',
    configPath: '~/.mytoml/config.toml',
    format: 'toml',
  }, { homeDir: tmpHome })
  assert.equal(edited.ok, true)
  assert.equal(edited.agent.id, 'my-toml-agent')
  assert.equal(edited.agent.name, 'My TOML Agent v2')

  // 5. Dynamic MCP installer (JSON & TOML) preserving unrelated entries + backups
  const claudeCfg = path.join(tmpHome, '.claude.json')
  fs.writeFileSync(claudeCfg, JSON.stringify({ mcpServers: { keep_me: { command: 'echo', args: ['ok'] } } }, null, 2))
  const opts = { homeDir: tmpHome, dbPath, mcpScript, nodePath, customAgents: customAgents.loadCustomAgents(storeFile) }
  const statusBefore = installer.getStatus(opts)
  assert.equal(statusBefore.length, 5)
  assert.ok(statusBefore.some((t) => t.id === 'claude-code' && t.custom === true && !t.installed))
  assert.ok(statusBefore.some((t) => t.id === 'my-toml-agent' && t.custom === true && t.format === 'toml'))

  const instOne = installer.installTarget('claude-code', opts)
  assert.equal(instOne.ok, true)
  assert.ok(fs.existsSync(claudeCfg + '.threadmind.bak'))
  const claudeObj = JSON.parse(fs.readFileSync(claudeCfg, 'utf8'))
  assert.ok(claudeObj.mcpServers.keep_me)
  assert.ok(claudeObj.mcpServers.threadmind)

  const instAll = installer.installTarget('all', opts)
  assert.equal(instAll.ok, true)
  assert.ok(instAll.status.every((t) => t.installed && t.upToDate))

  const uninst = installer.uninstallTarget('claude-code', opts)
  assert.equal(uninst.ok, true)
  const claudeAfter = JSON.parse(fs.readFileSync(claudeCfg, 'utf8'))
  assert.ok(claudeAfter.mcpServers.keep_me)
  assert.equal(claudeAfter.mcpServers.threadmind, undefined)

  // 6. generic-jsonl parses Claude Code style + WorkBuddy style + flat JSONL + subdir isolation
  const sessRoot = path.join(tmpHome, '.claude', 'projects')
  const projDir = path.join(sessRoot, 'demo-proj')
  const otherDir = path.join(sessRoot, 'demo-proj-other')
  fs.mkdirSync(projDir, { recursive: true })
  fs.mkdirSync(otherDir, { recursive: true })

  fs.writeFileSync(
    path.join(projDir, 'session-a.jsonl'),
    [
      JSON.stringify({ type: 'user', sessionId: 'sess-a', cwd: 'D:\\Demo\\CustomApp', timestamp: '2026-12-20T09:00:00Z', message: { content: '决定采用自定义 Agent 接入方案' } }),
      JSON.stringify({ type: 'assistant', sessionId: 'sess-a', cwd: 'D:\\Demo\\CustomApp', timestamp: '2026-12-20T09:00:05Z', message: { content: [{ type: 'text', text: '好的，已完成配置。' }] } }),
      JSON.stringify({ type: 'user', sessionId: 'sess-a', cwd: 'D:\\Demo\\CustomApp', timestamp: '2026-12-20T09:00:10Z', message: { content: '<system-reminder>ignore me</system-reminder><user_query>必须保留锁定项</user_query>' } }),
    ].join('\n') + '\n',
  )
  fs.writeFileSync(
    path.join(otherDir, 'session-b.jsonl'),
    JSON.stringify({ role: 'user', cwd: 'D:\\Demo\\CustomApp2', timestamp: '2026-12-20T09:01:00Z', content: '不应被匹配' }) + '\n',
  )

  const groups = genericJsonl.catalog(sessRoot, 'auto')
  assert.equal(groups.length, 2)
  const bound = await genericJsonl.readBound(sessRoot, { workspacePaths: ['D:\\Demo\\CustomApp'], format: 'auto' })
  assert.equal(bound.matchedCount, 1)
  assert.equal(bound.items[0].messages.length, 3)
  assert.equal(bound.items[0].messages[0].content, '决定采用自定义 Agent 接入方案')
  assert.equal(bound.items[0].messages[2].content, '必须保留锁定项')

  // 7. runIncrementalSync with customSessions
  const project = {
    id: 'p_custom',
    name: '自定义 Agent 测试',
    topics: ['未分类'],
    chats: [],
    meta: {},
    cards: {
      lock_1: { c: 0, type: '约束', title: '固定红线', summary: '绝不覆盖', refs: [], origin: 'import', state: '已锁定', locked: true },
    },
    edges: [],
    agents: {},
    organized: {},
  }
  const syncRes = await runIncrementalSync(project, {
    customSessions: { 'claude-code': { name: 'Claude Code', sessions: bound.items } },
    aiEnabled: false,
  })
  assert.equal(syncRes.ok, true)
  assert.ok(syncRes.createdCards >= 1)
  assert.ok(project.customSessions?.['claude-code']?.['sess-a'])
  assert.equal(project.agents?.['claude-code']?.name, 'Claude Code')
  assert.equal(project.cards.lock_1.summary, '绝不覆盖')
  assert.ok(Object.values(project.cards).some((c) => c.origin === 'claude-code' && c.state === '待确认'))

  // 8. Delete custom agent
  const del = customAgents.deleteCustomAgent(storeFile, 'claude-code')
  assert.equal(del.ok, true)
  assert.equal(del.removed, true)
  assert.equal(customAgents.loadCustomAgents(storeFile).length, 1)

  console.log('Custom agents: presets, edit/delete, dynamic JSON/TOML MCP install, generic JSONL & incremental sync OK')
} finally {
  try { fs.rmSync(tmpHome, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) } catch {}
}
