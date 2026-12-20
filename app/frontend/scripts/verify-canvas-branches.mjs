import assert from 'node:assert/strict'
import { blankProject } from '../src/canvas/agent-import.js'
import { branchProgress, branchSources, discoverBranches, applyBranchProposals } from '../src/canvas/canvas-branches.js'

const p = blankProject('盐城画布演练', 'p-branch')
p.topics = ['产品开发', '比赛材料']
p.chats = [
  ['Codex · 记忆画布讨论', '用户：需要支持跨对话子分支', 'AI：保留多来源和独立进度'],
  ['Antigravity · 同步核查', '用户：记忆画布要自动刷新', 'AI：已通过监听推送实现'],
]
p.agents.codex = {
  id: 'codex',
  name: 'Codex',
  platform: 'codex',
  status: 'active',
  primaryTask: '产品开发',
  currentTask: '推进画布',
  tasks: [
    { taskName: '产品开发/记忆画布', currentTask: '跨对话发现子分支' },
    { taskName: '产品开发/模型接入', currentTask: '凭据隔离' },
  ],
}
p.cards = {
  c1: { c: 0, type: '决策', title: '记忆画布保留多来源', summary: '记忆画布卡片保留多段对话出处', refs: [[0, 0]], origin: 'codex', state: '已完成', locked: false },
  c2: { c: 0, type: '进展', title: '记忆画布自动刷新', summary: 'Antigravity 接手记忆画布实时推送', refs: [[1, 0]], origin: 'antigravity', state: '待确认', locked: false },
  c3: { c: 0, type: '约束', title: '记忆画布严禁乱改锁定卡', summary: '锁定红线必须保留原样', refs: [[0, 1]], origin: 'codex', state: '已确认', locked: true },
  c4: { c: 0, type: '决策', title: '模型接入支持记住密钥', summary: 'Windows 凭据管理器隔离保存', refs: [[0, 0]], origin: 'codex', state: '已确认', locked: false },
  c5: { c: 0, type: '想法', title: '放弃旧 3D 方案', summary: '旋转遮挡文字', refs: [], origin: 'codex', state: '已否决', locked: false },
  src1: { c: 0, type: '会话', title: 'Codex 会话入口', summary: '仅作来源', refs: [[0, 0]], origin: 'codex' },
}

const prog = branchProgress([p.cards.c1, p.cards.c2, p.cards.c3])
assert.deepEqual(prog, { total: 3, activeTotal: 3, done: 1, confirmed: 1, pending: 1, locked: 1, history: 0, percent: 67 })

const src = branchSources(p, [p.cards.c1, p.cards.c2])
assert.equal(src.crossSession, true)
assert.equal(src.crossAgent, true)
assert.deepEqual(src.origins.sort(), ['antigravity', 'codex'])
assert.equal(src.refCount, 2)

const res = discoverBranches(p)
assert.equal(res.totalCards, 5) // excludes source-only card
const devTopic = res.topics.find((t) => t.topicName === '产品开发')
assert.ok(devTopic)
const canvasSub = devTopic.subBranches.find((b) => b.name === '记忆画布')
assert.ok(canvasSub)
assert.equal(canvasSub.sources.crossAgent, true)
assert.equal(canvasSub.sources.crossSession, true)
assert.equal(canvasSub.progress.done, 1)
assert.equal(canvasSub.progress.pending, 1)
assert.equal(canvasSub.progress.locked, 1)
const modelSub = devTopic.subBranches.find((b) => b.name === '模型接入')
assert.ok(modelSub)
assert.equal(modelSub.progress.percent, 100)

// Proposals must NOT include locked card c3
assert.ok(!res.proposals.some((pr) => pr.cardId === 'c3'))
assert.ok(res.proposals.some((pr) => pr.cardId === 'c1' && pr.suggestedBranch === '记忆画布'))
assert.ok(res.proposals.some((pr) => pr.cardId === 'c4' && pr.suggestedBranch === '模型接入'))

// applyBranchProposals preserves locked card, refs, and state
const applied = applyBranchProposals(p, [
  ...res.proposals,
  { cardId: 'c3', suggestedBranch: '强行修改' },
])
assert.equal(applied.skippedLocked, 1)
assert.equal(applied.cards.c3.branch, undefined)
assert.equal(applied.cards.c3.locked, true)
assert.equal(applied.cards.c1.branch, '记忆画布')
assert.deepEqual(applied.cards.c1.refs, [[0, 0]])
assert.equal(applied.cards.c2.branch, '记忆画布')
assert.equal(applied.cards.c4.branch, '模型接入')

console.log('Canvas branches: discovery, multi-source, independent progress, locked protection & apply OK')
