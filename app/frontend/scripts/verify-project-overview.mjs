import assert from 'node:assert/strict'
import { stages, reviewGroups, projectPaths, orderBranches, branchRelations } from '../src/canvas/project-overview.js'
import { buildTree } from '../src/canvas/tree-layout.js'

// 1. stages(): latest handoff wins over newer agent sync timestamp; consecutive duplicate stages fold.
{
  const p = {
    cards: {
      c1: { title: '旧执行中卡片', type: '想法', state: '执行中' },
    },
    agents: {
      codex: {
        currentTask: '同步刷新后的旧任务',
        updatedAt: '2026-12-20T14:00:00Z',
      },
    },
    handoffs: [
      {
        at: '2026-12-20T10:00:00Z',
        taskName: '记忆画布',
        currentTask: '初版树形布局',
        completed: ['完成布局算法'],
      },
      {
        at: '2026-12-20T11:00:00Z',
        taskName: '记忆画布',
        currentTask: '补充折叠与聚焦',
        completed: ['完成折叠交互'],
      },
      {
        at: '2026-12-20T13:30:00Z',
        taskName: '阶段盘与问答',
        currentTask: '最新交接进展',
        completed: ['完成直接对话问答'],
        nextSteps: ['真实模型脱敏验证'],
      },
    ],
  }
  const st = stages(p)
  assert.equal(st.now, '最新交接进展')
  assert.equal(st.done, '完成直接对话问答')
  assert.equal(st.next, '真实模型脱敏验证')
  assert.equal(st.history.length, 2, 'consecutive duplicate taskName entries should collapse')
  assert.equal(st.history[0].name, '阶段盘与问答')
  assert.equal(st.history[1].name, '记忆画布')
}

// 2. reviewGroups(): 3 buckets, no dropped cards, locked conflicts sorted first.
{
  const cards = {
    lockedBase: { title: '画布采用纯二维', type: '决策', state: '已确认', locked: true },
    conflictNew: { title: '画布采用纯二维', type: '想法', state: '待确认' },
    pendingDecision: { title: '支持导出摘要', type: '决策', state: '待确认' },
    pendingIdea: { title: '增加快捷键提示', type: '想法', state: '待确认' },
    exploring: { title: '考虑引入关系筛选', type: '想法', state: '探索中' },
    legacyUntagged: { title: '旧版备注条目', type: '想法', state: '' },
    inc_auto1: { title: '自动采集的讨论记录', type: '想法', state: '待确认' },
    noiseTool: { title: '# Files mentioned foo', type: '想法', state: '待确认' },
    noiseEnv: { title: '用户：<environment_context> env', type: '想法', state: '待确认' },
  }
  const [focus, explore, archive] = reviewGroups(cards)
  const allIds = [...focus, ...explore, ...archive].map(e => e.id)
  assert.equal(new Set(allIds).size, 7, 'all non-source non-confirmed cards must be preserved without duplicates')
  assert.ok(!allIds.includes('lockedBase'))
  assert.ok(!allIds.includes('noiseEnv'), 'environment_context noise should be isolated in source bucket')
  assert.equal(focus[0].id, 'conflictNew', 'locked conflict must rank first')
  assert.ok(focus.some(e => e.id === 'pendingDecision'))
  assert.ok(focus.some(e => e.id === 'pendingIdea'))
  assert.ok(focus.findIndex(e => e.id === 'pendingDecision') < focus.findIndex(e => e.id === 'pendingIdea'))
  assert.ok(explore.some(e => e.id === 'exploring'))
  assert.ok(explore.some(e => e.id === 'legacyUntagged'))
  assert.ok(archive.some(e => e.id === 'inc_auto1'))
  assert.ok(archive.some(e => e.id === 'noiseTool'))
}

