import assert from 'node:assert/strict'
import { renderOverviewScreen, renderMcpScreen, stageSummary } from '../src/canvas/hub-view.js'

// 1. Empty project no longer shows the removed import/onboarding block
const emptyProj = { id: 'e1', name: '空白新项目', topics: ['未分类'], chats: [], cards: {}, edges: [], agents: {} }
const emptyHtml = renderOverviewScreen({ project: emptyProj })
assert.doesNotMatch(emptyHtml, /3 步开始使用思绪/)
assert.doesNotMatch(emptyHtml, /data-a="onboarding"|data-a="import"|data-a="menu"/)

const nonEmptyProj = {
  id: 'e2',
  name: '已有内容项目',
  topics: ['默认'],
  chats: [['会话', '用户：你好']],
  cards: { a: { c: 0, type: '决策', title: '定稿', summary: '使用纯 2D', state: '已确认', refs: [[0, 0]] } },
  edges: [],
  agents: {},
}
// 2. MCP screen displays local directory auto-detection hints
const mcpHtml = renderMcpScreen({
  project: nonEmptyProj,
  desktop: {},
  mcpStatus: [
    { id: 'codex', name: 'Codex', configPath: '~/.codex/config.toml', dirExists: true, installed: false, upToDate: false },
    { id: 'workbuddy', name: 'WorkBuddy', configPath: '~/.workbuddy/mcp.json', dirExists: false, installed: false, upToDate: false },
  ],
})
assert.match(mcpHtml, /已检测到本机目录/)
assert.match(mcpHtml, /未检测到本机安装目录/)

// 3. Expanded stageSummary renders decision & redline timeline safely escaped
const stagesProj = {
  name: '历程项目',
  cards: {
    r1: { title: '锁定红线<script>', summary: '禁止外发', state: '已确认', locked: true, type: '约束' },
    h1: { title: '旧方案', summary: '已淘汰', state: '已否决', locked: false, type: '想法' },
  },
  edges: [['r1', 'h1', '替代']],
  handoffs: [{ at: '2026-12-21T01:00:00Z', taskName: '阶段一', currentTask: '完成验证' }],
}
const expanded = stageSummary(stagesProj, true)
assert.match(expanded, /决策与红线演变/)
assert.match(expanded, /锁定红线&lt;script&gt;/)
assert.doesNotMatch(expanded, /<script>/)

console.log('UX OK: sidebar-free empty project, MCP dir auto-detection & escaped decision timeline')
