import assert from 'node:assert/strict'
import path from 'node:path'
import os from 'node:os'
import ag from '../desktop/antigravity.cjs'
import store from '../desktop/store.cjs'
import {blankProject,ingest,inspectSession,asMarkdown} from '../src/canvas/agent-import.js'
const root=path.join(os.homedir(),'.gemini','antigravity')
const matches=ag.catalog(root).filter(g=>g.label===process.argv[2])
assert.equal(matches.length,1,'Provide a unique local project name')
const [g]=matches
const sessions=await ag.readSelected(root,g.location,g.sessions.map(t=>t.id))
assert.ok(sessions.length && sessions.every(t=>!t.error))
const p=blankProject('test',crypto.randomUUID())
assert.equal(ingest(p,sessions).length,sessions.length)
const db=store.openStore(':memory:')
try{
  const sources=p.chats.map((chat,i)=>[String(i),chat])
  const state={data:{projects:[{...p,chats:sources.map(([id])=>id)}]},past:[],future:[]}
  db.write({state,sources})
  const copy=db.read()
  const q=copy.state.data.projects[0]
  q.chats=q.chats.map(id=>new Map(copy.sources).get(id))
  assert.ok(sessions.every(t=>!inspectSession(q,t).added))
  assert.equal(ingest(q,sessions).length,0)
  assert.equal(asMarkdown(sessions).split(/^## /m).length-1,sessions.flatMap(t=>t.messages).length)
  const msgs=sessions.flatMap(t=>t.messages)
  console.log({sessions:sessions.length,lines:sessions.reduce((n,t)=>n+t.count,0),messages:msgs.length,attachments:msgs.filter(m=>m.content.startsWith('[仅附件')).length,largest:Math.max(...msgs.map(m=>m.content.length)),duplicates:0})
}finally{db.close()}
