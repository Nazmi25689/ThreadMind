import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { createRequire } from 'node:module'
import { openWarehouse } from '../server/mcp-server.mjs'

const require = createRequire(import.meta.url)
const installer = require('../desktop/mcp-installer.cjs')
const hookScript = path.resolve('server/threadmind-hook.mjs')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-hooks-'))
const dbPath = path.join(tmp, 'memory.db')
const stateFile = path.join(tmp, 'hook-state.json')

const handoffAt = '2026-12-24T08:00:00.000Z'
const project = {
  id: 'p1',
  name: '演示项目',
  topics: ['红线'],
  chats: [],
  cards: {
    c1: { c: 0, type: '约束', title: '严禁上传原图', summary: '只在本地处理', state: '已确认', locked: true, refs: [] },
    c2: { c: 0, type: '决定', title: '待定想法', summary: '还没拍板', state: '待确认', locked: false, refs: [] },
  },
  edges: [],
  limits: ['单人 24 天交付'],
  agents: {
    antigravity: { id: 'antigravity', name: 'Antigravity', platform: 'antigravity', status: 'active', workspacePath: 'D:/demo/proj', currentTask: '完成收尾' },
    workbuddy: { id: 'workbuddy', name: 'WorkBuddy', platform: 'workbuddy', status: 'standby', workspacePath: 'D:/demo/proj', currentTask: '待命' },
  },
  handoffs: [
    { id: 'hf_1', at: handoffAt, agent: 'antigravity', agentName: 'Antigravity', taskName: '主任务', stage: '1.0.0', currentTask: '完成收尾', completed: ['改完'], nextSteps: ['跑验收', '打新包'] },
  ],
}

const db = openWarehouse(dbPath)
const writeState = (extra = {}) => {
  db.prepare('INSERT OR REPLACE INTO workspace VALUES(1,?)').run(JSON.stringify({
    version: 2, v: { p: 0, screen: 'hub' }, data: { projects: [project] }, ...extra,
  }))
}
writeState()

function runHook(event, payload, env = {}) {
  const res = spawnSync(process.execPath, [hookScript, event], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...process.env, THREADMIND_DB: dbPath, ...env },
  })
  assert.equal(res.status, 0, res.stderr)
  try { return JSON.parse(res.stdout.trim() || '{}') } catch { throw Error('Hook stdout is not JSON: ' + res.stdout) }
}

// 1. Antigravity SessionStart injects the auto briefing (handoff + rules)
const agStart = runHook('session-start', {
  hookEventName: 'SessionStart', conversationId: 'conv-1', workspacePaths: ['D:/demo/proj'], cwd: 'D:/demo/proj',
})
const agText = agStart.injectSteps?.[0]?.systemMessage?.systemMessage || ''
assert.ok(agText.includes('演示项目'))
assert.ok(agText.includes('完成收尾'))
assert.ok(agText.includes('跑验收'))
assert.ok(agText.includes('锁定红线/硬约束 2 条'))
assert.ok(agText.includes('threadmind_save_checkpoint'))
assert.ok(agText.includes('agent: "antigravity"'))
assert.ok(agText.includes('待确认卡不算现行决定'))
assert.ok(fs.existsSync(stateFile))
let hs = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
assert.ok(hs.sessions['antigravity:conv-1'].startedAt)

// 2. Stop within 60s stays silent; then force-continue exactly once with THREADMIND_HOOK_MIN_MS=0
assert.deepEqual(runHook('stop', { hookEventName: 'Stop', conversationId: 'conv-1', workspacePaths: ['D:/demo/proj'] }), {})
const stop1 = runHook('stop', { hookEventName: 'Stop', conversationId: 'conv-1', workspacePaths: ['D:/demo/proj'] }, { THREADMIND_HOOK_MIN_MS: '0' })
assert.equal(stop1.decision, 'continue')
assert.ok(stop1.reason.includes('threadmind_save_checkpoint'))
assert.ok(stop1.reason.includes('演示项目'))
assert.deepEqual(runHook('stop', { hookEventName: 'Stop', conversationId: 'conv-1', workspacePaths: ['D:/demo/proj'] }, { THREADMIND_HOOK_MIN_MS: '0' }), {}, 'must not loop')
assert.deepEqual(runHook('stop', { hookEventName: 'Stop', conversationId: 'conv-1', continuationActive: true }), {})

