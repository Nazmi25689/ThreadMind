import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { aiProxyPlugin } from '../server/ai-middleware.mjs'
let handle
aiProxyPlugin().configurePreviewServer({middlewares:{use(fn){handle=fn}}})
const rows = ['用户：先做离线','','用户：以后再做同步']
const body = {rows,topics:['目标','计划','风险'],apiConfig:{
  useCustom:true,apiKey:'fixture',model:'fixture',baseUrl:'https://fixture.invalid/v1'
}}
const item = {topic:1,type:'决策',title:'先离线',summary:'暂缓同步',lines:[3,1,3]}
async function check(overrides) {
  globalThis.fetch = async(url, options)=>{
    assert.equal(url,'https://fixture.invalid/v1/chat/completions')
    const messages=JSON.parse(options.body).messages
    assert.deepEqual(JSON.parse(messages[1].content).lines[2],[3,rows[2]])
    const content=JSON.stringify({ideas:[{...item,...overrides}]})
    return {ok:true,json:async()=>({choices:[{message:{content}}]})}
  }
  const req=Object.assign(Readable.from([JSON.stringify(body)]),{method:'POST',url:'/api/ai/organize'})
  let result
  await handle(req,{setHeader(){},end(data){result=JSON.parse(data)}})
  return result
}
const ok=await check({})
assert.deepEqual(ok.ideas,[{...item,lines:[1,3]}])
for(const bad of [{lines:[4]},{lines:[2]},{lines:[]},{topic:3},{type:'已锁定'}]){
  assert.match((await check(bad)).error,/无效/)
}
console.log('Mock API and evidence validation OK')

body.topics=['未分类','计划','问题','设计','资料']
for (const topic of [4,'界面规范',null]) assert.equal((await check({topic})).ideas[0].topic,topic)
for (const topic of [5,-1,true,{},'A'.repeat(25)]) assert.equal((await check({topic})).ok,false)
console.log('Dynamic topics validated')
const {prepareTopics,resolveTopics}=await import('../src/canvas/topics.js')
const names=['界面','API']
const items=[{topic:' ａｐｉ '},{topic:'新方案'},{topic:null},{topic:' 新方案 '},{topic:0}]
const choices=prepareTopics(names,items)
assert.deepEqual(choices,['界面','API','新方案','未分类'])
assert.deepEqual(items.map(i=>i.topic),[1,2,3,2,0])
const pick=[items[2],items[4]]
assert.deepEqual(resolveTopics(names,choices,pick),['界面','API','未分类'])
assert.deepEqual(names,['界面','API'])
assert.deepEqual(pick.map(i=>i.topic),[2,0])
console.log('Topic normalization and commit only selected topics OK')
assert.equal((await check({topic:'null'})).ideas[0].topic,null)

async function rankTest(order){
  const candidates=[{title:'二维',summary:'避免遮挡',evidence:'PRIVATE'},{title:'配色',summary:'两色'}]
  globalThis.fetch=async(url,options)=>{
    const payload=JSON.parse(options.body)
    const input=JSON.parse(payload.messages[1].content)
    assert.equal(input.items.length,2)
    assert.equal(input.task,'画布')
    assert.ok(!options.body.includes('PRIVATE'))
    return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({order})}}]})}
  }
  const req=Object.assign(Readable.from([JSON.stringify({task:'画布',candidates,apiConfig:body.apiConfig})]),{method:'POST',url:'/api/ai/rank'})
  let result
  await handle(req,{setHeader(){},end(data){result=JSON.parse(data)}})
  return result
}
assert.deepEqual(await rankTest([1,0]),{ok:true,order:[1,0]})
for(const bad of [[0,0],[2,1],['0',1],[1],null])assert.match((await rankTest(bad)).error,/排序结果无效/)
console.log('Mock AI task rerank: allowlisted fields, permutation and malformed output checks OK')
