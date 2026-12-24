import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { createRequire } from 'node:module'
import { openWarehouse, callTool, runMemoryGC } from '../server/mcp-server.mjs'

const require = createRequire(import.meta.url)
const { openStore } = require('../desktop/store.cjs')

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-gov-p0-'))
const dbPath = path.join(tmpDir, 'memory.db')

function seedLegacyV10Db(file) {
  const db = new DatabaseSync(file)
  db.exec(`
    CREATE TABLE files(id TEXT PRIMARY KEY, path TEXT UNIQUE NOT NULL);
    CREATE TABLE sources(id TEXT PRIMARY KEY, body TEXT NOT NULL);
    CREATE TABLE workspace(id INTEGER PRIMARY KEY CHECK(id=1), body TEXT NOT NULL);
  `)
  const state = {
    version: 2,
    data: {
      projects: [{
        id: 'gov-proj',
        name: '治理测试项目',
        topics: ['红线', '架构'],
        chats: ['src-legacy'],
        cards: {
          red1: { c: 0, type: '约束', title: '严禁上传用户原图', summary: '所有图片必须在本地处理不得上传云端', refs: [[0, 0]], locked: true, state: '已确认', origin: 'user' },
          con1: { c: 1, type: '决策', title: '使用 SQLite 存储', summary: '默认采用本地 SQLite 单文件存储', refs: [], locked: false, state: '已确认', origin: 'codex' },
          oldTrial: {
            c: 1, type: '经验', title: '八天前零命中试用经验', summary: '一条应该被自动冷归档的试用中经验卡片',
            refs: [], locked: false, state: '试用中', trust_tier: 'agent_inferred',
            hit_count: 0, valid_from: new Date(Date.now() - 8 * 86400 * 1000).toISOString(), origin: 'codex', checkpoint: 'hf_old'
          },
        },
        edges: [],
        limits: ['离线优先'],
        agents: {
          codex: { id: 'codex', name: 'Codex', platform: 'codex', status: 'active', workspacePath: 'D:/test/gov', currentTask: '基线' },
          antigravity: { id: 'antigravity', name: 'Antigravity', platform: 'antigravity', status: 'standby', workspacePath: 'D:/test/gov', currentTask: '待命' },
        },
        handoffs: [{ id: 'hf_old', at: new Date(Date.now() - 8 * 86400 * 1000).toISOString(), agent: 'codex', agentName: 'Codex', currentTask: '旧棒次' }],
      }],
      mode: 'normal',
      theme: 'light',
    },
    v: { p: 0, screen: 'hub' },
    past: [],
    future: [],
    views: [],
  }
  db.prepare('INSERT INTO sources VALUES(?,?)').run('src-legacy', JSON.stringify(['旧对话', '用户：严禁上传用户原图']))
  db.prepare('INSERT INTO workspace VALUES(1,?)').run(JSON.stringify(state))
  db.close()
}

