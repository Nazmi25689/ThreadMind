import assert from 'node:assert/strict'
import { assignProjectIds, syncQueue } from '../src/canvas/project-sync.js'
import { recordSync,syncDays } from '../src/canvas/sync-health.js'
const legacy=name=>({name,chats:[],syncConfig:{enabled:true}})
const a=legacy('old'), b={...legacy('old'),id:'known'}, c=legacy('other')
const frame=(...projects)=>({data:{projects}})
const state={...frame(a,b,c),past:[frame(legacy('old'),{...b})],future:[frame(legacy('other'))],milestones:[frame(legacy('old'))]}
assert.ok(assignProjectIds(state))
assert.equal(b.id,'known')
assert.equal(state.past[0].data.projects[0].id,a.id)
assert.equal(state.future[0].data.projects[0].id,c.id)
assert.equal(state.milestones[0].data.projects[0].id,a.id)
assert.equal(assignProjectIds(state),false)
const twins=frame(legacy('same'),legacy('same'))
assignProjectIds(twins)
assert.notEqual(...twins.data.projects.map(p=>p.id))
const values=new Map(),storage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)}
for(const [i,p] of [a,b,c].entries())recordSync(p.id,{matched:1,added:i},new Date(),storage)
assert.deepEqual([a,b,c].map(p=>syncDays(p.id,new Date(),storage)[0].added),[0,1,2])
let now=0,active=0
const projects=[a,b,c],calls=[]
c.syncConfig.enabled=false
b.syncConfig.intervalSec=120
const tick=syncQueue(()=>projects,async p=>{
  assert.equal(++active,1)
  calls.push(p.id)
  await Promise.resolve()
  active--
},()=>now)
await Promise.all([tick(),tick()])
assert.deepEqual(calls,[a.id,b.id])
now=60000
await tick()
assert.deepEqual(calls,[a.id,b.id,a.id])
now=120000
a.syncConfig.enabled=false
await tick()
assert.equal(calls.at(-1),b.id)
await tick(true)
assert.deepEqual(calls,[a.id,b.id,a.id,b.id,b.id])
console.log('Legacy IDs, history, isolated sync counts, per-project timers, resume and serial execution OK')

import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {DatabaseSync} from 'node:sqlite'
import {trackedRead,memoryReport,migrateLocalProjectKeys} from '../server/mcp-server.mjs'
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tm-upgrade-'))
const db=new DatabaseSync(':memory:')
try {
  const old=legacy('原项目')
  old.cards={}
  db.exec('CREATE TABLE workspace(id INTEGER PRIMARY KEY, body TEXT); CREATE TABLE sources(id TEXT PRIMARY KEY,body TEXT)')
  const save=()=>db.prepare('INSERT OR REPLACE INTO workspace VALUES(1,?)').run(JSON.stringify({...frame(old),v:{p:0}}))
  save()
  await trackedRead(db,'threadmind_get_handoff',{project:old.name},dir)
  const initial=memoryReport(db,old.name,dir,true)
  assert.equal(initial.latest.length,1)
  const before=[{name:old.name}]
  assignProjectIds(frame(old))
  save()
  migrateLocalProjectKeys(dir,before,[old])
  const report=memoryReport(db,old.id,dir)
  assert.ok(report.semantic)
  assert.deepEqual(report.latest,initial.latest)
  const file=path.join(dir,'semantic-projects.json')
  fs.writeFileSync(file,JSON.stringify({projects:['重名']}))
  migrateLocalProjectKeys(dir,[{name:'重名'},{name:'重名'}],[{name:'重名',id:'a'},{name:'重名',id:'b'}])
  assert.deepEqual(JSON.parse(fs.readFileSync(file)).projects,['重名'])
} finally {db.close();fs.rmSync(dir,{recursive:true,force:true})}
console.log('Semantic preference, recall usage migration and ambiguous names OK')
