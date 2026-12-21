import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { callTool } from '../server/mcp-server.mjs'

const db=new DatabaseSync(':memory:')
db.exec('CREATE TABLE workspace(id INTEGER PRIMARY KEY,body TEXT); CREATE TABLE sources(id TEXT PRIMARY KEY,body TEXT)')
const project='预算回归'
const card=(title,state='待确认',locked=false,summary='测试'.repeat(500))=>({title,state,locked,summary,type:'约束',refs:[]})
const cards={
  inc_lock:card('仅本地','已确认',true,'禁止上传'),
  inc_decision:card('正式约束','已确认',false,'离线'),
  inc_conflict:card('仅本地'),
  inc_long:card('普通摘录','待确认',false,'测试'+'🪴'.repeat(12000)+'全文结尾'),
  inc_old:card('旧方案','已否决',true,'历史原因'),
}
for(let i=0;i<70;i++)cards['c'+i]=card('测试 '+i)
const p={name:project,id:'p',cards,limits:['只读'],chats:[['记录','测试原话']],handoffs:[1,2,3,4].map(n=>({agent:'A',currentTask:'第'+n+'棒'}))}
const write=()=>db.prepare('INSERT OR REPLACE INTO workspace VALUES(1,?)').run(JSON.stringify({data:{projects:[p]}}))
write()
const read=(tool,args={})=>{
  const r=callTool(db,'threadmind_'+tool,{project,...args})
  assert.ok(!r.isError)
  const text=r.content[0].text
  if(!args.full)assert.ok(text.length<=6000,tool)
  return text
}
const summary=read('get_handoff')
for(const s of ['禁止上传','正式约束','锁定冲突 [inc_conflict]','只读','第2棒','第4棒'])assert.ok(summary.includes(s),s)
for(const s of ['普通摘录','全文结尾','第1棒'])assert.ok(!summary.includes(s))
assert.equal(summary.split('## 4.')[1].split('## 5.')[0].trim().split('\n').length,9)
assert.ok(read('get_handoff',{full:true}).includes('全文结尾'))
let offset=0,body=''
do {
  const page=JSON.parse(read('get_related',{detail:true,cardId:'inc_long',offset}))
  body+=page.chunk
  offset=page.nextOffset
} while(offset)
assert.deepEqual(JSON.parse(body),cards.inc_long)
const hits=[]
offset=0
do {
  const page=JSON.parse(read('search_evidence',{query:'测试',offset}))
  hits.push(...page.items)
  offset=page.nextOffset
} while(offset)
assert.equal(new Set(hits.filter(h=>h.kind==='card').map(h=>h.id)).size,72)
assert.equal(hits[0].text,'测试原话')
const ids=[]
offset=0
do {
  const page=JSON.parse(read('get_context',{task:'测试',offset,limit:3}))
  assert.ok(page.matches.length<=3)
  ids.push(...page.matches.map(h=>h.id))
  offset=page.page.nextOffset
} while(offset)
assert.equal(new Set(ids).size,72)
assert.equal(ids.length,72)
assert.equal(db.prepare('SELECT total_changes() n').get().n,1)
cards.inc_critical=card('重要红线','已确认',true,'规则'.repeat(6000)+'必须保留')
write()
assert.match(read('get_handoff'),/执行前必须/)
assert.match(read('get_handoff',{full:true}),/必须保留/)
assert.ok(JSON.parse(read('get_constraints')).warning)
assert.equal(db.prepare('SELECT total_changes() n').get().n,2)
let critical=''
offset=0
do {
  const page=JSON.parse(read('get_handoff',{criticalOnly:true,offset}))
  critical+=page.chunk
  offset=page.nextOffset
} while(offset)
for(const rule of ['只读','禁止上传','离线','必须保留'])assert.ok(critical.includes(rule))
assert.ok(!critical.includes('普通摘录'))
db.close()
console.log('Budget, conflict priority, critical overflow, lossless paging and read-only checks passed')

