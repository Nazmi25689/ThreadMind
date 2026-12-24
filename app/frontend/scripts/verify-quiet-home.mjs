import assert from 'node:assert/strict'
import {decisionSections,stages} from '../src/canvas/project-overview.js'
import {renderOverviewScreen} from '../src/canvas/hub-view.js'
const card=(title,summary='',state='待确认',type='想法')=>({title,summary,state,type})
const project={name:'测试',cards:{
  synced:card('已同步','进展',undefined,'进展'),
  relay:card('Agent 交接问候','上一位同事提交的报告已经读完，关于之前遗留的三项待拍板问题我已看到。'),
  request:card('需要你决定是否发布','请用户决定是否开始发布','待确认','问题'),
  resolved:card('需要你决定主题','已决定使用浅色'),
  proposal:card('画布横向','建议保留横向选项','待确认','决策'),
  inc_auto:card('需要你决定','自动获取的原文','待确认','待办'),
  rule:{...card('留在本地','禁止外发','已确认'),locked:true},
  inc_copy:card('留在本地','禁止外发'),
  inc_issue:card('留在本地','上传云端'),
  old:card('过去','已停止','已否决'),
  earlier:card('旧版本','使用A','已确认'),
  current:card('另外的方向','使用B'),
},edges:[['request','old','冲突'],['earlier','current','冲突']],
handoffs:[{at:'2026-01-01',completed:['无关旧进度']},{at:'2026-02-01',currentTask:'继续开发'}]}
const before=structuredClone(project)
const sections=decisionSections(project)
assert.deepEqual(sections[0].map(e=>e.id).sort(),['current','inc_issue','request'])
assert.ok(sections[1].some(e=>e.id==='proposal'))
assert.deepEqual(sections[2].map(e=>e.id).sort(),['inc_auto','inc_copy'])
assert.equal(stages(project).done,'')
assert.equal(stages(project).next,'')
assert.deepEqual(project,before)
const page=renderOverviewScreen({project,desktop:{scanBound:true},scanError:'<失败>'})
assert.match(page,/需要你决定 · 3 项/)
assert.match(page,/&lt;失败&gt;/)
assert.doesNotMatch(page.split('<section class="hub-tools"')[0],/三项待拍板|画布横向|自动获取|无关旧进度/)
project.cards.current.state='已否决'
project.cards.inc_issue.state='已否决'
project.cards.request.state='已确认'
assert.equal(decisionSections(project)[0].length,0)
assert.doesNotMatch(renderOverviewScreen({project}),/需要你决定|暂无记录/)
const home=(overrides={})=>renderOverviewScreen({project,desktop:{scanBound:true},...overrides}).split('</header>')[0]
assert.doesNotMatch(renderOverviewScreen({project}),/hub-sync-link/)
project.syncConfig={enabled:true,lastRunAt:'2026-12-20T01:03:00Z'}
assert.match(home(),/尚未绑定同步来源/)
assert.doesNotMatch(home(),/自动同步已开启/)
project.codex={session1:{chat:0}}
assert.match(home(),/自动同步已开启/)
assert.match(home(),/最新同步/)
assert.match(home({syncingIncremental:true}),/正在同步对话/)
assert.match(home({scanError:'failed'}),/同步未完成/)
project.syncConfig={enabled:false,lastRunAt:'invalid'}
assert.match(home(),/自动同步已关闭/)
assert.doesNotMatch(home(),/Invalid Date|最新同步 1/)
console.log('Quiet home, explicit requests, live conflicts, history, sync error and preservation OK')
