import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { blankProject } from '../src/canvas/agent-import.js'
import { runIncrementalSync } from '../src/canvas/incremental-sync.js'

const require = createRequire(import.meta.url)
const { readBound } = require('../desktop/codex.cjs')

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-inc-sync-'))
const sessDir = path.join(tmpDir, 'sessions', '2026', '12', '19')
fs.mkdirSync(sessDir, { recursive: true })

const boundId = '22222222-2222-2222-2222-222222222222'
const otherId = '33333333-3333-3333-3333-333333333333'
const boundFile = path.join(sessDir, `rollout-bound-${boundId}.jsonl`)
const otherFile = path.join(sessDir, `rollout-other-${otherId}.jsonl`)

const makeRollout = (id, cwd, msgs) => [
  { type: 'session_meta', payload: { id, cwd, timestamp: '2026-12-19T10:00:00Z' } },
  ...msgs.map((m, i) => ({
    type: 'response_item',
    timestamp: `2026-12-19T10:0${i}:00Z`,
    payload: {
      type: 'message',
      role: m.role,
      content: [{ type: m.role === 'user' ? 'input_text' : 'output_text', text: m.text }],
    },
  })),
].map((r) => JSON.stringify(r)).join('\n')

try {
  // Seed bound session (4 msgs) and unrelated session (must be ignored!)
  fs.writeFileSync(
    boundFile,
    makeRollout(boundId, 'D:\\Projects\\BoundRepo', [
      { role: 'user', text: '项目目标：做一个跨 Agent 记忆工具。' },
      { role: 'assistant', text: '收到，建议先做本地 SQLite。' },
      { role: 'user', text: '决定使用纯 2D 无限画布。' },
      { role: 'assistant', text: '好的，已记录。' },
    ])
  )
  fs.writeFileSync(
    otherFile,
    makeRollout(otherId, 'D:\\Projects\\UnrelatedRepo', [
      { role: 'user', text: 'UNRELATED_SECRET_SHOULD_NOT_APPEAR' },
    ])
  )

  const p = blankProject('BoundDemo', 'p-bound')
  const checkpoint = {
    primaryTask: '产品开发', currentTask: '', stage: '回归',
    tasks: [{ taskName: '产品开发/画布', currentTask: '排查布局' }],
    changedFiles: ['board.js'], pitfalls: ['保留分支'], verified: ['通过'],
    autoRule: false, updatedAt: '2026-12-18T09:00:00Z',
  }
  p.agents.codex = { id: 'codex', name: 'Codex', platform: 'codex', status: 'active', workspacePath: 'D:/Projects/BoundRepo' }
  p.cards.lock1 = { c: 0, type: '约束', title: '严禁外传原话', summary: '仅本地保存', refs: [], state: '已确认', locked: true }

  // 1. readBound ignores unrelated workspace completely
  const scan1 = await readBound(tmpDir, { workspacePaths: ['D:/Projects/BoundRepo'] })
  assert.equal(scan1.ok, true)
  assert.equal(scan1.items.length, 1)
  assert.equal(scan1.items[0].id, boundId)
  assert.ok(!JSON.stringify(scan1).includes('UNRELATED_SECRET_SHOULD_NOT_APPEAR'))

  // 2. Initial 4-message sync
  Object.assign(p.agents.codex, structuredClone(checkpoint))
  function checkCheckpoint() {
    for (const [key, value] of Object.entries(checkpoint)) assert.deepEqual(p.agents.codex[key], value, key)
  }
  let seenBatches = []
  const r1 = await runIncrementalSync(p, {
    codexSessions: scan1.items,
    aiEnabled: true,
    organizeFn: async (rows) => {
      seenBatches.push(rows)
      return [
        { title: '使用纯 2D 画布', summary: '用户决定采用纯 2D', type: '决策', topic: 0, lines: [3] },
        { title: '严禁外传原话', summary: '试图修改锁定项', type: '约束', topic: 0, lines: [1] },
      ]
    },
  })
  assert.equal(r1.ok, true)
  checkCheckpoint()
  assert.equal(r1.newMessages, 4)
  assert.equal(r1.processedMessages, 4)
  assert.equal(seenBatches[0].length, 3) // skip a trivial acknowledgement
  assert.equal(r1.filteredMessages,1)
  assert.equal(p.organized[0], 4)
  // Locked card preserved untouched!
  assert.equal(p.cards.lock1.locked, true)
  assert.equal(p.cards.lock1.summary, '仅本地保存')
  // New candidate strictly enters as 待确认 and unlocked
  const added2d = Object.values(p.cards).find((c) => c.title === '使用纯 2D 画布')
  assert.ok(added2d)
  assert.equal(added2d.state, '试用中')
  assert.equal(added2d.locked, false)

  // 3. Append 3 new messages -> simulate failure on organize -> cursor MUST stay at 4!
  const appendedLines = [
    { role: 'user', text: '追加需求一：必须支持失败可续。' },
    { role: 'assistant', text: '明白，会保留游标。' },
    { role: 'user', text: '追加需求二：暂缓移动版。' },
  ].map((m, i) => JSON.stringify({
    type: 'response_item',
    timestamp: `2026-12-19T11:0${i}:00Z`,
    payload: { type: 'message', role: m.role, content: [{ type: m.role === 'user' ? 'input_text' : 'output_text', text: m.text }] },
  })).join('\n')
  fs.appendFileSync(boundFile, '\n' + appendedLines)

  const scan2 = await readBound(tmpDir, { workspacePaths: ['D:/Projects/BoundRepo'] })
  assert.equal(scan2.items[0].messages.length, 7)

  const cardCountBeforeFail = Object.keys(p.cards).length
  const rFail = await runIncrementalSync(p, {
    codexSessions: scan2.items,
    aiEnabled: true,
    organizeFn: async () => { throw Error('API timeout') },
  })
  assert.equal(rFail.ok, false)
  assert.equal(rFail.newMessages, 3)
  assert.equal(rFail.processedMessages, 0)
  assert.equal(p.chats[0].length, 8) // title + 7 raw msgs preserved
  assert.equal(p.organized[0], 4) // cursor DID NOT advance on failure!
  assert.match(p.syncConfig.lastError, /API timeout/)
  assert.equal(Object.keys(p.cards).length, cardCountBeforeFail)

  // 4. Retry with working organizeFn -> processes EXACTLY the 3 pending messages!
  seenBatches = []
  const rRetry = await runIncrementalSync(p, {
    codexSessions: scan2.items,
    aiEnabled: true,
    organizeFn: async (rows) => {
      seenBatches.push(rows)
      return [{ title: '支持失败可续', summary: '追加 3 条后重试仅处理 3 条', type: '约束', topic: 0, lines: [1] }]
    },
  })
  assert.equal(rRetry.ok, true)
  assert.equal(rRetry.newMessages, 0)
  assert.equal(rRetry.processedMessages, 3)
  assert.equal(seenBatches.length, 1)
  assert.equal(seenBatches[0].length, 3) // ONLY the 3 new messages!
  assert.match(seenBatches[0][0], /追加需求一/)
  assert.equal(p.organized[0], 7)
  assert.equal(p.syncConfig.lastError, '')
  const addedRetry = Object.values(p.cards).find((c) => c.title === '支持失败可续')
  assert.ok(addedRetry)
  assert.equal(addedRetry.state, '试用中')
  assert.equal(addedRetry.locked, false)
  assert.deepEqual(addedRetry.refs, [[0, 4]]) // points to exact 5th message (index 4)!

  // 5. Re-run with no new messages -> zero work, zero duplicates
  const cardsBeforeNoop = Object.keys(p.cards).length
  checkCheckpoint()
  const rNoop = await runIncrementalSync(p, {
    codexSessions: scan2.items,
    aiEnabled: true,
    organizeFn: async () => { throw Error('Should not be called') },
  })
  assert.equal(rNoop.ok, true)
  checkCheckpoint()
  assert.equal(rNoop.newMessages, 0)
  assert.equal(rNoop.processedMessages, 0)
  assert.equal(Object.keys(p.cards).length, cardsBeforeNoop)

  console.log('Incremental sync: bound filter, append-3-process-3, failure resume, dedup & lock protection OK')
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
