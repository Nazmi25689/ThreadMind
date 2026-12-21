const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex')
const limit = 256*1024*1024
const frames = s => [s,...s.past,...s.future,...(s.milestones||[])]

function validate({state,sources,created}) {
  if (state?.version!==2 || !state.data?.projects?.[state.v?.p] || !Number.isFinite(Date.parse(created)))
    throw Error('备份版本不兼容或工作区无效')
  const ids=new Set()
  for(const [id,chat] of sources) {
    if(typeof id!=='string'||ids.has(id)||!Array.isArray(chat)||!chat.length||chat.some(line=>typeof line!=='string'))
      throw Error('备份的原话格式无效')
    ids.add(id)
  }
  const used=new Set()
  for(const frame of frames(state)){
    if(!Array.isArray(frame.data.projects)||!frame.data.projects.length)throw Error('缺少项目')
    for(const p of frame.data.projects){
      // Older workspaces and their undo frames use the built-in topics.
      if(typeof p.name!=='string'||!Array.isArray(p.chats)||(p.topics!==undefined&&!Array.isArray(p.topics))||!p.cards)
        throw Error('项目结构无效')
      for(const id of p.chats){
        if(!ids.has(id))throw Error('备份缺少原始对话')
        used.add(id)
      }
    }
  }
  if(ids.size!==used.size)throw Error('备份包含未引用的原话')
}

function readBackup(file) {
  if(fs.statSync(file).size>limit)throw Error('备份超过 256 MiB')
  const bytes=fs.readFileSync(file)
  const cut=bytes.indexOf(10)
  const payload=bytes.subarray(cut+1)
  if(cut!==68 || bytes.toString('ascii',0,cut)!=='TM1 '+digest(payload))
    throw Error('备份校验失败，文件可能损坏或不完整')
  const data=JSON.parse(payload.toString('utf8'))
  validate(data)
  return data
}

function saveBackup(file,snapshot) {
  if(!snapshot)throw Error('工作区尚未保存')
  const {state,sources}=snapshot
  const data={created:new Date().toISOString(),state,sources}
  validate(data)
  const body=Buffer.from(JSON.stringify(data))
  if(body.length+69>limit)throw Error('备份超过 256 MiB')
  const fd=fs.openSync(file,'wx',0o600)
  try {
    try {
      fs.writeFileSync(fd,'TM1 '+digest(body)+'\n')
      fs.writeFileSync(fd,body)
      fs.fsyncSync(fd)
    } finally { fs.closeSync(fd) }
    readBackup(file)
  } catch(err) {
    fs.unlinkSync(file)
    throw err
  }
}

function restoreBackup(store,data,expected,folder) {
  validate(data)
  const current=store.read()
  if((current?.fingerprint??'')!==expected)throw Error('工作区已有新写入，请刷新后重新预览')
  let rollback=''
  if(current){
    fs.mkdirSync(folder,{recursive:true})
    rollback=path.join(folder,'恢复前-'+Date.now()+'-'+crypto.randomUUID()+'.tmbackup')
    saveBackup(rollback,current)
  }
  for(const frame of frames(data.state))
    for(const p of frame.data.projects)if(p.syncConfig)p.syncConfig.enabled=false
  const fingerprint=store.write(data,expected,true)
  return {rollback,fingerprint}
}

async function manageBackup({dialog,win,store,mode,folder,expected,onRestore}){
  const filters=[{name:'思绪工作区',extensions:['tmbackup']}]
  if(mode==='save'){
    const result=await dialog.showSaveDialog(win,{title:'另存工作区备份',filters,
      defaultPath:'思绪-'+new Date().toISOString().replace(/[:.]/g,'-')+'.tmbackup'})
    if(result.canceled)return '已取消'
    saveBackup(result.filePath,store.read())
    return '已保存并校验：'+result.filePath
  }
  const pick=await dialog.showOpenDialog(win,{title:'选择可信的思绪备份',filters,properties:['openFile']})
  if(pick.canceled)return '已取消'
  const data=readBackup(pick.filePaths[0])
  const projects=data.state.data.projects
  const choice=await dialog.showMessageBox(win,{type:'warning',title:'恢复工作区',message:'替换全部项目？',
    detail:[new Date(data.created).toLocaleString('zh-CN'),projects.length+' 个项目，'+data.sources.length+' 份原话（含历史）',
      projects.slice(0,5).map(p=>p.name.slice(0,50)).join('、'),
      '仅恢复自己信任的文件。自动同步将暂停。现有工作区会先备份到 '+folder].join('\n'),
    buttons:['取消','备份当前并恢复'],defaultId:0,cancelId:0})
  if(choice.response!==1)return '已取消，工作区未更改'
  const result=restoreBackup(store,data,expected,folder)
  onRestore(result.fingerprint)
  return '已恢复'
}
module.exports={readBackup,saveBackup,restoreBackup,manageBackup}
