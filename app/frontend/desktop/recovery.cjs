const fs=require('node:fs')
const path=require('node:path')
const {spawnSync}=require('node:child_process')
const {DatabaseSync}=require('node:sqlite')
const {isDeepStrictEqual}=require('node:util')
const {openStore}=require('./store.cjs')
const {readBackup,restoreBackup}=require('./backup.cjs')

// Windows file sharing denies new writers and rejects an existing SQLite writer.
// Paths travel through environment variables and never become PowerShell source.
const swap=String.raw`
$ErrorActionPreference='Stop'
$live=$env:TM_RECOVERY_DB
$staged=$env:TM_RECOVERY_STAGE
$archive=$env:TM_RECOVERY_ARCHIVE
$handles=@()
$moved=@()
try {
  $exists=[IO.File]::Exists($live)
  foreach($suffix in @('','-wal','-shm','-journal')){
    $file=$live+$suffix
    if([IO.File]::Exists($file)){
      $handles+=[IO.File]::Open($file,'Open','Read',([IO.FileShare]::Read -bor [IO.FileShare]::Delete))
    }
  }
  foreach($suffix in @('-wal','-shm','-journal')){
    if([IO.File]::Exists($live+$suffix)){
      [IO.File]::Move($live+$suffix,$archive+$suffix)
      $moved+=$suffix
    }
  }
  if($exists){[IO.File]::Replace($staged,$live,$archive)}
  else{[IO.File]::Move($staged,$live)}
} catch {
  if([IO.File]::Exists($archive) -and ![IO.File]::Exists($live)){
    [IO.File]::Move($archive,$live)
  }
  foreach($suffix in $moved){[IO.File]::Move($archive+$suffix,$live+$suffix)}
  exit 2
} finally {
  foreach($handle in $handles){$handle.Dispose()}
}
`

function recoverOffline(dir,data){
  if(process.platform!=='win32')throw Error('离线恢复仅支持 Windows')
  const folder=path.join(dir,'backups')
  fs.mkdirSync(folder,{recursive:true})
  const archive=fs.mkdtempSync(path.join(folder,'offline-'+Date.now()+'-'))
  const staged=path.join(archive,'verified.db')
  const live=path.join(dir,'memory.db')
  try {
    const store=openStore(staged)
    try { restoreBackup(store,data,'',archive) } finally {store.close()}
    const check=new DatabaseSync(staged,{readOnly:true})
    try {
      if(check.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('新数据库完整性检查失败')
    } finally {check.close()}
    const reopened=openStore(staged)
    try {
      const saved=reopened.read()
      const expected=new Map(data.sources)
      if(!isDeepStrictEqual(saved.state,data.state)||saved.sources.length!==expected.size||
        saved.sources.some(([id,lines])=>!isDeepStrictEqual(lines,expected.get(id))))throw Error('新数据库内容与备份不一致')
    } finally {reopened.close()}
    const result=spawnSync(path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),
      ['-NoProfile','-NonInteractive','-Command',swap],{windowsHide:true,encoding:'utf8',
        env:{...process.env,TM_RECOVERY_DB:live,TM_RECOVERY_STAGE:staged,TM_RECOVERY_ARCHIVE:path.join(archive,'memory.db')}})
    if(result.status!==0){
      const retained=fs.readdirSync(archive).some(name=>name.startsWith('memory.db'))
      throw Error('切换失败。请关闭连接思绪的 Agent 和 MCP 服务，检查 Windows PowerShell 和目录权限。'+
        (retained?'请保留现场并检查原文件：'+archive:''))
    }
    return archive
  } finally {
    // Never remove an archived database or a journal, even on an interrupted swap.
    if(fs.existsSync(staged))fs.unlinkSync(staged)
    if(!fs.readdirSync(archive).length)fs.rmdirSync(archive)
  }
}

async function offlineDialog(dir,dialog){
  const picked=await dialog.showOpenDialog({title:'离线恢复 · 选择可信的工作区备份',
    defaultPath:path.join(dir,'backups'),properties:['openFile'],filters:[{name:'思绪备份',extensions:['tmbackup']}]})
  if(picked.canceled)return
  const data=readBackup(picked.filePaths[0])
  const projects=data.state.data.projects
  const choice=await dialog.showMessageBox({type:'warning',title:'思绪 · 离线恢复',
    message:'用备份替换本机全部项目？',detail:[new Date(data.created).toLocaleString('zh-CN'),
      projects.length+' 个项目，'+data.sources.length+' 份原话（含历史）',projects.slice(0,5).map(p=>p.name.slice(0,50)).join('、'),
      '请先关闭连接思绪的 Agent 和 MCP 服务。只使用可信备份。当前数据库和日志将移入本机 backups 目录。恢复后自动同步暂停，需重新授权外部文件。'].join('\n'),
    buttons:['取消','保留原库并恢复'],defaultId:0,cancelId:0})
  if(choice.response!==1)return
  const archive=recoverOffline(dir,data)
  await dialog.showMessageBox({type:'info',message:'已恢复并核对全部项目和原话',detail:
    (fs.existsSync(archive)?'原文件保存在 '+archive+'\n':'')+'请重新打开思绪，核对项目和目录后再开启同步。'})
}
module.exports={recoverOffline,offlineDialog}