// 3. projectPaths() + buildTree() + orderBranches(): non-destructive, semantic grouping, ordering, manual branch kept.
{
  const cards = {}
  const groups = [[]]
  const topics = ['盐城比赛']
  const seeds = [
    '画布布局缩放与配色调整',
    '记忆卡片自动分类与原话回溯',
    'Codex 与 MCP 同步交接机制',
    '模型 token 额度与 API 费用统计',
    '比赛答辩演示与计划书准备',
    '桌面端打包测试与构建排错',
    '选题定位与用户痛点调研',
    '随便聊聊今天的午饭',
  ]
  for (let i = 0; i < 536; i++) {
    const id = 'inc_' + i
    const title = i % 20 === 0 ? '<environment_context> ' + i : seeds[i % seeds.length] + ' #' + i
    cards[id] = {
      title,
      summary: '',
      c: 0,
      type: i % 3 === 0 ? '决策' : '想法',
      state: '待确认',
      sourceSession: '记录 ' + (i % 5),
    }
    groups[0].push(id)
  }
  cards.manual_1 = {
    title: '手动归类卡片',
    summary: '',
    c: 0,
    type: '决策',
    state: '已确认',
    branch: '自定义板块 / 子项',
  }
  groups[0].push('manual_1')

  const paths = projectPaths(cards, groups)
  assert.ok(!paths.has('manual_1'), 'manual branch must not be overridden by inferred path')
  assert.equal(cards.manual_1.branch, '自定义板块 / 子项')
  assert.ok(Object.entries(cards).every(([id, c]) => id === 'manual_1' || c.branch === undefined), 'projectPaths must not mutate card.branch')

  const tree = buildTree(topics, groups, cards, [], paths)
  orderBranches(tree)
  const topic = tree.root.children[0]
  assert.equal(topic.grouped, true)
  const branchNames = topic.children.filter(n => n.kind === 'branch').map(n => n.title)
  assert.ok(branchNames.includes('画布与交互'))
  assert.ok(branchNames.includes('记忆与整理'))
  assert.ok(branchNames.includes('协作与同步'))
  assert.ok(branchNames.includes('自定义板块'))
  assert.ok(branchNames.includes('来源与记录'))
  assert.ok(branchNames.includes('其他讨论'))
  const idxCustom = branchNames.indexOf('自定义板块')
  const idxCanvas = branchNames.indexOf('画布与交互')
  const idxOther = branchNames.indexOf('其他讨论')
  const idxSource = branchNames.indexOf('来源与记录')
  assert.ok(idxCustom < idxCanvas, 'manual branch should come before inferred branches')
  assert.ok(idxCanvas < idxOther && idxOther < idxSource, 'generic discussion and source records must sort after substantive branches')
}

// 4. branchRelations(): direct edge links sort ahead of shared-chat links with accurate direction and count.
{
  const topics = ['总览']
  const cards = {
    a1: { title: 'A1', c: 0, branch: '甲', refs: [[0, 0], [1, 0]] },
    b1: { title: 'B1', c: 0, branch: '乙', refs: [[0, 1], [1, 1]] },
    c1: { title: 'C1', c: 0, branch: '丙', refs: [[0, 2]] },
  }
  const edges = [['c1', 'a1', '补充']]
  const p = { topics, cards, edges }
  const tree = buildTree(topics, [Object.keys(cards)], cards, edges)
  const branchA = tree.root.children[0].children.find(n => n.title === '甲')
  const branchC = tree.root.children[0].children.find(n => n.title === '丙')

  const relsA = branchRelations(branchA, tree, p)
  assert.equal(relsA.length, 2)
  assert.equal(relsA[0].peer.title, '丙')
  assert.equal(relsA[0].direct, true)
  assert.equal(relsA[0].outgoing, false)
  assert.equal(relsA[0].label, '补充')
  assert.equal(relsA[0].count, 1)
  assert.equal(relsA[1].peer.title, '乙')
  assert.equal(relsA[1].direct, false)
  assert.equal(relsA[1].count, 2)

  const relsC = branchRelations(branchC, tree, p)
  assert.equal(relsC[0].peer.title, '甲')
  assert.equal(relsC[0].direct, true)
  assert.equal(relsC[0].outgoing, true)
}

console.log('Project overview: stages priority, reviewGroups buckets, non-destructive branching, ordering and parallel relations OK')
