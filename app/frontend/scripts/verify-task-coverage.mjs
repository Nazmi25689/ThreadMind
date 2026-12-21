import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {callTool} from '../server/mcp-server.mjs'

const db=new DatabaseSync(':memory:')
db.exec('CREATE TABLE workspace(id INTEGER PRIMARY KEY,body);CREATE TABLE sources(id TEXT PRIMARY KEY,body)')
const note=(title,summary,state='待确认',type='想法')=>({title,summary,state,type})
const project='覆盖验证'
const p={name:project,limits:['数据保留在本机'],cards:{
  look:note('底色','我喜欢米白点阵背景'),
  color:note('配色偏好','不要再采用高饱和颜色'),
  health:note('长时间使用','避免视觉疲劳'),
  privacy:note('禁止上传','默认离线','已确认','约束'),
  sync:note('同步范围','先处理当前项目','已确认','决策'),
  rejected:note('旧方案','推送给第三方','已否决'),
  hidden:note('无关词','隐蔽二跳'),
  raw:note('会话入口','工作台','待确认','会话'),
  inc_risk:{...note('同步范围','旧版本另有规定'),locked:true},
  long:note('存储策略','分'.repeat(340)+'备份路径发生变化。'+'保'.repeat(160)),
},edges:[['sync','rejected','替代'],['rejected','hidden','关联']]}
const save=()=>db.prepare('insert or replace into workspace values(1,?)').run(JSON.stringify({data:{projects:[p]}}))
save()
function run(task,extras={}){
  const r=callTool(db,'threadmind_get_context',{project,task,...extras})
  assert.ok(!r.isError)
  assert.ok(r.content[0].text.length<=6000)
  return JSON.parse(r.content[0].text)
}
const ui=run('重新设计工作台')
assert.deepEqual(ui.matches.map(m=>m.id).sort(),['color','health','look'])
assert.equal(ui.coverage.direct,0)
assert.match(ui.coverage.advice,/间接/)
assert.deepEqual(ui.projectLimits,p.limits)
assert.equal(ui.constraints[0].id,'privacy')
assert.equal(ui.coverage.limit,6)
assert.equal(run('改一个错别字').coverage.limit,3)
const risk=run('增加云同步')
assert.equal(risk.coverage.limit,10)
assert.equal(risk.matches.find(m=>m.id==='rejected').bucket,'history')
assert.ok(!risk.matches.some(m=>m.id==='hidden'))
const small=run('增加云同步',{limit:1})
assert.equal(small.matches.length,1)
assert.ok(small.coverage.followUp.some(x=>x.id==='inc_risk'))
assert.ok(small.coverage.followUp.some(x=>x.id==='rejected'))
assert.ok(small.page.nextOffset)
assert.match(run('备份路径').matches[0].summary,/备份路径/)
assert.match(run('量子光学').coverage.advice,/无匹配/)
assert.equal(db.prepare('select total_changes() n').get().n,1)
p.cards.rejected.title='同步范围旧版'
p.limits.push('保护'.repeat(4000))
save()
assert.ok(run('新手').limitWarning)
assert.ok(run('同步范围').coverage.followUp.some(x=>x.id==='rejected'))
assert.equal(db.prepare('select total_changes() n').get().n,2)
// Independent paraphrases and near misses, with no semantic model or live warehouse.
p.cards={
  docs:note('数字资料','digital archives'),
  repo:note('Git 仓库','提交历史'),
  far:note('Redis 记录与数据库备份',''),
  near:note('Redis 备份记录与数据库',''),
  legend:note('状态底色说明',''),
  platform:note('跨平台案例',''),
  partial:note('逐条容错',''),
  brief:note('交接包',''),
  irrelevant:note('其他问题的意思',''),
}
p.limits=[]
p.edges=[]
save()
for(const [query,expected] of [
  ['git','repo'],['备份 Redis','near'],['状态色块含意','legend'],
  ['多平台实例','platform'],['部分失败','partial'],['接力简报','brief'],
]){
  assert.equal(run(query,{semantic:false,limit:1}).matches[0]?.id,expected,query)
}
assert.deepEqual(run('git').matches.map(m=>m.id),['repo'])
assert.equal(run('简报').matches.length,0)
assert.equal(db.prepare('select total_changes() n').get().n,3)
db.close()
console.log('Task expansion, adaptive limits, missing matches, conflicts, page budgets and read-only checks passed')