// 3. A checkpoint written after SessionStart counts as saved
const start2 = runHook('session-start', { hookEventName: 'SessionStart', conversationId: 'conv-2', workspacePaths: ['D:/demo/proj'] })
assert.ok(start2.injectSteps)
project.handoffs.push({ id: 'hf_2', at: new Date().toISOString(), agent: 'antigravity', agentName: 'Antigravity', taskName: '主任务', currentTask: '已补写停点', nextSteps: [] })
writeState()
assert.deepEqual(runHook('stop', { hookEventName: 'Stop', conversationId: 'conv-2', workspacePaths: ['D:/demo/proj'] }, { THREADMIND_HOOK_MIN_MS: '0' }), {})
assert.deepEqual(runHook('stop', { hookEventName: 'Stop', conversationId: 'conv-1', workspacePaths: ['D:/demo/proj'] }, { THREADMIND_HOOK_MIN_MS: '0' }), {}, 'older session also satisfies once a newer checkpoint exists')

// 4. Non-project cwd receives nothing
assert.deepEqual(runHook('session-start', { hookEventName: 'SessionStart', conversationId: 'conv-x', workspacePaths: ['D:/other/place'] }), {})
assert.deepEqual(runHook('stop', { hookEventName: 'Stop', conversationId: 'conv-x', workspacePaths: ['D:/other/place'] }, { THREADMIND_HOOK_MIN_MS: '0' }), {})

// 5. WorkBuddy / Claude-style host: hookSpecificOutput.additionalContext + Stop block
const wbStart = runHook('session-start', {
  hook_event_name: 'SessionStart', session_id: 'wb-1', transcript_path: 'C:/Users/demo/.workbuddy/transcripts/wb-1.jsonl', cwd: 'D:/demo/proj',
})
assert.equal(wbStart.continue, true)
assert.equal(wbStart.hookSpecificOutput.hookEventName, 'SessionStart')
assert.ok(wbStart.hookSpecificOutput.additionalContext.includes('演示项目'))
assert.ok(wbStart.hookSpecificOutput.additionalContext.includes('agent: "workbuddy"'))
const wbStop = runHook('stop', { hook_event_name: 'Stop', session_id: 'wb-1', transcript_path: 'C:/Users/demo/.workbuddy/transcripts/wb-1.jsonl', cwd: 'D:/demo/proj' }, { THREADMIND_HOOK_MIN_MS: '0' })
assert.equal(wbStop.decision, 'block')
assert.ok(wbStop.reason.includes('threadmind_save_checkpoint'))
assert.deepEqual(runHook('stop', { hook_event_name: 'Stop', session_id: 'wb-1', cwd: 'D:/demo/proj', stop_hook_active: true }), {})

// 6. Codex host: SessionStart context only, Stop never blocks
const cxStart = runHook('session-start', {
  hook_event_name: 'SessionStart', session_id: 'cx-1', transcript_path: 'C:/Users/demo/.codex/sessions/cx-1.jsonl', cwd: 'D:/demo/proj',
})
assert.ok(cxStart.hookSpecificOutput.additionalContext.includes('agent: "codex"'))
assert.deepEqual(runHook('stop', { hook_event_name: 'Stop', session_id: 'cx-1', cwd: 'D:/demo/proj' }, { THREADMIND_HOOK_MIN_MS: '0' }), {})

// 7. MCP initialize carries the same auto briefing as `instructions` for clients without hooks
const { handleRpc } = await import('../server/mcp-server.mjs')
const init = handleRpc(db, { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })
assert.ok(init.result.instructions.includes('演示项目'))
assert.ok(init.result.instructions.includes('待确认卡不算现行决定'))
assert.ok(init.result.instructions.includes('threadmind_save_checkpoint'))