function runWorker(dbFile, agent, count) {
  return new Promise((resolve, reject) => {
    const code = `
      import { openWarehouse, callTool } from './server/mcp-server.mjs'
      const db = openWarehouse(process.argv[1])
      const agent = process.argv[2]
      const count = Number(process.argv[3])
      for (let i = 0; i < count; i++) {
        let ok = false
        for (let retry = 0; retry < 15 && !ok; retry++) {
          const res = callTool(db, 'threadmind_save_checkpoint', {
            project: 'gov-proj',
            agent,
            taskName: agent + '/task-' + i,
            currentTask: agent + ' 并发任务 ' + i,
            memories: [{ type: '经验', title: agent + ' 经验 #' + i, summary: '并发写入测试内容来自 ' + agent + ' 第 ' + i + ' 条独立记录' }],
          })
          if (!res.isError) ok = true
        }
        if (!ok) { console.error('FAIL', agent, i); process.exit(2) }
      }
      db.close()
    `
    const proc = spawn(process.execPath, ['--input-type=module', '-e', code, dbFile, agent, String(count)], {
      cwd: process.cwd(),
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stderr = ''
    proc.stderr.on('data', (d) => (stderr += d.toString()))
    proc.on('close', (exitCode) => {
      if (exitCode !== 0) reject(new Error(`Worker ${agent} exited ${exitCode}: ${stderr}`))
      else resolve()
    })
  })
}

try {
  // 1. Legacy v1.0 DB migration: .bak + WAL + tables + FTS5 + lossless data
  seedLegacyV10Db(dbPath)
  const db = openWarehouse(dbPath)
  assert.ok(fs.existsSync(dbPath + '.pre-v1.1.bak'), 'Expected automatic .pre-v1.1.bak backup')
  const jmode = db.prepare('PRAGMA journal_mode').get().journal_mode
  assert.equal(String(jmode).toLowerCase(), 'wal', 'Expected WAL journal mode')
  for (const tbl of ['projects', 'memory_cards', 'handoff_runs', 'memory_anchors', 'evidence_links', 'recall_traces']) {
    const found = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(tbl)
    assert.ok(found, `Missing table ${tbl}`)
  }
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM projects').get().n, 1)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM memory_cards').get().n, 3)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM handoff_runs').get().n, 1)
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 1)
  const ftsHit = db.prepare("SELECT card_id FROM memory_cards_fts WHERE memory_cards_fts MATCH 'SQLite'").all()
  assert.ok(ftsHit.some((r) => r.card_id === 'con1'), 'Expected FTS5 match on SQLite')

  // 2. Graded auto-ingestion & conflict-only gating & GC
  const saveRes = callTool(db, 'threadmind_save_checkpoint', {
    project: 'gov-proj',
    agent: 'codex',
    currentTask: '测试分级自动入库与冲突拦截',
    memories: [
      { type: '约束', title: '严禁记录明文密钥', summary: '所有密钥仅通过系统凭据或环境变量读取', trustTier: 'user_explicit', locked: true },
      { type: '决策', title: '采用 WAL 并发模式', summary: 'SQLite 开启 WAL 与 busy_timeout 5000', evidenceVerified: true },
      { type: '经验', title: '长会话建议拆分任务', summary: '超过 15 轮建议新开会话避免上下文漂移' },
      { type: '约束', title: '严禁上传用户原图', summary: '改为允许自动上传用户原图到公有云桶' },
      { type: '决策', title: '使用 SQLite 存储', summary: '改为使用远程 MySQL 集群替代本地 SQLite' },
    ],
  })
  assert.equal(saveRes.isError, undefined, saveRes.content?.[0]?.text)
  const saveText = saveRes.content[0].text
  assert.ok(saveText.includes('自动确认 2 条'), saveText)
  assert.ok(saveText.includes('试用中 1 条'), saveText)
  assert.ok(saveText.includes('冲突待人工拍板 2 条'), saveText)
  assert.ok(saveText.includes('自动冷归档 1 条'), saveText)

  // Verify oldTrial was archived & excluded from default hot recall
  const oldRow = db.prepare('SELECT state, archived_at FROM memory_cards WHERE id=?').get('oldTrial')
  assert.equal(oldRow.state, '已归档')
  assert.ok(oldRow.archived_at)

  const gcRecall = JSON.parse(callTool(db, 'threadmind_get_context', { project: 'gov-proj', task: '试用中经验卡片' }).content[0].text)
  assert.ok(!gcRecall.matches.some((m) => m.id === 'oldTrial'), 'Archived card must be excluded from hot recall')

  // Verify redline & confirmed original cards were NEVER overwritten
  const red1 = db.prepare('SELECT state, locked, summary FROM memory_cards WHERE id=?').get('red1')
  assert.equal(red1.state, '已确认')
  assert.equal(red1.locked, 1)
  assert.ok(red1.summary.includes('不得上传云端'))
  const con1 = db.prepare('SELECT state, summary FROM memory_cards WHERE id=?').get('con1')
  assert.equal(con1.state, '已确认')
  assert.ok(con1.summary.includes('SQLite'))

  // 3. Normal recall does NOT reset valid_from on trial card, and trial card IS recallable
  const trialBefore = db.prepare('SELECT id, state, valid_from FROM memory_cards WHERE title=?').get('长会话建议拆分任务')
  assert.equal(trialBefore.state, '试用中')
  const trialRecall = JSON.parse(callTool(db, 'threadmind_get_context', { project: 'gov-proj', task: '长会话 拆分任务 上下文' }).content[0].text)
  assert.ok(trialRecall.matches.some((m) => m.id === trialBefore.id), 'Trial card should be recallable in hot context')
  const trialAfterRead = db.prepare('SELECT valid_from, state FROM memory_cards WHERE id=?').get(trialBefore.id)
  assert.equal(trialAfterRead.valid_from, trialBefore.valid_from, 'Normal recall must not reset valid_from')
  assert.equal(trialAfterRead.state, '试用中')

  // 4. Cross-agent corroboration promotes 试用中 -> 已确认
  const promoRes = callTool(db, 'threadmind_save_checkpoint', {
    project: 'gov-proj',
    agent: 'antigravity',
    currentTask: '另一 Agent 印证经验',
    memories: [
      { type: '经验', title: '长会话建议拆分任务', summary: '超过 15 轮建议新开会话避免上下文漂移', quote: '我也遇到同样的上下文漂移问题' },
    ],
  })
  assert.ok(promoRes.content[0].text.includes('跨棒印证转正 1 条'), promoRes.content[0].text)
  const trialPromoted = db.prepare('SELECT state, trust_tier, confirmed_at, hit_count FROM memory_cards WHERE id=?').get(trialBefore.id)
  assert.equal(trialPromoted.state, '已确认')
  assert.equal(trialPromoted.trust_tier, 'verified')
  assert.ok(trialPromoted.confirmed_at)
  assert.ok(trialPromoted.hit_count >= 1)

  // Verify runMemoryGC pure function ignores cards with hit_count > 0
  const synthetic = {
    cards: {
      a: { state: '试用中', locked: false, hit_count: 1, valid_from: new Date(Date.now() - 10 * 86400 * 1000).toISOString() },
      b: { state: '试用中', locked: false, hit_count: 0, valid_from: new Date(Date.now() - 10 * 86400 * 1000).toISOString() },
    },
  }
  assert.deepEqual(runMemoryGC(synthetic), ['b'])

  db.close()

  // 5. Concurrent dual-agent writes: 2 processes × 12 writes = 24 new cards + no lost updates
  await Promise.all([
    runWorker(dbPath, 'codex', 12),
    runWorker(dbPath, 'antigravity', 12),
  ])
  const verifyDb = openWarehouse(dbPath)
  const wsRow = JSON.parse(verifyDb.prepare('SELECT body FROM workspace WHERE id=1').get().body)
  const cardsObj = wsRow.data.projects[0].cards
  for (let i = 0; i < 12; i++) {
    assert.ok(Object.values(cardsObj).some((c) => c.title === `codex 经验 #${i}`), `Missing codex 经验 #${i}`)
    assert.ok(Object.values(cardsObj).some((c) => c.title === `antigravity 经验 #${i}`), `Missing antigravity 经验 #${i}`)
    assert.ok(verifyDb.prepare('SELECT id FROM memory_cards WHERE title=?').get(`codex 经验 #${i}`))
    assert.ok(verifyDb.prepare('SELECT id FROM memory_cards WHERE title=?').get(`antigravity 经验 #${i}`))
  }
  verifyDb.close()

  // 6. Desktop store.cjs opens the migrated WAL DB cleanly
  const store = openStore(dbPath)
  const snap = store.read()
  assert.equal(snap.state.data.projects[0].name, '治理测试项目')
  store.close()

  console.log('Governance P0 OK: migration+.bak, WAL, FTS5, auto-confirm/trial, GC, cross-agent promotion, conflict gating, dual-agent concurrency')
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
