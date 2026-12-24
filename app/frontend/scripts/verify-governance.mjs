import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { createRequire } from 'node:module'
import { openWarehouse, callTool, runMemoryGC, scanProjectAnchors } from '../server/mcp-server.mjs'
import { markStaleCardsByHash } from '../src/canvas/project-sync.js'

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
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 2)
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

  // 7. P1-1: Code file SHA256 anchoring + single-pass stale scanner + hook warning + markStaleCardsByHash
  const anchorDir = path.join(tmpDir, 'repo')
  fs.mkdirSync(anchorDir, { recursive: true })
  const demoFile = path.join(anchorDir, 'demo.js')
  const demoV1 = 'export const answer = 42;\n'
  fs.writeFileSync(demoFile, demoV1, 'utf8')
  const expectedSha1 = crypto.createHash('sha256').update(Buffer.from(demoV1, 'utf8')).digest('hex')

  const p1Db = openWarehouse(dbPath)
  const anchorSave = callTool(p1Db, 'threadmind_save_checkpoint', {
    project: 'gov-proj',
    agent: 'codex',
    workspacePath: anchorDir,
    currentTask: '锚定 demo.js 决定',
    changedFiles: ['demo.js（初始常量）'],
    verified: ['unit'],
    memories: [
      { type: '决策', title: 'demo 答案常量设计', summary: 'demo.js 暴露 answer=42 作为基准输出' },
    ],
  })
  assert.equal(anchorSave.isError, undefined, anchorSave.content?.[0]?.text)
  assert.ok(anchorSave.content[0].text.includes('绑定文件锚点 1 处'), anchorSave.content[0].text)
  const anchorRow = p1Db.prepare('SELECT card_id, file_path, sha256 FROM memory_anchors WHERE file_path=?').get(path.resolve(demoFile))
  assert.ok(anchorRow, 'Expected memory_anchors row for demo.js')
  assert.equal(anchorRow.sha256, expectedSha1)

  // Modify demo.js on disk -> scan marks card stale & excludes from default hot recall
  fs.writeFileSync(demoFile, 'export const answer = 99;\n', 'utf8')
  const wsForScan = JSON.parse(p1Db.prepare('SELECT body FROM workspace WHERE id=1').get().body)
  const scanRes = scanProjectAnchors(p1Db, wsForScan.data.projects[0], { state: wsForScan, persist: true })
  assert.equal(scanRes.scannedFiles, 1)
  assert.ok(scanRes.staledIds.includes(anchorRow.card_id))
  const staleCardRow = p1Db.prepare('SELECT state, stale FROM memory_cards WHERE id=?').get(anchorRow.card_id)
  assert.equal(staleCardRow.stale, 1)
  assert.equal(staleCardRow.state, '待复核')

  const hotCtx = JSON.parse(callTool(p1Db, 'threadmind_get_context', { project: 'gov-proj', task: 'demo answer 常量' }).content[0].text)
  assert.ok(!hotCtx.matches.some((m) => m.id === anchorRow.card_id), 'Stale card must be filtered from default hot recall')
  assert.ok(hotCtx.staleFilteredCount >= 1)
  const staleCtx = JSON.parse(callTool(p1Db, 'threadmind_get_context', { project: 'gov-proj', task: 'demo answer 常量', includeStale: true }).content[0].text)
  assert.ok(staleCtx.matches.some((m) => m.id === anchorRow.card_id), 'Stale card should appear when includeStale=true')

  // Regression: scanProjectAnchors must re-read latest workspace inside BEGIN IMMEDIATE and never overwrite concurrent writes
  const demo2File = path.join(anchorDir, 'demo2.js')
  fs.writeFileSync(demo2File, 'export const v = 1;\n', 'utf8')
  callTool(p1Db, 'threadmind_save_checkpoint', {
    project: 'gov-proj',
    agent: 'codex',
    workspacePath: anchorDir,
    currentTask: '锚定 demo2.js',
    changedFiles: ['demo2.js（初始）'],
    memories: [{ type: '决策', title: 'demo2 初始常量设计', summary: 'demo2.js 导出 v=1' }],
  })
  const demo2Anchor = p1Db.prepare('SELECT card_id FROM memory_anchors WHERE file_path=?').get(path.resolve(demo2File))
  assert.ok(demo2Anchor, 'Expected memory_anchors row for demo2.js')
  const outdatedWs = JSON.parse(p1Db.prepare('SELECT body FROM workspace WHERE id=1').get().body)
  fs.writeFileSync(demo2File, 'export const v = 2;\n', 'utf8')
  // Concurrent Agent write NOT present in outdatedWs
  callTool(p1Db, 'threadmind_save_checkpoint', {
    project: 'gov-proj',
    agent: 'antigravity',
    currentTask: '并发写入测试',
    memories: [{ type: '经验', title: '并发写入不可被Hook覆盖', summary: '确保过期扫描在写事务内重读最新 workspace 不会丢失并发记录' }],
  })
  const staleRaceScan = scanProjectAnchors(p1Db, outdatedWs.data.projects[0], { state: outdatedWs, persist: true })
  assert.ok(staleRaceScan.staledIds.includes(demo2Anchor.card_id), 'Expected demo2 card marked stale')
  const demo2DbRow = p1Db.prepare('SELECT state, stale FROM memory_cards WHERE id=?').get(demo2Anchor.card_id)
  assert.equal(demo2DbRow.stale, 1)
  assert.equal(demo2DbRow.state, '待复核')
  const freshAfterRace = JSON.parse(p1Db.prepare('SELECT body FROM workspace WHERE id=1').get().body)
  const freshCardsAfterRace = freshAfterRace.data.projects[0].cards
  assert.equal(freshCardsAfterRace[demo2Anchor.card_id].stale, true)
  assert.equal(freshCardsAfterRace[demo2Anchor.card_id].state, '待复核')
  assert.ok(Object.values(freshCardsAfterRace).some((c) => c.title === '并发写入不可被Hook覆盖'), 'Outdated snapshot overwrote concurrent write in workspace!')
  assert.ok(p1Db.prepare('SELECT id FROM memory_cards WHERE title=?').get('并发写入不可被Hook覆盖'), 'Concurrent write missing in memory_cards!')

  // Verify pure frontend markStaleCardsByHash helper
  const frontProj = {
    cards: {
      x1: { state: '已确认', locked: false, anchors: [{ filePath: demoFile, sha256: expectedSha1 }] },
    },
  }
  const frontScan = markStaleCardsByHash(frontProj, { [demoFile]: 'deadbeef' })
  assert.equal(frontScan.changed, true)
  assert.deepEqual(frontScan.staledIds, ['x1'])
  assert.equal(frontProj.cards.x1.stale, true)
  assert.equal(frontProj.cards.x1.state, '待复核')

  // Verify session-start hook outputs stale warning
  const hookOut = await new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, ['server/threadmind-hook.mjs', 'session-start', '--host', 'antigravity'], {
      cwd: process.cwd(),
      env: { ...process.env, THREADMIND_DB: dbPath },
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    let out = ''
    proc.stdout.on('data', (d) => (out += d.toString()))
    proc.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error('hook exit ' + code))))
    proc.stdin.end(JSON.stringify({ workspacePaths: [anchorDir] }))
  })
  assert.ok(hookOut.includes('待复核 (stale)'), 'Expected stale warning in session-start hook briefing: ' + hookOut)

  // 8. P1-2: Staging branches isolation, verified merge & failed merge pitfall distillation
  callTool(p1Db, 'threadmind_save_checkpoint', {
    project: 'gov-proj',
    agent: 'codex',
    branch_id: 'feat-a',
    currentTask: '并行分支 A 试验',
    memories: [
      { type: '决策', title: '分支A缓存策略', summary: '在 feat-a 分支验证轻量内存 LRU 缓存方案' },
    ],
  })
  callTool(p1Db, 'threadmind_save_checkpoint', {
    project: 'gov-proj',
    agent: 'antigravity',
    branch_id: 'feat-b',
    currentTask: '并行分支 B 试验（后续失败）',
    memories: [
      { type: '决策', title: '分支B激进重写', summary: '在 feat-b 分支尝试完全重写解析器' },
      { type: '经验', title: '正则回溯卡死', summary: '嵌套量词正则在长日志上导致 CPU 100%' },
    ],
  })

  // Main does NOT see feat-a or feat-b; feat-a sees main + feat-a but NOT feat-b
  const mainCtx = JSON.parse(callTool(p1Db, 'threadmind_get_context', { project: 'gov-proj', task: '分支A缓存策略 分支B激进重写 正则回溯卡死' }).content[0].text)
  assert.ok(!mainCtx.matches.some((m) => m.title.includes('分支A缓存策略')))
  assert.ok(!mainCtx.matches.some((m) => m.title.includes('分支B激进重写')))
  assert.ok(!mainCtx.matches.some((m) => m.title.includes('正则回溯卡死')))

  const featACtx = JSON.parse(callTool(p1Db, 'threadmind_get_context', { project: 'gov-proj', branch_id: 'feat-a', task: '分支A缓存策略 分支B激进重写' }).content[0].text)
  assert.ok(featACtx.matches.some((m) => m.title.includes('分支A缓存策略')))
  assert.ok(!featACtx.matches.some((m) => m.title.includes('分支B激进重写')))

  // Merge feat-a (verified) -> promoted to main
  const mergeA = JSON.parse(callTool(p1Db, 'merge_branch', { project: 'gov-proj', sourceBranch: 'feat-a', outcome: 'verified' }).content[0].text)
  assert.equal(mergeA.mergedIds.length, 1)
  const mainAfterA = JSON.parse(callTool(p1Db, 'threadmind_get_context', { project: 'gov-proj', task: '分支A缓存策略' }).content[0].text)
  assert.ok(mainAfterA.matches.some((m) => m.title.includes('分支A缓存策略')))

  // Merge feat-b (failed) -> only pitfall enters main, decision is archived
  const mergeB = JSON.parse(callTool(p1Db, 'merge_branch', { project: 'gov-proj', sourceBranch: 'feat-b', outcome: 'failed' }).content[0].text)
  assert.equal(mergeB.pitfallIds.length, 1)
  assert.equal(mergeB.discardedIds.length, 1)
  const mainAfterB = JSON.parse(callTool(p1Db, 'threadmind_get_context', { project: 'gov-proj', task: '分支B激进重写 正则回溯卡死' }).content[0].text)
  assert.ok(mainAfterB.matches.some((m) => m.title.includes('[避坑] 正则回溯卡死')))
  assert.ok(!mainAfterB.matches.some((m) => m.title.includes('分支B激进重写')))
  const discardedRow = p1Db.prepare('SELECT state FROM memory_cards WHERE title=?').get('分支B激进重写')
  assert.equal(discardedRow.state, '已归档')

  // Inline mergeBranch via threadmind_save_checkpoint (real Agent entry)
  callTool(p1Db, 'threadmind_save_checkpoint', {
    project: 'gov-proj',
    agent: 'codex',
    branch_id: 'feat-c',
    currentTask: '并行分支 C 试验',
    memories: [{ type: '决策', title: '分支C内联合并策略', summary: '通过 save_checkpoint 参数直接合并 feat-c 分支' }],
  })
  const inlineMergeRes = callTool(p1Db, 'threadmind_save_checkpoint', {
    project: 'gov-proj',
    agent: 'codex',
    currentTask: '完成并内联合并分支 C',
    mergeBranch: { sourceBranch: 'feat-c', outcome: 'verified' },
  })
  assert.equal(inlineMergeRes.isError, undefined, inlineMergeRes.content?.[0]?.text)
  assert.ok(inlineMergeRes.content[0].text.includes('已合并分支 feat-c'), inlineMergeRes.content[0].text)
  const mainAfterC = JSON.parse(callTool(p1Db, 'threadmind_get_context', { project: 'gov-proj', task: '分支C内联合并策略' }).content[0].text)
  assert.ok(mainAfterC.matches.some((m) => m.title.includes('分支C内联合并策略')))

  p1Db.close()

  // 9. P2: recall_traces ledger + store.governanceStats + real before/after benchmark
  const p2Db = openWarehouse(dbPath)
  const handoffText = callTool(p2Db, 'threadmind_get_handoff', { project: 'gov-proj' }).content[0].text
  const ctxRes = JSON.parse(callTool(p2Db, 'threadmind_get_context', { project: 'gov-proj', task: 'demo answer 常量' }).content[0].text)
  const traceCount = p2Db.prepare('SELECT COUNT(*) AS n FROM recall_traces WHERE project_id=?').get('gov-proj').n
  assert.ok(traceCount >= 2, 'Expected recall_traces rows for handoff & context')
  const staleTrace = p2Db.prepare('SELECT injected_tokens, filtered_count, saved_tokens FROM recall_traces WHERE project_id=? AND tool_name=? ORDER BY id DESC LIMIT 1').get('gov-proj', 'threadmind_get_context')
  assert.ok(staleTrace.injected_tokens > 0)
  assert.ok(staleTrace.filtered_count >= 1, 'Expected filtered_count >= 1 for stale/archived cards')
  assert.ok(staleTrace.saved_tokens >= 0)
  p2Db.close()

  const p2Store = openStore(dbPath)
  const aggStats = p2Store.governanceStats('gov-proj')
  assert.ok(aggStats.calls >= 2)
  assert.ok(aggStats.injectedTokens > 0)
  assert.ok(aggStats.filteredCount >= 1)
  const wsFull = p2Store.read().state.data.projects[0]
  p2Store.close()

  const estTok = (s) => {
    const str = String(s || '')
    let ascii = 0
    for (let i = 0; i < str.length; i++) if (str.charCodeAt(i) < 128) ascii++
    return Math.max(0, Math.ceil(ascii / 3 + (str.length - ascii) * 0.85))
  }
  const allCardsList = Object.values(wsFull.cards || {})
  const beforeTokens = allCardsList.reduce((acc, c) => acc + estTok(`${c.title || ''} ${c.summary || ''}`), 0) + (wsFull.handoffs?.length || 0) * 120
  const afterTokens = staleTrace.injected_tokens
  const staleIntercepted = allCardsList.filter((c) => c.stale === true || c.state === '待复核').length
  const archivedFiltered = allCardsList.filter((c) => c.state === '已归档').length
  const manualBefore = allCardsList.length
  const manualAfter = allCardsList.filter((c) => c.needsReview === true).length
  const bench = {
    totalCards: allCardsList.length,
    beforeTokens,
    afterTokens,
    tokenSavedPct: Number((100 * (1 - afterTokens / Math.max(1, beforeTokens))).toFixed(1)),
    staleIntercepted,
    archivedFiltered,
    manualBefore,
    manualAfter,
    manualReducedPct: Number((100 * (1 - manualAfter / Math.max(1, manualBefore))).toFixed(1)),
    handoffLen: handoffText.length,
    ctxMatches: ctxRes.matches.length,
  }
  console.log('[BENCHMARK]', JSON.stringify(bench))
  console.log('Governance P0+P1+P2 OK: migration+.bak, WAL, FTS5, auto-confirm/trial, GC, cross-agent promotion, conflict gating, dual-agent concurrency, SHA256 anchors, stale scan+hook, branch staging & merge, recall_traces & stats')
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
