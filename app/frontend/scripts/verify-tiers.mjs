import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {filterRows,mapIdeas} from '../src/canvas/local-filter.js'
import {runIncrementalSync} from '../src/canvas/incremental-sync.js'
import {reviewBatch,applyReview,localReview} from '../src/canvas/review-cards.js'
import {deepReview} from '../server/deep.mjs'
import {callTool} from '../server/mcp-server.mjs'
const raw=['用户：# AGENTS.md instructions','工具调用：PRIVATE','用户：必须离线','用户：必须离线','AI：```js\nPRIVATE\n```\n暂缓同步','用户：[仅附件，未导入图片]']
const {lines,groups}=filterRows(raw)
assert.deepEqual(lines,['用户：必须离线','AI：暂缓同步'])
assert.deepEqual(mapIdeas([{lines:[1,2]}],groups)[0].lines,[3,4,5])
const p={id:'x',name:'项目',topics:['同步','隐私'],chats:[['A',...raw]],cards:{},codex:{x:{chat:0}}}
const sync=await runIncrementalSync(p)
assert.equal(sync.filteredMessages,4)
assert.equal(sync.processedMessages,6)
assert.equal(p.chats[0][2],raw[1])
assert.deepEqual(Object.values(p.cards)[0].refs,[[0,2],[0,3]])
assert.equal((await runIncrementalSync(p)).processedMessages,0)

const db=new DatabaseSync(':memory:')
db.exec('create table workspace(id INTEGER PRIMARY KEY, body TEXT); create table sources(id TEXT PRIMARY KEY,body TEXT)')
db.prepare('insert into workspace values(1,?)').run(JSON.stringify({data:{projects:[{id:'a',name:'项目',topics:p.topics,cards:{}}]}}))
const read=()=>JSON.parse(db.prepare('select body from workspace').get().body).data.projects[0]
const memo={type:'决策',title:'采用纯 2D',summary:'减少遮挡',quote:'确定用二维'}
const save=memories=>callTool(db,'threadmind_save_checkpoint',{project:'a',agent:'codex',currentTask:'交接',memories})
assert.ok(save([memo,{type:'无效'}]).isError)
assert.equal(read().handoffs,undefined)
assert.ok(!save([memo,memo]).isError)
assert.ok(!save([memo]).isError)
assert.equal(read().chats.length,1)
assert.equal(Object.keys(read().cards).length,1)
assert.equal(Object.values(read().cards)[0].state,'待确认')
assert.equal(read().handoffs[0].memoryIds.length,1)
assert.equal(read().handoffs[1].memoryIds.length,0)
db.close()

const c={title:'离线',type:'约束',summary:'本地存储',state:'已确认',c:0,refs:[[0,0]]}
p.cards={a:c,b:{...c,state:'待确认',refs:[[0,3]]},lock:{...c,c:1,locked:true},hist:{...c,state:'已否决'},src:{type:'会话',title:'PRIVATE'},env:{...c,summary:'# AGENTS.md instructions'}}
const batch=reviewBatch(p,p.topics)
assert.equal(batch.pending,3)
const suggestions=localReview(batch)
assert.equal(suggestions.length,1)
assert.deepEqual(suggestions.map(s=>[s.from,s.to]),[[1,0]])
const mock=async(cfg,messages)=>{
  assert.ok(!JSON.stringify(messages).includes('PRIVATE'))
  return {content:JSON.stringify({suggestions})}
}
const output=await deepReview({cards:batch.cards.map(x=>({...x,refs:'PRIVATE'}))},null,mock,JSON.parse)
assert.deepEqual(output,suggestions)
for(const bad of [{from:2,action:'归档'},{from:2,to:1,action:'归类'},{from:1,to:2,action:'重复'},{from:1,to:999,action:'补充'}]){
  assert.throws(()=>applyReview(p,p.topics,batch,[{...bad,reason:'无效'}]))
}
const patch=applyReview(p,p.topics,batch,output)
assert.equal(p.cards.b.state,'待确认')
assert.equal(patch.cards.b.state,'已替代')
assert.deepEqual(patch.cards.a.refs,[[0,0],[0,3]])
assert.equal(patch.cards.lock,p.cards.lock)
assert.equal(reviewBatch({...p,...patch},p.topics).pending,0)
const modified={...p,...patch,cards:{...patch.cards,a:{...c,title:'变更'}}}
assert.equal(reviewBatch(modified,p.topics).pending,1)
assert.throws(()=>applyReview(modified,p.topics,batch,output))
const conflict=applyReview(p,p.topics,batch,[{action:'冲突',from:1,to:2,reason:'有分歧'}])
assert.deepEqual(conflict.edges,[['b','lock','冲突']])
assert.equal(conflict.cards.lock.locked,true)
// All-unconfirmed batch: model returning 重复/替代 on unconfirmed targets, locked rewrite, or same-topic 归类 must sanitize safely instead of failing the whole batch
const unconfirmedBatch={
  cards:[
    {title:'卡A',summary:'s',topic:'同步',type:'想法',state:'未标记',locked:false,confirmed:false,changed:true},
    {title:'卡B',summary:'s',topic:'同步',type:'想法',state:'待确认',locked:false,confirmed:false,changed:true},
    {title:'卡L',summary:'s',topic:'隐私',type:'约束',state:'已确认',locked:true,confirmed:true,changed:true},
  ]
}
let statsOut=null
let calls=0
const messyMock=async()=>{
  calls++
  if(calls===1)return {content:'not valid json'}
  return {content:JSON.stringify({suggestions:[
    {action:'重复',from:'0',to:'1',reason:'内容相近'},
    {action:'归档',from:2,reason:'尝试归档锁定卡'},
    {action:'归类',from:0,to:1,reason:'同主题无效归类'},
    {action:'补充',from:1,to:2,reason:'正常补充'},
  ]})}
}
const sanitized=await deepReview(unconfirmedBatch,null,messyMock,JSON.parse,{onStats:s=>{statsOut=s}})
assert.equal(calls,2)
assert.deepEqual(statsOut,{filteredCount:2,downgradedCount:1})
assert.equal(sanitized.length,2)
assert.equal(sanitized[0].action,'补充')
assert.match(sanitized[0].reason,/目标尚未确认，改为仅连线/)
console.log('Three tiers OK: local filtering/anchors, atomic checkpoint & dedup, model field allowlist, locked cards, review cursor, stale batch, evidence union and deepReview sanitization')
