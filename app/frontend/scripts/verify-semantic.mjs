import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {createLocalIndex,callToolAsync} from '../server/mcp-server.mjs'

const db=new DatabaseSync(':memory:')
db.exec('CREATE TABLE workspace(id INTEGER PRIMARY KEY,body TEXT);CREATE TABLE sources(id TEXT PRIMARY KEY,body TEXT)')
const a={id:'a',name:'测试 A',cards:{
  rule:{title:'不可外传',state:'已确认',locked:true},
  note:{title:'交互',summary:'简化导航',state:'待确认'},
  copy:{title:'交互',summary:'简化导航',state:'待确认'},
  draft:{title:'旧界面',summary:'导航菜单',state:'已否决'},
  raw:{type:'会话',title:'不可索引'},
  env:{title:'# AGENTS.md instructions',summary:'不可索引'}
}}
const b={id:'b',name:'测试 B',cards:{foreign:{title:'另一个项目'}}}
const write=()=>db.prepare('INSERT OR REPLACE INTO workspace VALUES(1,?)').run(JSON.stringify({data:{projects:[a,b]}}))
write()
const calls=[]
const lookup=createLocalIndex(async texts=>{
  calls.push(texts)
  return texts.map(text=>{
    const vec=Array(1024).fill(0)
    vec[/导航|简洁/.test(text)?0:1]=1
    return vec
  })
})
const run=async(opts={},index=lookup)=>{
  const response=await callToolAsync(db,'threadmind_get_context',{project:'a',task:'简洁',semantic:true,...opts},index)
  if(response.isError)return null
  assert.ok(response.content[0].text.length<=6000)
  return JSON.parse(response.content[0].text)
}
assert.equal(await run({project:'未知'}),null)
assert.equal(await run({limit:0}),null)
assert.equal((await run({semantic:false})).retrieval,undefined)
assert.equal(calls.length,0)
const first=await run()
assert.equal(first.retrieval,'local-hybrid')
assert.deepEqual(first.constraints.map(x=>x.id),['rule'])
assert.ok(first.matches.some(x=>x.semantic&&x.bucket==='pending'))
assert.ok(first.matches.some(x=>x.id==='draft'&&x.bucket==='history'))
assert.equal(calls[0].length,3)
assert.ok(!JSON.stringify(calls).match(/不可索引|另一个项目/))
await run()
assert.deepEqual(calls.map(c=>c.length),[3,1,1])
a.cards.note.summary='新的导航'
delete a.cards.draft
write()
assert.ok(!(await run()).matches.some(x=>x.id==='draft'))
assert.deepEqual(calls.at(-2),['交互\n新的导航'])
assert.equal((await run({project:'b'})).matches.length,0)
assert.deepEqual(calls.at(-2),['另一个项目\n'])
for(const invalid of [async()=>{throw Error('offline')},async()=>[],async texts=>texts.map(()=>[NaN])]){
  const result=await run({task:'交互'},createLocalIndex(invalid))
  assert.equal(result.retrieval,'lexical-fallback')
  assert.ok(result.matches.some(x=>x.id==='note'))
}
assert.equal(db.prepare('select total_changes() n').get().n,2)
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tm-vec-'))
try{
  const embedding=async texts=>{
    calls.push(texts)
    return texts.map(()=>Array(1024).fill(1))
  }
  await createLocalIndex(embedding,dir)(a,'查询')
  const files=fs.readdirSync(dir)
  assert.equal(files.length,1)
  const file=path.join(dir,files[0])
  const bytes=fs.readFileSync(file)
  assert.equal(bytes.length,4128*3)
  assert.equal(bytes.includes(Buffer.from('新的导航')),false)
  calls.length=0
  await createLocalIndex(embedding,dir)(a,'第二次')
  assert.deepEqual(calls,[['第二次']])
  fs.writeFileSync(file,'damaged')
  const rebuild=createLocalIndex(embedding,dir)
  await rebuild(a,'重建')
  assert.equal(calls.at(-2).length,3)
  await rebuild({...a,cards:{}},'空库')
  assert.equal(fs.statSync(file).size,0)
}finally{
  fs.rmSync(dir,{recursive:true,force:true})
}
db.close()
console.log('Local semantic isolation, cache, edits, status and offline fallback OK')
