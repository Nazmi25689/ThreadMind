import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {openWarehouse,callTool} from '../server/mcp-server.mjs'
import {openStore} from '../desktop/store.cjs'
import {blankProject} from '../src/canvas/agent-import.js'

const project='storage-test'
const rounds=process.argv.includes('--stress') ? 150 : 15
const workers=4
const [,,mode,file,worker]=process.argv
if(mode==='writer'||mode==='interrupt'){
  const db=openWarehouse(file)
  if(mode==='interrupt'){
    db.exec("BEGIN IMMEDIATE; INSERT INTO sources VALUES('partial','[]'); UPDATE workspace SET body='{}'")
    process.exit(23)
  }
  for(let i=0;i<rounds;i++){
    const id=worker+'-'+i
    const result=callTool(db,'threadmind_save_checkpoint',{
      agent:'codex',project,taskName:'track/'+id,currentTask:id,
      memories:[{type:'进展',title:id,summary:'record '+id,quote:'sample '+id}],
    })
    assert.ok(!result.isError,result.content[0].text)
  }
  db.close()
}else{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tm-recovery-'))
  const dbPath=path.join(dir,'memory.db')
  const child=(action,id='')=>new Promise((resolve,reject)=>{
    const args=[fileURLToPath(import.meta.url),action,dbPath,String(id)]
    if(process.argv.includes('--stress'))args.push('--stress')
    const proc=spawn(process.execPath,args,{stdio:'inherit',windowsHide:true})
    proc.on('error',reject)
    proc.on('close',resolve)
  })
  let store=openStore(dbPath)
  try{
    const initial=blankProject('测试项目',project)
    initial.notes='x'.repeat(150000)
    const state={data:{projects:[initial]},past:[],future:[],v:{p:0}}
    const fp=store.write({state,sources:[]})
    const codes=await Promise.all(Array.from({length:workers},(_,i)=>child('writer',i)))
    assert.ok(codes.every(c=>c===0))
    const loaded=store.read()
    const p=loaded.state.data.projects[0]
    console.log('Committed tasks:',p.agents.codex.tasks.length,'/',workers*rounds)
    assert.equal(new Set(p.agents.codex.tasks.map(t=>t.currentTask)).size,workers*rounds)
    assert.equal(Object.keys(p.cards).length,workers*rounds)
    assert.equal(loaded.sources.length,workers*rounds)
    assert.equal(p.handoffs.length,30)
    assert.ok(fp)
    assert.equal(loaded.fingerprint,store.fingerprint())
    for(const stale of ['',fp])assert.throws(()=>store.write({state,sources:[]},stale),{code:'TM_CONFLICT'})
    const changed=structuredClone(loaded.state)
    changed.data.projects[0].chats.push('partial','missing')
    assert.throws(()=>store.write({state:changed,sources:[['partial',[]]]},loaded.fingerprint),/缺少原始对话/)
    assert.equal(await child('interrupt'),23)
    store.close()
    store=openStore(dbPath)
    assert.deepEqual(store.read(),loaded)
    const probe=openWarehouse(dbPath)
    const second=openWarehouse(dbPath)
    try{
      assert.equal(probe.prepare('PRAGMA integrity_check').get().integrity_check,'ok')
      assert.equal(probe.prepare('SELECT count(*) n FROM sources').get().n,workers*rounds)
      const proposal=()=>callTool(second,'threadmind_save_checkpoint',{
        project,agent:'codex',currentTask:'timeout retry',
        memories:[{type:'进展',title:'timeout',summary:'retry',quote:'retry source'}],
      })
      second.exec('PRAGMA busy_timeout=20')
      probe.exec('BEGIN IMMEDIATE')
      assert.equal(proposal().isError,true)
      probe.exec('ROLLBACK')
      second.exec("CREATE TEMP TRIGGER reject_write BEFORE INSERT ON workspace BEGIN SELECT RAISE(ABORT,'reject'); END")
      assert.throws(proposal,/reject/)
      second.exec('DROP TRIGGER reject_write')
      assert.equal(probe.prepare('SELECT count(*) n FROM sources').get().n,workers*rounds)
      assert.deepEqual(store.read(),loaded)
      assert.equal(store.write({state:loaded.state,sources:[]},loaded.fingerprint),loaded.fingerprint)
      assert.ok(!proposal().isError)
      assert.ok(Object.values(store.read().state.data.projects[0].cards).some(c=>c.title==='timeout'))
    }finally{probe.close();second.close()}
    console.log('Stale writes, interrupted transaction, restart, source rollback and retry OK')
  }finally{
    store.close()
    fs.rmSync(dir,{recursive:true,force:true})
  }
}
