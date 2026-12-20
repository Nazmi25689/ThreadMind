import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { runIncrementalSync } from '../src/canvas/incremental-sync.js'

const require = createRequire(import.meta.url)
const wb = require('../desktop/workbuddy.cjs')

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-wb-test-'))

function writeJsonl(filePath, rows) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.writeFileSync(filePath, rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8')
}

try {
  const sid1 = '11111111-1111-4111-8111-111111111111'
  const sidSub = '22222222-2222-4222-8222-222222222222'
  const sidLookalike = '33333333-3333-4333-8333-333333333333'

  const wsMain = 'D:\\Demo\\WorkProj'
  const wsSub = 'D:\\Demo\\WorkProj\\sub'
  const wsLookalike = 'D:\\Demo\\WorkProj2'

  const f1 = path.join(tmpRoot, 'projects', 'D-Demo-WorkProj', `${sid1}.jsonl`)
  const fSub = path.join(tmpRoot, 'projects', 'D-Demo-WorkProj-sub', `${sidSub}.jsonl`)
  const fLook = path.join(tmpRoot, 'projects', 'D-Demo-WorkProj2', `${sidLookalike}.jsonl`)

  writeJsonl(f1, [
    { type: 'session-meta', id: 'm1', sessionId: sid1, timestamp: '2026-12-20T08:00:00Z' },
    {
      type: 'message',
      role: 'user',
      sessionId: sid1,
      cwd: wsMain,
      timestamp: '2026-12-20T08:00:01Z',
      content: [
        { type: 'input_text', text: '<system-reminder data-role="user-context"><user_info>OS: Windows</user_info></system-reminder>' },
        { type: 'input_text', text: '<user_query>决定采用 WorkBuddy 接入共享仓库</user_query>' },
      ],
    },
    { type: 'ai-title', aiTitle: 'WorkBuddy 联调测试', sessionId: sid1, cwd: wsMain, timestamp: '2026-12-20T08:00:02Z' },
    { type: 'reasoning', content: 'internal thinking skipped', sessionId: sid1, cwd: wsMain, timestamp: '2026-12-20T08:00:03Z' },
    { type: 'function_call', name: 'tool', arguments: '{}', sessionId: sid1, cwd: wsMain, timestamp: '2026-12-20T08:00:04Z' },
    {
      type: 'message',
      role: 'assistant',
      sessionId: sid1,
      cwd: wsMain,
      timestamp: '2026-12-20T08:00:05Z',
      content: [{ type: 'output_text', text: '收到，已经写入配置并完成验证。' }],
    },
  ])

  writeJsonl(fSub, [
    { type: 'ai-title', aiTitle: '子目录会话', sessionId: sidSub, cwd: wsSub, timestamp: '2026-12-20T08:10:00Z' },
    {
      type: 'message',
      role: 'user',
      sessionId: sidSub,
      cwd: wsSub,
      timestamp: '2026-12-20T08:10:01Z',
      content: [{ type: 'input_text', text: '<user_query>必须保留锁定红线</user_query>' }],
    },
  ])

  writeJsonl(fLook, [
    { type: 'ai-title', aiTitle: '无关同前缀目录', sessionId: sidLookalike, cwd: wsLookalike, timestamp: '2026-12-20T08:20:00Z' },
    {
      type: 'message',
      role: 'user',
      sessionId: sidLookalike,
      cwd: wsLookalike,
      timestamp: '2026-12-20T08:20:01Z',
      content: [{ type: 'input_text', text: '<user_query>不应该被匹配进来</user_query>' }],
    },
  ])

  // 1. catalog groups by cwd and extracts ai-title
  const groups = wb.catalog(tmpRoot)
  assert.equal(groups.length, 3)
  const mainGroup = groups.find((g) => g.location === 'D:/Demo/WorkProj')
  assert.ok(mainGroup)
  assert.equal(mainGroup.sessions[0].title, 'WorkBuddy 联调测试')

  // 2. readSelected cleans <system-reminder> and unwraps <user_query>
  const selected = await wb.readSelected(tmpRoot, 'D:/Demo/WorkProj', [sid1])
  assert.equal(selected.length, 1)
  assert.equal(selected[0].messages.length, 2)
  assert.equal(selected[0].messages[0].role, '用户')
  assert.equal(selected[0].messages[0].content, '决定采用 WorkBuddy 接入共享仓库')
  assert.equal(selected[0].messages[1].role, 'AI')
  assert.equal(selected[0].messages[1].content, '收到，已经写入配置并完成验证。')

  // 3. readBound matches exact + subdir, rejects lookalike prefix
  const bound = await wb.readBound(tmpRoot, { workspacePaths: [wsMain], sessionIds: [], limit: 10 })
  assert.equal(bound.matchedCount, 2)
  const boundIds = bound.items.map((x) => x.id).sort()
  assert.deepEqual(boundIds, [sid1, sidSub])

  // 4. runIncrementalSync ingests workbuddySessions as 待确认 with origin='workbuddy' and preserves locked card
  const proj = {
    id: 'p_wb',
    name: 'WB 测试',
    topics: ['未分类'],
    chats: [],
    meta: {},
    cards: {
      locked_1: { c: 0, type: '约束', title: '固定红线', summary: '不许改', refs: [], origin: 'import', state: '已锁定', locked: true },
    },
    edges: [],
    agents: {},
    organized: {},
  }
  const syncRes = await runIncrementalSync(proj, { workbuddySessions: bound.items, aiEnabled: false })
  assert.equal(syncRes.ok, true)
  assert.ok(syncRes.createdCards >= 1)
  assert.ok(proj.workbuddy?.[sid1])
  assert.ok(proj.workbuddy?.[sidSub])
  assert.equal(proj.agents?.workbuddy?.name, 'WorkBuddy')
  assert.equal(proj.cards.locked_1.locked, true)
  assert.equal(proj.cards.locked_1.summary, '不许改')
  const wbCards = Object.values(proj.cards).filter((c) => c.origin === 'workbuddy' && c.state === '待确认')
  assert.ok(wbCards.length >= 1)

  console.log('WorkBuddy adapter: catalog, system-reminder cleanup, user_query unwrap, subdir isolation & incremental sync OK')
} finally {
  try { fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) } catch {}
}
