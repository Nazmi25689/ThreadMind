import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { classifyCards as classifyFront } from '../src/canvas/memory.js'
import { classifyCards as classifyMcp } from '../server/mcp-server.mjs'

const require = createRequire(import.meta.url)
const { openStore } = require('../desktop/store.cjs')

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-mcp-test-'))
const dbPath = path.join(tmpDir, 'memory.db')

try {
  const store = openStore(dbPath)
  store.write({
    state: {
      version: 2,
      data: {
        projects: [
          {
            id: 'proj-1',
            name: 'MCP 测试项目',
            topics: ['红线', '架构'],
            chats: ['src-1'],
            cards: {
              c1: { c: 0, type: '约束', title: '严禁上传原图', summary: '所有图片必须在本地处理', refs: [[0, 0]], locked: true, state: '已确认', origin: 'codex' },
              c2: { c: 1, type: '决定', title: '使用 SQLite', summary: '本地单文件持久化', refs: [], locked: false, state: '已确认', origin: 'codex' },
              c3: { c: 1, type: '决定', title: '纯 2D 画布', summary: '不采用 3D 空间', refs: [], locked: false, state: '已确认' },
              c4: { c: 1, type: '想法', title: '3D 气泡空间', summary: 'AI 提议并试做后被用户否决', refs: [], locked: false, state: '已否决' },
              c5: { c: 0, type: '约束', title: '未确认约束草稿', summary: '不能自动升级为红线', refs: [], locked: false, state: '待确认' },
              c6: { c: 0, type: '约束', title: '已否决但被锁定的旧约束', summary: '锁保护编辑但不能进红线', refs: [], locked: true, state: '已否决' },
              c7: { c: 1, type: '决定', title: '无状态历史旧卡', summary: '应进入人工复核而非共识', refs: [], locked: false },
              c8: { c: 1, type: '会话', title: '会话入口卡片', summary: '# AGENTS.md instructions <INSTRUCTIONS>...</INSTRUCTIONS>', refs: [[0, 0]], locked: false },
            },
            edges: [],
            limits: ['单人 24 天交付'],
            agents: {
              codex: { id: 'codex', name: 'Codex', platform: 'codex', status: 'active', workspacePath: 'D:/test/repo', currentTask: '完成底座' },
              antigravity: { id: 'antigravity', name: 'Antigravity', platform: 'antigravity', status: 'standby', workspacePath: 'D:/test/opc', currentTask: '待命' },
            },
          },
          {
            id: 'proj-dup-1',
            name: '重名测试项目',
            topics: ['常规'],
            chats: [],
            cards: {},
            edges: [],
            limits: [],
            agents: {},
          },
          {
            id: 'proj-dup-2',
            name: '重名测试项目',
            topics: ['常规'],
            chats: [],
            cards: {},
            edges: [],
            limits: [],
            agents: {},
          },
        ],
        mode: 'normal',
        theme: 'light',
      },
      v: { p: 0, screen: 'hub' },
      past: [],
      future: [],
      views: [],
    },
    sources: [['src-1', ['需求讨论', '用户：图片绝对不能离开本地。']]],
  })
  store.close()

  // 0. Parity check between frontend memory.js and standalone server/mcp-server.mjs
  const sampleCards = {
    a: { type: '约束', title: '红线', summary: 'ok', state: '已确认', locked: true },
    b: { type: '决策', title: '共识', summary: 'ok', state: '已确认', locked: false },
    c: { type: '约束', title: '待确认约束', summary: 'ok', state: '待核对', locked: false },
    d: { type: '决策', title: '3D 试做', summary: 'no', state: '已否决', locked: true },
    e: { type: '决策', title: '老卡无状态', summary: 'old', locked: false },
    f: { type: '会话', title: '导入会话', summary: 'entry', state: '已确认', locked: false },
    g: { type: '想法', title: '环境注入', summary: '# AGENTS.md instructions for repo\n<INSTRUCTIONS>x</INSTRUCTIONS>', state: '已确认', locked: false },
  }
  const fBuckets = classifyFront(sampleCards)
  const mBuckets = classifyMcp(sampleCards)
  for (const key of ['redlines', 'consensus', 'pending', 'review', 'history', 'source']) {
    assert.deepEqual(
      fBuckets[key].map((x) => x.id),
      mBuckets[key].map((x) => x.id),
      `Parity mismatch in bucket ${key}`
    )
  }
  assert.deepEqual(fBuckets.redlines.map((x) => x.id), ['a'])
  assert.deepEqual(fBuckets.consensus.map((x) => x.id), ['b'])
  assert.deepEqual(fBuckets.pending.map((x) => x.id), ['c'])
  assert.deepEqual(fBuckets.history.map((x) => x.id), ['d'])
  assert.deepEqual(fBuckets.review.map((x) => x.id), ['e'])
  assert.deepEqual(fBuckets.source.map((x) => x.id), ['f', 'g'])

  const proc = spawn(process.execPath, ['server/mcp-server.mjs'], {
    env: { ...process.env, THREADMIND_DB: dbPath },
    stdio: ['pipe', 'pipe', 'pipe'],
  })

  const responses = []
  let buf = ''
  proc.stdout.on('data', (chunk) => {
    buf += chunk.toString('utf8')
    const lines = buf.split('\n')
    buf = lines.pop()
    for (const line of lines) {
      if (line.trim()) responses.push(JSON.parse(line))
    }
  })

  const send = (obj) => proc.stdin.write(JSON.stringify(obj) + '\n')
  send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })
  send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })
  send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'threadmind_list_projects', arguments: {} } })
  send({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'threadmind_get_handoff', arguments: {} } })
  send({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'threadmind_search_evidence', arguments: { query: '不能离开本地' } } })
  send({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'threadmind_save_checkpoint', arguments: { project: 'proj-1', agent: 'antigravity', status: 'active', stage: '0.5.0', workspacePath: 'D:/test/opc-new', currentTask: '已通过 MCP 接手', completed: ['统一分类规则'], changedFiles: ['src/canvas/memory.js', 'server/mcp-server.mjs'], pitfalls: ['待核对与待确认状态不一致已修复'], verified: ['verify-mcp 通过'], nextSteps: ['请 Codex 复核'] } } })
  send({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'threadmind_propose_memory', arguments: { project: 'proj-1', agent: 'antigravity', title: '严禁上传原图', summary: '试图覆盖锁定项' } } })
  send({ jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'threadmind_propose_memory', arguments: { project: 'proj-1', agent: 'antigravity', topic: '架构', type: '想法', title: '新增 MCP 缓存', summary: '加速读取', quote: '“加一层本地缓存更快。”' } } })
  send({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'threadmind_propose_memory', arguments: { project: 'proj-1', agent: 'antigravity', topic: '架构', type: '想法', title: '新增 MCP 缓存', summary: '加速读取' } } })
  send({ jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'threadmind_get_handoff', arguments: { project: 'proj-1' } } })
  // Strict write safety: missing project, fuzzy match, duplicate names MUST fail without writing
  send({ jsonrpc: '2.0', id: 11, method: 'tools/call', params: { name: 'threadmind_save_checkpoint', arguments: { agent: 'codex', currentTask: '应拒绝无项目写入' } } })
  send({ jsonrpc: '2.0', id: 12, method: 'tools/call', params: { name: 'threadmind_propose_memory', arguments: { project: '测试项目', agent: 'codex', title: '模糊写入', summary: '应拒绝' } } })
  send({ jsonrpc: '2.0', id: 13, method: 'tools/call', params: { name: 'threadmind_save_checkpoint', arguments: { project: '重名测试项目', agent: 'codex', currentTask: '应拒绝重名写入' } } })
  send({ jsonrpc: '2.0', id: 14, method: 'tools/call', params: { name: 'threadmind_save_checkpoint', arguments: { project: 'proj-dup-2', agent: 'codex', currentTask: '精确 ID 允许写入' } } })
  proc.stdin.end()

  await new Promise((resolve) => proc.on('close', resolve))
  assert.equal(responses.length, 14)
  assert.equal(responses[1].result.tools.length, 8)
  const initialHandoff = responses[3].result.content[0].text
  assert.ok(initialHandoff.includes('严禁上传原图'))
  assert.ok(initialHandoff.includes('纯 2D 画布'))
  // Strict section placement checks
  const redlineSec = initialHandoff.split('## 2. 锁定红线')[1].split('## 3. 已确认决定')[0]
  const consensusSec = initialHandoff.split('## 3. 已确认决定')[1].split('## 4. 待确认')[0]
  const pendingSec = initialHandoff.split('## 4. 待确认')[1].split('## 5. 历史')[0]
  const historySec = initialHandoff.split('## 5. 历史')[1]
  assert.ok(redlineSec.includes('严禁上传原图'))
  assert.ok(!redlineSec.includes('未确认约束草稿'))
  assert.ok(!redlineSec.includes('已否决但被锁定的旧约束'))
  assert.ok(consensusSec.includes('纯 2D 画布'))
  assert.ok(!consensusSec.includes('3D 气泡空间'))
  assert.ok(!consensusSec.includes('AGENTS.md'))
  assert.ok(!consensusSec.includes('会话入口卡片'))
  assert.ok(!consensusSec.includes('无状态历史旧卡'))
  assert.ok(pendingSec.includes('未确认约束草稿'))
  assert.ok(pendingSec.includes('无状态历史旧卡'))
  assert.ok(historySec.includes('3D 气泡空间'))
  assert.ok(historySec.includes('已否决但被锁定的旧约束'))

  assert.ok(responses[4].result.content[0].text.includes('quote'))
  assert.equal(responses[6].result.isError, true) // Locked card protected!
  assert.ok(responses[7].result.content[0].text.includes('待确认'))
  assert.ok(responses[8].result.content[0].text.includes('未重复建卡'))
  const richHandoff = responses[9].result.content[0].text
  assert.ok(richHandoff.includes('0.5.0'))
  assert.ok(richHandoff.includes('src/canvas/memory.js'))
  assert.ok(richHandoff.includes('待核对与待确认状态不一致已修复'))
  assert.ok(richHandoff.includes('请 Codex 复核'))
  // Strict write rejection checks
  assert.equal(responses[10].result.isError, true)
  assert.equal(responses[11].result.isError, true)
  assert.equal(responses[12].result.isError, true)
  assert.ok(responses[12].result.content[0].text.includes('proj-dup-1'))
  assert.ok(responses[12].result.content[0].text.includes('proj-dup-2'))
  assert.equal(responses[13].result.isError, undefined)

  const verifyStore = openStore(dbPath)
  const after = verifyStore.read()
  const p0 = after.state.data.projects[0]
  assert.equal(p0.agents.antigravity.status, 'active')
  assert.equal(p0.agents.antigravity.workspacePath, 'D:/test/opc-new')
  assert.equal(p0.handoffs.length, 1)
  // Duplicate proposal did NOT create a second card
  assert.equal(Object.values(p0.cards).filter((c) => c.title === '新增 MCP 缓存').length, 1)
  // Duplicate project 1 untouched, project 2 updated by ID
  assert.equal(after.state.data.projects[1].handoffs, undefined)
  assert.equal(after.state.data.projects[2].handoffs.length, 1)
  verifyStore.close()

  console.log('MCP stdio server: parity, classification, dedup, lock protection & strict write safety OK')
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
