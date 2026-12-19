import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'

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
              c3: { c: 1, type: '决定', title: '纯 2D 画布', summary: '不采用 3D 空间', refs: [], locked: false },
            },
            edges: [],
            limits: ['单人 24 天交付'],
            agents: {
              codex: { id: 'codex', name: 'Codex', platform: 'codex', status: 'active', workspacePath: 'D:/test/repo', currentTask: '完成底座' },
              antigravity: { id: 'antigravity', name: 'Antigravity', platform: 'antigravity', status: 'standby', workspacePath: 'D:/test/opc', currentTask: '待命' },
            },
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
  send({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'threadmind_save_checkpoint', arguments: { agent: 'antigravity', status: 'active', stage: '0.4.5', workspacePath: 'D:/test/opc-new', currentTask: '已通过 MCP 接手', completed: ['拆分全局 MCP 入口'], changedFiles: ['src/canvas/shell.html', 'server/mcp-server.mjs'], pitfalls: ['z-index 重叠已修复'], verified: ['verify-mcp 通过'], nextSteps: ['请 Codex 复核'] } } })
  send({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'threadmind_propose_memory', arguments: { agent: 'antigravity', title: '严禁上传原图', summary: '试图覆盖锁定项' } } })
  send({ jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'threadmind_propose_memory', arguments: { agent: 'antigravity', topic: '架构', type: '想法', title: '新增 MCP 缓存', summary: '加速读取', quote: '“加一层本地缓存更快。”' } } })
  send({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'threadmind_get_handoff', arguments: {} } })
  proc.stdin.end()

  await new Promise((resolve) => proc.on('close', resolve))
  assert.equal(responses.length, 9)
  assert.equal(responses[1].result.tools.length, 5)
  assert.ok(responses[3].result.content[0].text.includes('严禁上传原图'))
  assert.ok(responses[3].result.content[0].text.includes('纯 2D 画布'))
  assert.ok(responses[4].result.content[0].text.includes('quote'))
  assert.equal(responses[6].result.isError, true) // Locked card protected!
  assert.ok(responses[7].result.content[0].text.includes('待核对'))
  const richHandoff = responses[8].result.content[0].text
  assert.ok(richHandoff.includes('0.4.5'))
  assert.ok(richHandoff.includes('src/canvas/shell.html'))
  assert.ok(richHandoff.includes('z-index 重叠已修复'))
  assert.ok(richHandoff.includes('请 Codex 复核'))

  const verifyStore = openStore(dbPath)
  const after = verifyStore.read()
  assert.equal(after.state.data.projects[0].agents.antigravity.status, 'active')
  assert.equal(after.state.data.projects[0].agents.antigravity.workspacePath, 'D:/test/opc-new')
  assert.equal(after.state.data.projects[0].handoffs.length, 1)
  verifyStore.close()

  console.log('MCP stdio server: 5 tools, rich handoff timeline, default cards, evidence search, checkpoint & lock protection OK')
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
