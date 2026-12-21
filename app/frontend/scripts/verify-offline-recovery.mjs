import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {openStore} from '../desktop/store.cjs'
import {saveBackup} from '../desktop/backup.cjs'
import {recoverOffline,offlineDialog} from '../desktop/recovery.cjs'

if(process.platform!=='win32'){console.log('Windows recovery only');process.exit(0)}
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'思绪 recovery '))
const live=path.join(dir,'memory.db')
const file=path.join(dir,'good.tmbackup')
const sample=()=>({created:new Date().toISOString(),sources:[['a',['会话','一条原话']]],
  state:{version:2,v:{p:0},past:[],future:[],data:{projects:[{name:'恢复',topics:['一'],cards:{},chats:['a'],syncConfig:{enabled:true}}]}}})
try{
  saveBackup(file,sample())
  const dialog={showOpenDialog:async()=>({filePaths:[file]}),showMessageBox:async()=>({response:0})}
  const suffixes=['','-wal','-shm','-journal']
  for(const suffix of suffixes)fs.writeFileSync(live+suffix,'broken'+suffix)
  await offlineDialog(dir,dialog)
  assert.throws(()=>recoverOffline(dir,{...sample(),sources:[]}),/缺少/)
  for(const suffix of suffixes)assert.equal(fs.readFileSync(live+suffix,'utf8'),'broken'+suffix)
  const archive=recoverOffline(dir,sample())
  for(const suffix of suffixes){
    assert.equal(fs.readFileSync(path.join(archive,'memory.db'+suffix),'utf8'),'broken'+suffix)
    if(suffix)assert.ok(!fs.existsSync(live+suffix))
  }
  const store=openStore(live)
  try{
    const before=store.read()
    assert.equal(before.state.data.projects[0].syncConfig.enabled,false)
    assert.deepEqual(before.sources,sample().sources)
    assert.throws(()=>recoverOffline(dir,sample()),/切换失败/)
    assert.deepEqual(store.read(),before)
  }finally{store.close()}
  const empty=path.join(dir,'empty')
  await offlineDialog(empty,{...dialog,showMessageBox:async()=>({response:1})})
  const fresh=openStore(path.join(empty,'memory.db'))
  try{assert.deepEqual(fresh.read().sources,sample().sources)}finally{fresh.close()}
  console.log('Offline recovery: damaged DB, sidecars, missing DB, cancellation, active SQLite lock OK')
}finally{
  fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})
}
