import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createRequire } from 'node:module'
import { blankProject } from '../src/canvas/agent-import.js'
import { defaultSyncConfig, getBoundWorkspaces, runIncrementalSync } from '../src/canvas/incremental-sync.js'
import { callTool } from '../server/mcp-server.mjs'

const require = createRequire(import.meta.url)
const { openStore } = require('../desktop/store.cjs')
const codexAdapter = require('../desktop/codex.cjs')
const agAdapter = require('../desktop/antigravity.cjs')

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-rt-sync-'))
try {
  // 1. Optimistic write lock prevents overwriting external MCP writes
  const dbPath = path.join(tmpDir, 'memory.db')
  const store = openStore(dbPath)
  const baseProj = blankProject('实时同步验证', 'p-rt')
  baseProj.agents.codex = { id: 'codex', name: 'Codex', platform: 'codex', status: 'active', workspacePath: 'D:/Work/Repo' }
  const initState = { version: 2, data: { projects: [baseProj], theme: 'light', mode: 'normal' }, milestones: [], v: { p: 0 }, past: [], future: [], views: [] }
  store.write({ state: initState, sources: [] })
  const staleFp = store.fingerprint()
  assert.ok(staleFp)

  // External MCP writes a checkpoint and a proposal
  const mcpDb = new DatabaseSync(dbPath)
  const rCp = callTool(mcpDb, 'threadmind_save_checkpoint', {
    project: 'p-rt',
    agent: 'codex',
    status: 'handoff',
    currentTask: '外部 MCP 已写入最新交接',
  })
  assert.ok(!rCp.isError, rCp.content[0].text)
  const rProp = callTool(mcpDb, 'threadmind_propose_memory', {
    project: 'p-rt',
    agent: 'codex',
    type: '决策',
    title: 'MCP 实时推送卡',
    summary: '外部写入后不应被旧指纹覆盖',
  })
  assert.ok(!rProp.isError, rProp.content[0].text)
  mcpDb.close()

  // Stale writer MUST fail with TM_CONFLICT
  const stalePayload = { state: initState, sources: [] }
  assert.throws(
    () => store.write(stalePayload, staleFp),
    (err) => err && err.code === 'TM_CONFLICT'
  )

  // Verify external MCP write is still intact
  const after = store.read()
  const afterProj = after.state.data.projects[0]
  assert.equal(afterProj.agents.codex.currentTask, '外部 MCP 已写入最新交接')
  assert.ok(Object.values(afterProj.cards).some((c) => c.title === 'MCP 实时推送卡'))
  store.close()

  // 2. readBound matches exact dir + subdirectory, strictly rejects parent & unrelated dirs
  const cxRoot = path.join(tmpDir, 'codex-home')
  const sessDir = path.join(cxRoot, 'sessions', '2026', '12', '20')
  fs.mkdirSync(sessDir, { recursive: true })
  const makeRollout = (id, cwd, text) => [
    { type: 'session_meta', payload: { id, cwd, timestamp: '2026-12-20T06:00:00Z' } },
    { type: 'response_item', timestamp: '2026-12-20T06:01:00Z', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } },
  ].map((r) => JSON.stringify(r)).join('\n')

  fs.writeFileSync(path.join(sessDir, 'rollout-exact.jsonl'), makeRollout('11111111-1111-1111-1111-111111111111', 'D:\\Work\\Project', '决定采用精确目录匹配'))
  fs.writeFileSync(path.join(sessDir, 'rollout-sub.jsonl'), makeRollout('22222222-2222-2222-2222-222222222222', 'D:\\Work\\Project\\SubApp', '决定支持子目录自动匹配'))
  fs.writeFileSync(path.join(sessDir, 'rollout-parent.jsonl'), makeRollout('33333333-3333-3333-3333-333333333333', 'D:\\Work', 'PARENT_SHOULD_NOT_MATCH'))
  fs.writeFileSync(path.join(sessDir, 'rollout-other.jsonl'), makeRollout('44444444-4444-4444-4444-444444444444', 'D:\\Work\\ProjectOther', 'PREFIX_LOOKALIKE_SHOULD_NOT_MATCH'))

  const cxBound = await codexAdapter.readBound(cxRoot, { workspacePaths: ['D:/Work/Project'] })
  assert.equal(cxBound.ok, true)
  assert.equal(cxBound.matchedCount, 2)
  assert.deepEqual(
    cxBound.matchedSessions.map((s) => s.id).sort(),
    ['11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222']
  )

  // Antigravity subdirectory match test
  const agRoot = path.join(tmpDir, 'ag-home')
  fs.mkdirSync(agRoot, { recursive: true })
  const agDb = new DatabaseSync(path.join(agRoot, 'conversation_summaries.db'))
  agDb.exec(`
    CREATE TABLE conversation_summaries(
      conversation_id TEXT,
      title TEXT,
      workspace_uris TEXT,
      last_modified_time TEXT,
      parent_conversation_id TEXT
    );
  `)
  const agIds = [
    ['aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '子目录会话', JSON.stringify(['file:///d:/Work/Project/SubAG']), '2026-12-20T07:00:00Z'],
    ['bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '额外目录会话', JSON.stringify(['file:///d:/Extra/Opc']), '2026-12-20T07:01:00Z'],
    ['cccccccc-cccc-cccc-cccc-cccccccccccc', '无关会话', JSON.stringify(['file:///d:/Work']), '2026-12-20T07:02:00Z'],
  ]
  for (const [id, title, uris, mod] of agIds) {
    agDb.prepare('INSERT INTO conversation_summaries VALUES(?,?,?,?,?)').run(id, title, uris, mod, '')
    const logs = path.join(agRoot, 'brain', id, '.system_generated', 'logs')
    fs.mkdirSync(logs, { recursive: true })
    fs.writeFileSync(path.join(logs, 'transcript.jsonl'), JSON.stringify({
      type: 'USER_INPUT', source: 'USER_EXPLICIT', step_index: 0,
      created_at: mod, content: `<USER_REQUEST>决定记录来自${title}的想法</USER_REQUEST>`,
    }))
  }
  agDb.close()

  // 3. extraWorkspaces merges across both providers
  const multiProj = blankProject('多目录项目', 'p-multi')
  multiProj.agents.codex = { id: 'codex', name: 'Codex', platform: 'codex', status: 'active', workspacePath: 'D:/Work/Project' }
  multiProj.syncConfig = { ...defaultSyncConfig(multiProj), enabled: true, extraWorkspaces: ['D:/Extra/Opc'] }
  const agBoundSpec = getBoundWorkspaces(multiProj, 'antigravity')
  assert.ok(agBoundSpec.workspacePaths.includes('D:/Extra/Opc'))

  const agBound = await agAdapter.readBound(agRoot, { workspacePaths: ['D:/Work/Project', ...agBoundSpec.workspacePaths] })
  assert.equal(agBound.matchedCount, 2)
  assert.ok(!JSON.stringify(agBound).includes('无关会话'))

  const syncRes = await runIncrementalSync(multiProj, {
    codexSessions: cxBound.items,
    antigravitySessions: agBound.items,
    aiEnabled: false,
  })
  assert.equal(syncRes.ok, true)
  assert.equal(syncRes.newMessages, 4)
  assert.ok(syncRes.createdCards >= 3)

  console.log('Realtime sync: optimistic lock, subdir isolation, extraWorkspaces & incremental ingest OK')
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