// 8. Installer merges hooks into real host config files, preserves unrelated settings, removes cleanly
const home = path.join(tmp, 'home')
fs.mkdirSync(path.join(home, '.gemini', 'config'), { recursive: true })
fs.mkdirSync(path.join(home, '.codex'), { recursive: true })
fs.mkdirSync(path.join(home, '.codebuddy'), { recursive: true })
const agHooks = path.join(home, '.gemini', 'config', 'hooks.json')
const cxHooks = path.join(home, '.codex', 'hooks.json')
const wbSettings = path.join(home, '.codebuddy', 'settings.json')
fs.writeFileSync(agHooks, JSON.stringify({ mine: { PreToolUse: [] } }, null, 2))
fs.writeFileSync(cxHooks, JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo other-stop' }] }] } }, null, 2))
fs.writeFileSync(wbSettings, JSON.stringify({ env: { A: '1' }, hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo keep-me' }] }] } }, null, 2))
const mcpScript = installer.syncStableMcpScript(path.resolve('server/mcp-server.mjs'), path.join(tmp, 'stable'))
const stableHook = installer.syncStableHookScript(hookScript, path.join(tmp, 'stable'))
assert.ok(fs.existsSync(path.join(tmp, 'stable', 'threadmind-hook.mjs')))
const opts = { homeDir: home, dbPath, mcpScript, hookScript: stableHook, nodePath: installer.resolveNodePath() }
const inst = installer.installTarget('all', opts)
assert.equal(inst.ok, true)
for (const t of inst.status) {
  assert.ok(t.installed && t.upToDate, 'MCP installed ' + t.id)
  assert.ok(t.hooks && t.hooks.installed && t.hooks.upToDate, 'Hooks installed ' + t.id)
}
assert.equal(inst.status.find((t) => t.id === 'codex').hooks.stopEnforced, false)
const agObj = JSON.parse(fs.readFileSync(agHooks, 'utf8'))
assert.ok(agObj.mine, 'Unrelated Antigravity hook group kept')
assert.equal(agObj['threadmind-auto'].SessionStart[0].command.includes('threadmind-hook.mjs'), true)
assert.ok(agObj['threadmind-auto'].SessionStart[0].command.endsWith('session-start'))
assert.ok(agObj['threadmind-auto'].Stop[0].command.endsWith('stop'))
const cxObj = JSON.parse(fs.readFileSync(cxHooks, 'utf8'))
assert.ok(JSON.stringify(cxObj.hooks.Stop).includes('echo other-stop'))
assert.equal(cxObj.hooks.SessionStart.length, 1)
const wbObj = JSON.parse(fs.readFileSync(wbSettings, 'utf8'))
assert.deepEqual(wbObj.env, { A: '1' })
assert.ok(JSON.stringify(wbObj.hooks.Stop).includes('echo keep-me'))
assert.ok(JSON.stringify(wbObj.hooks.SessionStart).includes('threadmind-hook.mjs'))
assert.ok(fs.existsSync(agHooks + '.threadmind.bak'))
// idempotent re-install does not duplicate entries
installer.installTarget('all', opts)
const agAgain = JSON.parse(fs.readFileSync(agHooks, 'utf8'))
assert.equal(agAgain['threadmind-auto'].SessionStart.length, 1)
const wbAgain = JSON.parse(fs.readFileSync(wbSettings, 'utf8'))
assert.equal(wbAgain.hooks.SessionStart.filter((g) => JSON.stringify(g).includes('threadmind-hook.mjs')).length, 1)
assert.equal(wbAgain.hooks.Stop.filter((g) => JSON.stringify(g).includes('threadmind-hook.mjs')).length, 1)
// uninstall removes only our hooks and MCP entries
const un = installer.uninstallTarget('all', opts)
assert.equal(un.ok, true)
for (const t of un.status) assert.ok(!t.installed && !t.hooks?.installed, 'cleaned ' + t.id)
const agAfter = JSON.parse(fs.readFileSync(agHooks, 'utf8'))
assert.ok(agAfter.mine)
assert.equal(agAfter['threadmind-auto'], undefined)
const wbAfter = JSON.parse(fs.readFileSync(wbSettings, 'utf8'))
assert.ok(JSON.stringify(wbAfter.hooks.Stop).includes('echo keep-me'))
assert.ok(!JSON.stringify(wbAfter).includes('threadmind-hook.mjs'))
assert.ok(!JSON.stringify(wbAfter).includes('other_wb'))

// 9. Hook command actually runs from an installed config (end-to-end, same path host would execute)
installer.installTarget('antigravity', opts)
const cmd = JSON.parse(fs.readFileSync(agHooks, 'utf8'))['threadmind-auto'].SessionStart[0].command
const sh = spawnSync(cmd, {
  shell: true, input: JSON.stringify({ hookEventName: 'SessionStart', conversationId: 'e2e-1', workspacePaths: ['D:/demo/proj'] }),
  encoding: 'utf8', env: { ...process.env, THREADMIND_DB: dbPath },
})
assert.equal(sh.status, 0, sh.stderr)
const e2e = JSON.parse(sh.stdout.trim())
assert.ok(e2e.injectSteps[0].systemMessage.systemMessage.includes('演示项目'))

db.close()
fs.rmSync(tmp, { recursive: true, force: true })
console.log('Lifecycle hooks OK: auto handoff injection, stop reminder once, checkpoint detection, 3 host formats, MCP instructions, installer merge/cleanup')
