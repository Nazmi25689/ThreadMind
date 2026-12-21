import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { performance } from 'node:perf_hooks'
import { classifyCards } from '../src/canvas/memory.js'
import { reviewBatch } from '../src/canvas/review-cards.js'
import { projectPaths, branchRelations } from '../src/canvas/project-overview.js'
import { buildTree, arrangeTree } from '../src/canvas/tree-layout.js'
import { runIncrementalSync } from '../src/canvas/incremental-sync.js'
import { auditMemory, semanticCacheStats, clearSemanticCache } from '../server/mcp-server.mjs'

const require = createRequire(import.meta.url)
const { openStore } = require('../desktop/store.cjs')
const { saveBackup, readBackup, restoreBackup } = require('../desktop/backup.cjs')

// 1. Large project performance & stability (1,200 cards, 50 chats, 800 edges)
const topics = ['产品定位', '记忆画布', '同步接入', '模型用量', '比赛材料', '开发验证']
const chats = Array.from({ length: 50 }, (_, i) => [
  `会话 ${i + 1}`,
  `用户：关于${topics[i % topics.length]}的核心决定 ${i}`,
  `AI：已记录第 ${i} 段讨论。`,
])
const cards = {}
for (let i = 0; i < 1200; i++) {
  const state = i % 10 === 0 ? '已确认' : i % 15 === 0 ? '已否决' : '待确认'
  cards[`c_${i}`] = {
    c: i % topics.length,
    type: i % 5 === 0 ? '约束' : i % 3 === 0 ? '决策' : '想法',
    title: `${topics[i % topics.length]} 条目 ${i}`,
    summary: `这是用于大规模性能基准的记忆摘要内容，编号 ${i}。`,
    refs: [[i % chats.length, 0]],
    state,
    locked: i % 50 === 0 && state === '已确认',
    origin: i % 2 === 0 ? 'codex' : 'antigravity',
    sourceSession: `会话 ${(i % 50) + 1}`,
  }
}
const edges = Array.from({ length: 800 }, (_, i) => [
  `c_${i}`,
  `c_${(i + 7) % 1200}`,
  i % 12 === 0 ? '冲突' : i % 9 === 0 ? '替代' : '相关',
])
const largeProject = {
  id: 'perf-large',
  name: '大规模性能测试项目',
  topics,
  chats,
  cards,
  edges,
  pos: {},
  limits: [],
  codex: {},
  antigravity: {},
}

const timed = (label, fn) => {
  const t0 = performance.now()
  const res = fn()
  const ms = performance.now() - t0
  assert.ok(ms < 1000, `${label} took too long: ${ms.toFixed(1)}ms`)
  return res
}

const buckets = timed('classifyCards', () => classifyCards(largeProject.cards))
assert.equal(buckets.source.length, 0)
const audit = timed('auditMemory', () => auditMemory(largeProject))
assert.equal(audit.total, 1200)
const batch = timed('reviewBatch', () => reviewBatch(largeProject, topics))
assert.ok(batch.cards.length > 0 && batch.cards.length <= 24)
const groups = topics.map((_, i) => Object.keys(cards).filter((k) => cards[k].c === i))
const paths = timed('projectPaths', () => projectPaths(cards, groups))
assert.ok(paths.size > 0)
const tree = timed('buildTree', () => buildTree(topics, groups, cards, edges, paths))
timed('arrangeTree', () => {
  for (const n of tree.all.values()) {
    n.w = 180
    n.h = 64
  }
  arrangeTree(tree.root, true, 32, 48, 720)
})
const firstBranch = tree.root.children.find((n) => n.children.length)?.children[0]
timed('branchRelations', () => branchRelations(firstBranch, tree, largeProject))
const tSync0 = performance.now()
const syncRes = await runIncrementalSync(largeProject)
assert.ok(performance.now() - tSync0 < 1000)
assert.equal(syncRes.ok, true)

// 2. Semantic cache stats & safe cleanup
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-stab-097-'))
try {
  const cacheDir = path.join(tmpDir, 'semantic-cache')
  fs.mkdirSync(cacheDir, { recursive: true })
  const vecA = path.join(cacheDir, 'a.vec')
  const tmpB = path.join(cacheDir, 'b.vec.123.tmp')
  const keepNote = path.join(cacheDir, 'keep.txt')
  const fakeDb = path.join(tmpDir, 'memory.db')
  fs.writeFileSync(vecA, Buffer.alloc(4128, 1))
  fs.writeFileSync(tmpB, Buffer.alloc(256, 2))
  fs.writeFileSync(keepNote, 'untouched')
  fs.writeFileSync(fakeDb, 'db-content-intact')

  const before = semanticCacheStats(tmpDir)
  assert.deepEqual(before, { fileCount: 2, totalBytes: 4128 + 256 })
  const cleared = clearSemanticCache(tmpDir)
  assert.equal(cleared.ok, true)
  assert.equal(cleared.removedCount, 2)
  assert.equal(cleared.freedBytes, 4128 + 256)
  assert.deepEqual(semanticCacheStats(tmpDir), { fileCount: 0, totalBytes: 0 })
  assert.equal(fs.readFileSync(fakeDb, 'utf8'), 'db-content-intact')
  assert.equal(fs.readFileSync(keepNote, 'utf8'), 'untouched')

  // 3. Upgrade / rollback / backup restore safety
  const dbPath = path.join(tmpDir, 'upgrade.db')
  const backupFile = path.join(tmpDir, 'snapshot.tmbackup')
  const backupsDir = path.join(tmpDir, 'backups')
  const store = openStore(dbPath)
  try {
    const initialState = {
      version: 2,
      v: { p: 0 },
      past: [],
      future: [],
      milestones: [],
      data: {
        projects: [
          {
            id: 'p1',
            name: '升级回退演练',
            topics: ['默认'],
            chats: ['s1'],
            cards: { k1: { c: 0, type: '决策', title: '保留本地', summary: '不上传', state: '已确认', locked: true, refs: [[0, 0]] } },
            edges: [],
            syncConfig: { enabled: true, intervalSec: 60 },
          },
        ],
      },
    }
    const fp1 = store.write({ state: initialState, sources: [['s1', ['需求', '用户：必须保留在本地。']]] })
    saveBackup(backupFile, store.read())

    const mutated = structuredClone(initialState)
    mutated.data.projects[0].cards.k2 = { c: 0, type: '想法', title: '新版临时改动', summary: '可回退', state: '待确认', refs: [] }
    const fp2 = store.write({ state: mutated, sources: [] }, fp1)

    const loaded = readBackup(backupFile)
    const { rollback, fingerprint } = restoreBackup(store, loaded, fp2, backupsDir)
    assert.ok(fs.existsSync(rollback))
    assert.notEqual(fingerprint, fp2)
    const after = store.read()
    assert.equal(after.state.data.projects[0].cards.k2, undefined)
    assert.equal(after.state.data.projects[0].cards.k1.locked, true)
    assert.equal(after.state.data.projects[0].syncConfig.enabled, false)
  } finally {
    store.close()
  }

  console.log('Stability 0.9.7 OK: 1200-card perf (<1s), safe semantic cache cleanup, backup/rollback recovery')
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
