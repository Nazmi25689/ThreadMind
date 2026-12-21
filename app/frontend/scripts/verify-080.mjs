import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import * as m from '../server/mcp-server.mjs'
const db=new DatabaseSync(':memory:')
db.exec('create table workspace(id integer primary key,body text);create table sources(id text primary key,body text)')
const project='isolated'
const note=(title,summary,state='待确认')=>({title,summary,state,type:'想法'})
const p={name:project, cards:{
  law:{...note('边界','只能本地','已确认'),locked:true},
  main:note('自动同步','新增对话','已确认'),
  old:note('旧版','外发方案','已否决'),
  other:note('同步记录','核对状态'),
  duplicate:note('同步记录','核对状态'),
  risk:note('边界','允许上传'),
  entry:note('来源','# AGENTS.md instructions 私有配置')
},edges:[['main','old','替代']]}
let changes=0
const save=()=>{
  changes++
  db.prepare('insert or replace into workspace values(1,?)').run(JSON.stringify({data:{projects:[p]}}))
}
const options={project,task:'自动同步',semantic:false}
const read=(args={})=>{
  const r=m.callTool(db,'threadmind_get_context',{...options,limit:1,...args})
  assert.ok(!r.isError)
  assert.ok(r.content[0].text.length<=6000)
  return JSON.parse(r.content[0].text)
}
save()
assert.equal(read().supplements[0].id,'old')
assert.equal(read().supplements[0].bucket,'history')
assert.equal(read({autoRead:false}).supplements,undefined)
p.cards.old.summary='不可丢失'.repeat(900)
save()
assert.ok(read().coverage.remaining.includes('old'))
assert.equal(read().supplements,undefined)
assert.equal(db.prepare('select total_changes() n').get().n,changes)
console.log('0.7.5 bounded automatic supplement and status checks passed')
const snapshot=JSON.stringify(p)
const audit=m.auditMemory(p)
assert.equal(audit.total,6)
assert.equal(audit.duplicates,1)
assert.equal(audit.conflicts,1)
assert.deepEqual(audit.issues.map(i=>i.kind),['锁定冲突','替代关系','重复'])
assert.equal(JSON.stringify(p),snapshot)
assert.deepEqual(new Set(read({limit:10}).matches.map(x=>x.id)),new Set(['main','old','other','duplicate']))
console.log('0.7.6 governance groups preserve individual cards and sources')
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tm-080-'))
try{
  const get=async (extra={})=>{
    const r=await m.trackedRead(db,'threadmind_get_context',{...options,limit:8,...extra},dir)
    assert.ok(!r.isError)
    assert.ok(r.content[0].text.length<=6000)
    return JSON.parse(r.content[0].text)
  }
  const first=await get()
  assert.ok(first.receipt)
  const inherit={since:first.receipt,inherited:true}
  const delta=await get(inherit)
  assert.equal(delta.delta.omitted,2)
  assert.equal(delta.constraints[0].id,'law')
  assert.ok(delta.matches.some(c=>c.id==='old'))
  assert.ok(delta.matches.some(c=>c.id==='main'))
  assert.ok((await get({since:first.receipt})).reset)
  assert.ok((await get({...inherit,task:'新问题'})).reset)
  assert.ok((await get({...inherit,since:'unknown'})).reset)
  p.cards.other.summary='更新内容'
  delete p.cards.duplicate
  save()
  const next=await get(inherit)
  assert.ok(next.matches.some(c=>c.id==='other'&&c.summary==='更新内容'))
  assert.deepEqual(next.delta.leftPage,['duplicate'])
  assert.equal(db.prepare('select total_changes() n').get().n,changes)
  const report=m.memoryReport(db,project,dir,true)
  assert.ok(report.semantic)
  assert.ok(!m.memoryReport(db,project,dir,false).semantic)
  assert.equal(report.days.at(-1).calls,6)
  assert.ok(report.days.at(-1).saved>0)
  assert.equal(report.latest[0].kind,'get_context')
  assert.ok(!fs.readFileSync(path.join(dir,'recall-history.db')).includes(Buffer.from('不可丢失')))
  console.log('0.8.0 estimates, local storage and project preference passed')
  console.log('0.7.7 inherited context, changed and removed cards, cold start and scope checks passed')
}finally{fs.rmSync(dir,{recursive:true,force:true})}
db.close()
