import assert from 'node:assert/strict'
import { filterRows } from '../src/canvas/local-filter.js'
import { extractOfflineCandidates, runIncrementalSync } from '../src/canvas/incremental-sync.js'
import { localReview, reviewBatch } from '../src/canvas/review-cards.js'
import { validateProposals } from '../server/deep.mjs'
import { decisionTimeline } from '../src/canvas/project-overview.js'

// 1. Wrapper noise filtering preserves real messages
const raw = [
  '用户：# Files mentioned by the user: foo.png',
  '用户：# Response annotations:\nEach item contains...',
  '用户：<send_user_message_question_reply>{"answer":"ok"}</send_user_message_question_reply>',
  '用户：@[Quote] some injected quote',
  '用户：收到，建议先做本地 SQLite。',
  '用户：必须离线存储，原图绝不外发。',
]
const { lines } = filterRows(raw)
assert.deepEqual(lines, ['用户：收到，建议先做本地 SQLite。', '用户：必须离线存储，原图绝不外发。'])

// 2. Offline candidate extraction strips markdown noise, skips trivial prompts & classifies types
const offline = extractOfflineCandidates([
  '用户：改吧',
  '用户：实现这个功能，开始',
  '用户：读取思绪',
  '用户：***### 严禁上传任何用户原始图片***',
  '用户：确定使用纯 2D 分层画布。',
  '用户：深色模式对比度是否达标？',
  '用户：下一步需要验证异机恢复。',
  '用户：可以考虑增加浅色格纹底图。',
])
assert.equal(offline.length, 5)
assert.equal(offline[0].type, '约束')
assert.equal(offline[0].title, '严禁上传任何用户原始图片')
assert.equal(offline[1].type, '决策')
assert.equal(offline[2].type, '问题')
assert.equal(offline[3].type, '待办')
assert.equal(offline[4].type, '想法')

// 3. Normalized summary dedup merges refs without swallowing locked conflicts
const proj = {
  id: 'q98',
  name: '质量精修测试',
  topics: ['约束', '画布'],
  chats: [],
  cards: {
    lock_rule: { c: 0, type: '约束', title: '图片本地处理', summary: '原图不得离开门店设备。', state: '已确认', locked: true, refs: [] },
    inc_a: { c: 0, type: '想法', title: '离线导出 CSV 报表', summary: '支持按日导出脱敏 CSV 汇总报表，方便月底人工对账和复核。', state: '待确认', locked: false, refs: [] },
  },
  edges: [],
  codex: {},
  syncConfig: { autoOrganize: true },
}
const syncRes = await runIncrementalSync(proj, {
  codexSessions: [
    {
      id: 'sess-q98',
      title: '质量会话',
      messages: [
        { role: '用户', content: '支持按日导出脱敏 CSV 汇总报表，方便月底人工对账和复核！', at: '2026-12-21T01:00:00Z', step: 1 },
        { role: '用户', content: '支持按日导出脱敏 CSV 汇总报表，方便月底人工对账和复核。', at: '2026-12-21T01:01:00Z', step: 2 },
      ],
    },
  ],
  aiEnabled: false,
})
assert.equal(syncRes.ok, true)
assert.equal(syncRes.skippedDuplicates, 2)
assert.equal(syncRes.createdCards, 0)
assert.equal(proj.cards.inc_a.refs.length, 2)

// Conflict with locked card is preserved, never swallowed
const conflictSync = await runIncrementalSync(proj, {
  codexSessions: [
    {
      id: 'sess-conflict',
      title: '冲突会话',
      messages: [{ role: '用户', content: '必须上传原图到云端备份。', at: '2026-12-21T01:02:00Z', step: 1 }],
    },
  ],
  aiEnabled: true,
  organizeFn: async () => [
    { topic: 0, type: '约束', title: '图片本地处理', summary: '建议把模糊小票上传到云端处理。', lines: [1] },
  ],
})
assert.equal(conflictSync.createdCards, 1)
assert.equal(proj.cards.lock_rule.summary, '原图不得离开门店设备。')

// Preserve closely related records even when just one critical token changes.
const variants = ['允许导出 10 份','允许导出 11 份','不允许导出 11 份','不允许导出 11 份？']
const distinct = await runIncrementalSync(proj,{
  codexSessions:[{id:'distinct',title:'批量导出',messages:variants.map((v,i)=>({
    role:'用户',step:i+1,content:'门店试点阶段的每日对账报表由财务人员复核后，'+v
  }))}]
})
assert.equal(distinct.createdCards,variants.length)

// 4. Enhanced offline localReview detects normalized duplicates, locked conflicts and draft links
const reviewProj = {
  topics: ['约束', '画布'],
  cards: {
    locked: { c: 0, type: '约束', title: '数据范围', summary: '所有原文留在本地。', state: '已确认', locked: true },
    confirmed: { c: 1, type: '决策', title: '画布方向', summary: '默认横向分层树。', state: '已确认', locked: false },
    dupConfirmed: { c: 1, type: '决策', title: '画布方向', summary: '默认横向分层树！', state: '待确认', locked: false },
    conflictCard: { c: 0, type: '约束', title: '数据范围', summary: '允许同步全文到云端。', state: '待确认', locked: false },
    draft1: { c: 1, type: '想法', title: '键盘导航', summary: '支持方向键移动焦点。', state: '待确认', locked: false },
    draft2: { c: 1, type: '想法', title: '键盘导航', summary: '支持方向键移动焦点', state: '待确认', locked: false },
  },
  edges: [],
}
const batch = reviewBatch(reviewProj, reviewProj.topics)
const proposals = localReview(batch)
assert.doesNotThrow(() => validateProposals(proposals, batch.cards))
assert.ok(proposals.some((s) => s.action === '重复'))
assert.ok(proposals.some((s) => s.action === '冲突'))
assert.ok(proposals.some((s) => s.action === '补充'))

// 5. Decision timeline aggregates redlines, consensus, evolutions and trails
const tlProj = {
  cards: {
    r1: { title: '严禁外发', summary: '离线优先', state: '已确认', locked: true, type: '约束' },
    c1: { title: '采用纯 2D', summary: '清晰易控', state: '已确认', locked: false, type: '决策', trail: [{ title: '尝试 3D' }, { title: '改回 2D' }] },
    h1: { title: '3D 气泡', summary: '晕眩且难找', state: '已否决', locked: false, type: '想法' },
  },
  edges: [['c1', 'h1', '替代']],
}
const tl = decisionTimeline(tlProj)
assert.equal(tl.redlines.length, 1)
assert.equal(tl.confirmed.length, 1)
assert.ok(tl.evolutions.some((e) => e.kind === '替代' && e.id === 'c1' && e.peerId === 'h1'))
assert.ok(tl.evolutions.some((e) => e.kind === '试改' && e.id === 'c1'))

console.log('Quality 0.9.8 OK: wrapper noise filter, clean offline extraction, smart dedup, conflict/draft review & decision timeline')
