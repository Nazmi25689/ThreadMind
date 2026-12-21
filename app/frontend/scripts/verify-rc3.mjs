import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {readBound} from '../desktop/codex.cjs'
import {sessionPage} from '../desktop/session-page.cjs'
import {savePages,sessionPages} from '../src/canvas/project-sync.js'
import {historyIndex,restoreFrame} from '../src/canvas/project-history.js'
import {extractOfflineCandidates,runIncrementalSync} from '../src/canvas/incremental-sync.js'
import {blankProject} from '../src/canvas/agent-import.js'

const data={projects:[{id:'A',value:9},{id:'B',value:10}]}
const frame={projectScope:'A',data:{projects:[{id:'A',value:1},{id:'B',value:2}]},v:{p:0}}
const other={...frame,projectScope:'B'}
assert.equal(historyIndex([frame,other],'A'),0)
assert.equal(historyIndex([frame,other],'B'),1)
assert.equal(historyIndex([frame,{actor:'B'}],'A'),-1)
assert.equal(restoreFrame(frame,data,{p:1}),null)
assert.deepEqual(restoreFrame(frame,data,{p:0}).data.projects,[{id:'A',value:1},{id:'B',value:10}])
assert.equal(historyIndex([{actor:'B'},frame],'B'),-1)
const ideas=extractOfflineCandidates(['用户：是否必须接入云同步？','用户：建议采用白色','用户：待确认是否采用 API','AI：确定使用云端。','用户：原图不得离店','用户：我要桌面版'])
assert.deepEqual(ideas.map(c=>c.type),['问题','想法','待办','想法','约束','想法'])
assert.equal(ideas[3].speaker,'AI')
const proj=blankProject('test','A')
const lines=['决定采用本地存储','决定采用本地存储','决定采用本地存储','暂缓在线存储']
await runIncrementalSync(proj,{codexSessions:[{id:'abc',title:'roles',messages:lines.map((content,i)=>({content,role:i?'用户':'AI',step:i}))}]})
const cards=Object.values(proj.cards).filter(c=>c.speaker)
assert.equal(cards.length,3)
assert.equal(cards.find(c=>c.speaker==='AI').type,'想法')
assert.equal(cards.find(c=>c.title===lines[0]).refs.length,2)
assert.ok(cards.every(c=>!c.locked&&c.state==='待确认'))

const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tm-rc3-'))
const files=path.join(dir,'sessions','2026','12','21')
fs.mkdirSync(files,{recursive:true})
const cache=new Map()
const storage={getItem:k=>cache.get(k),setItem:(k,v)=>cache.set(k,v)}
try {
  for(let i=0;i<68;i++) {
    const id='55555555-1111-4444-8888-'+String(i).padStart(12,'0')
    const row={type:'session_meta',payload:{id,cwd:i===67?'D:/foreign':'D:/test',timestamp:new Date(1700000000000+i*60000).toISOString()}}
    const msg={type:'response_item',timestamp:row.payload.timestamp,payload:{type:'message',role:'user',content:[{type:'input_text',text:'决定保留第 '+i+' 号方案'}]}}
    fs.writeFileSync(path.join(files,'rollout-test-'+id+'.jsonl'),[row,msg].map(r=>JSON.stringify(r)).join('\n'))
  }
  const seen=new Set()
  for(let n=0;n<6;n++){
    const cursor=sessionPages('p',storage).codex?.next||''
    const res=await readBound(dir,{cursor,workspacePaths:['D:/test']})
    assert.equal(res.matchedCount,67)
    assert.ok(res.items.length<=20)
    assert.ok(res.items.every(it=>!it.error))
    assert.ok(res.items.some(it=>it.id.endsWith('066')))
    res.items.forEach(it=>seen.add(it.id))
    savePages('p',{codex:{next:res.next}},storage)
    assert.deepEqual(sessionPages('other',storage),{})
  }
  assert.equal(seen.size,67)
  assert.equal(sessionPages('p',storage).codex.next,'')
  const group=[...seen].map(id=>({id}))
  const page=sessionPage(group,20,'')
  const left=group.filter(s=>s.id!==page.next).reverse()
  const next=sessionPage(left,20,page.next)
  assert.ok(next.next>page.next)
} finally { fs.rmSync(dir,{recursive:true,force:true}) }
console.log('RC3: 67 bound sessions in 6 rounds, newest retained, foreign excluded, cursor deletion, scoped undo and attribution OK')
