import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {openStore} from '../desktop/store.cjs'
import {manageBackup,readBackup,restoreBackup,saveBackup} from '../desktop/backup.cjs'
import {DatabaseSync} from 'node:sqlite'

const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tm-backup-'))
const dbPath=path.join(dir,'memory.db')
const file=path.join(dir,'copy.tmbackup')
const rollback=path.join(dir,'rollback')
const frame=id=>({data:{projects:[{name:id,topics:['a'],chats:[id],cards:{},syncConfig:{enabled:true}}]}})
const state={version:2,...frame('a'),past:[frame('b')],future:[frame('c')],milestones:[frame('d')],v:{p:0}}
const sources=Array.from('abcd',id=>[id,[id,'原话 '+id]])
delete state.past[0].data.projects[0].topics
let store=openStore(dbPath)
const dialog={
  showSaveDialog:async()=>({filePath:file}),
  showOpenDialog:async()=>({filePaths:[file]}),
  showMessageBox:async()=>({response:0}),
}
try{
  store.write({state,sources},'')
  const original=store.read()
  const invalid=structuredClone(original)
  invalid.state.past[0].data.projects[0].topics='invalid'
  assert.throws(()=>saveBackup(file,invalid),/项目结构无效/)
  const opts={dialog,store,folder:rollback}
  assert.match(await manageBackup({...opts,mode:'save'}),/已保存并校验/)
  assert.throws(()=>saveBackup(file,original),{code:'EEXIST'})
  const copy=readBackup(file)
  assert.deepEqual(copy.sources,sources)
  assert.deepEqual(copy.state,state)
  const corrupt=path.join(dir,'broken')
  fs.writeFileSync(corrupt,fs.readFileSync(file).subarray(0,-1))
  assert.throws(()=>readBackup(corrupt),/校验/)
  assert.throws(()=>restoreBackup(store,{...copy,sources:sources.slice(1)},original.fingerprint,rollback),/缺少/)
  assert.match(await manageBackup({...opts,mode:'restore',expected:original.fingerprint}),/取消/)
  assert.equal(fs.existsSync(rollback),false)
  const other=openStore(dbPath)
  other.read()
  const fp=other.write({state:{...state,views:['new']},sources:[]},original.fingerprint)
  other.close()
  assert.throws(()=>restoreBackup(store,copy,original.fingerprint,rollback),/新写入/)
  const before=store.read()
  const db=new DatabaseSync(dbPath)
  db.exec("CREATE TRIGGER stop BEFORE INSERT ON workspace BEGIN SELECT RAISE(ABORT,'disk error'); END")
  assert.throws(()=>restoreBackup(store,copy,fp,rollback),/disk error/)
  assert.deepEqual(store.read(),before)
  db.exec('DROP TRIGGER stop')
  db.close()
  dialog.showMessageBox=async()=>({response:1})
  let restored
  await manageBackup({...opts,mode:'restore',expected:fp,onRestore:id=>{restored=id}})
  store.close()
  store=openStore(dbPath)
  const result=store.read()
  assert.equal(result.fingerprint,restored)
  assert.deepEqual(result.sources,sources)
  for(const f of [result.state,...result.state.past,...result.state.future,...result.state.milestones])
    assert.equal(f.data.projects[0].syncConfig.enabled,false)
  const backups=fs.readdirSync(rollback)
  assert.equal(backups.length,2)
  for(const name of backups)assert.deepEqual(readBackup(path.join(rollback,name)).state,before.state)
  console.log('Backup validation, cancel, conflict, transaction rollback, milestones and restart OK')
}finally{
  store.close()
  fs.rmSync(dir,{recursive:true,force:true})
}
