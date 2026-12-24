const { app, BrowserWindow, ipcMain, dialog, shell, nativeTheme, powerMonitor } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { Readable } = require('node:stream')
const { openStore } = require('./store.cjs')
const testing = process.argv.includes('--self-test')
const recovery = process.argv.includes('--recover') && !testing
app.setName('ThreadMind')
if (testing) app.setPath('userData',fs.mkdtempSync(path.join(process.env.THREADMIND_TEST_TEMP||app.getPath('temp'),'tm-test-')))
else app.setPath('userData',path.join(app.getPath('appData'),'ThreadMind'))
if (!app.requestSingleInstanceLock()) {
  if(recovery)dialog.showErrorBox('离线恢复','请完全退出正在运行的思绪，再启动离线恢复。')
  app.quit()
}
else if(recovery) app.whenReady().then(async()=>{
  try {
    await require('./recovery.cjs').offlineDialog(app.getPath('userData'),dialog)
    app.quit()
  } catch(err) {
    dialog.showErrorBox('离线恢复未完成',err instanceof SyntaxError?'备份格式错误，请选择其他备份。':err.message)
    app.exit(1)
  }
})
else app.whenReady().then(start).catch(error=>{
  if (testing) console.error(error)
  else dialog.showErrorBox('无法打开思绪',error.message+'\n如果工作区损坏，请退出后运行发行目录内的「离线恢复.cmd」。')
  app.exit(1)
})
async function start(){
  if(testing){
    process.env.OPENCSG_API_KEY='fixture-env'
    process.env.OPENCSG_BASE_URL='https://gateway.fixture.invalid/v1'
  }
  const {createMiddleware} = await import('../server/ai-middleware.mjs')
  const vault=require('./credentials.cjs')(process.env.OPENCSG_BASE_URL||'https://opencsg.com/aigateway/v1',testing)
  const ai = createMiddleware(async config=>{
    try {
      const key=await vault('read',config)
      if(key)return key
    } catch {}
    throw Error('无法读取保存的密钥，请重新输入或检查 Windows 凭据管理器')
  })
  const file = path.join(app.getPath('userData'),'memory.db')
  process.env.THREADMIND_DB=file
  const { trackedRead,memoryReport,clearSemanticCache,migrateLocalProjectKeys } = await import('../server/mcp-server.mjs')
  let store = openStore(file)
  const win = new BrowserWindow({
    show:false,width:1320,height:860,autoHideMenuBar:true,
    webPreferences:{backgroundThrottling:!testing,preload:path.join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false}
  })
  const wc = win.webContents
  wc.setWindowOpenHandler(()=>({action:'deny'}))
  wc.on('will-navigate',e=>e.preventDefault())
  wc.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},(_,cb)=>cb({cancel:true}))
  const trusted = e => e.senderFrame === wc.mainFrame && e.sender === wc
  const files = require('./files.cjs').fileAccess(dialog,win,()=>store)
  ipcMain.handle('tm:folder',(e,id,names)=>{
    if (!trusted(e)) throw Error('非法来源')
    if (id===undefined) return files.pickFolder()
    return names ? files.select(id,names) : files.list(id)
  })
  ipcMain.handle('tm:pick',e=>{
    if (!trusted(e)) throw Error('非法来源')
    return files.pick()
  })
  ipcMain.handle('tm:file',(e,id)=>{
    if (!trusted(e) || typeof id!=='string') throw Error('非法来源')
    return files.read(id)
  })
  const ag=require('./antigravity.cjs')
  const agRoot=path.join(app.getPath(testing?'userData':'home'),'.gemini','antigravity')
  ipcMain.handle('tm:antigravity',async(e,location,ids)=>{
    if(!trusted(e)) throw Error('非法来源')
    try {
      return {items:location===undefined?ag.catalog(agRoot):await ag.readSelected(agRoot,location,ids)}
    } catch(error) {
      return {error:error.message.startsWith('未找到当前')?error.message:'读取失败，请稍后刷新。请确认 Antigravity 已在本机保存会话。'}
    }
  })
  const mcpInstaller=require('./mcp-installer.cjs')
  const codexHome=testing?path.join(app.getPath('userData'),'.codex'):mcpInstaller.resolveCodexHome(app.getPath('home'))
  const codexAdapter=require('./codex.cjs')
  const codexRoot=codexHome
  const wbAdapter=require('./workbuddy.cjs')
  const wbRoot=path.join(app.getPath(testing?'userData':'home'),'.workbuddy')
  const customAgentsMod=require('./custom-agents.cjs')
  const genericJsonl=require('./generic-jsonl.cjs')
  const customAgentsFile=path.join(app.getPath('userData'),'custom-agents.json')
  ipcMain.handle('tm:codex',async(e,location,ids)=>{
    if(!trusted(e)) throw Error('非法来源')
    try {
      return {items:location===undefined?codexAdapter.catalog(codexRoot):await codexAdapter.readSelected(codexRoot,location,ids)}
    } catch(error) {
      return {error:error.message.startsWith('未找到当前')?error.message:'读取失败，请稍后刷新。请确认 Codex 已在本机保存会话。'}
    }
  })
  ipcMain.handle('tm:workbuddy',async(e,location,ids)=>{
    if(!trusted(e)) throw Error('非法来源')
    try {
      return {items:location===undefined?wbAdapter.catalog(wbRoot):await wbAdapter.readSelected(wbRoot,location,ids)}
    } catch(error) {
      return {error:error.message.startsWith('未找到当前')?error.message:'读取失败，请稍后刷新。请确认 WorkBuddy 已在本机保存会话。'}
    }
  })
  ipcMain.handle('tm:scanBound',async(e,payload={})=>{
    if(!trusted(e)) throw Error('非法来源')
    const provider=payload?.provider||'all'
    const limit=Math.max(1,Math.min(50,Number(payload?.limit)||20))
    const pages=Object.create(null)
    const cursor=key=>typeof payload.cursors?.[key]==='string'?payload.cursors[key]:''
    const page=(key,res)=>{
      if (!res.skipped) pages[key]={next:res.next||'',total:res.matchedCount||0,rotating:!!res.rotating}
    }
    const out={ok:true,pages,codex:[],antigravity:[],workbuddy:[],custom:{},customErrors:[],unavailable:[]}
    try {
      if(provider==='all'||provider==='codex'){
        const res=await codexAdapter.readBound(codexRoot,{
          cursor:cursor('codex'),
          workspacePaths:payload?.codexWorkspaces||payload?.workspacePaths||[],
          sessionIds:payload?.codexSessionIds||[],
          limit,
        })
        page('codex',res)
        if(res.skipped && payload?.codexSessionIds?.length) out.unavailable.push('Codex')
        out.codex=(res.items||[]).filter(x=>!x.error)
        out.codexErrors=(res.items||[]).filter(x=>x.error).map(x=>({id:x.id,title:x.title,error:x.error}))
      }
      if(provider==='all'||provider==='antigravity'){
        const res=await ag.readBound(agRoot,{
          cursor:cursor('antigravity'),
          workspacePaths:payload?.agWorkspaces||payload?.workspacePaths||[],
          sessionIds:payload?.agSessionIds||[],
          limit,
        })
        page('antigravity',res)
        if(res.skipped && payload?.agSessionIds?.length) out.unavailable.push('Antigravity')
        out.antigravity=(res.items||[]).filter(x=>!x.error)
        out.agErrors=(res.items||[]).filter(x=>x.error).map(x=>({id:x.id,title:x.title,error:x.error}))
      }
      if(provider==='all'||provider==='workbuddy'){
        const res=await wbAdapter.readBound(wbRoot,{
          cursor:cursor('workbuddy'),
          workspacePaths:payload?.wbWorkspaces||payload?.workspacePaths||[],
          sessionIds:payload?.wbSessionIds||[],
          limit,
        })
        page('workbuddy',res)
        if(res.skipped && payload?.wbSessionIds?.length) out.unavailable.push('WorkBuddy')
        out.workbuddy=(res.items||[]).filter(x=>!x.error)
        out.wbErrors=(res.items||[]).filter(x=>x.error).map(x=>({id:x.id,title:x.title,error:x.error}))
      }
      const homeDir=app.getPath(testing?'userData':'home')
      for(const a of customAgentsMod.loadCustomAgents(customAgentsFile)){
        if(!a.sessionsDir) continue
        if(provider!=='all'&&provider!==a.id) continue
        const rootDir=customAgentsMod.expandPath(a.sessionsDir,homeDir)
        const res=await genericJsonl.readBound(rootDir,{
          cursor:cursor('custom/'+a.id),
          workspacePaths:payload?.customWorkspaces?.[a.id]||payload?.workspacePaths||[],
          sessionIds:payload?.customSessionIds?.[a.id]||[],
          limit,
          format:a.sessionFormat,
        })
        page('custom/'+a.id,res)
        if(res.skipped && payload?.customSessionIds?.[a.id]?.length) out.unavailable.push(a.name||a.id)
        out.customErrors.push(...(res.items||[]).filter(x=>x.error).map(x=>({id:x.id})))
        out.custom[a.id]=(res.items||[]).filter(x=>!x.error)
      }
      return out
    } catch(err){
      return {ok:false,error:err.message||'增量扫描失败',codex:[],antigravity:[],workbuddy:[],custom:{}}
    }
  })
  ipcMain.handle('tm:openPath',async(e,dirPath)=>{
    if(!trusted(e) || typeof dirPath!=='string' || !dirPath.trim()) return {ok:false}
    try {
      const stat=await fs.promises.stat(dirPath)
      if(!stat.isDirectory()) return {ok:false}
      const err=await shell.openPath(dirPath)
      return {ok:!err}
    } catch { return {ok:false} }
  })
  ipcMain.handle('tm:pickDirectory',async e=>{
    if(!trusted(e)) throw Error('非法来源')
    const result=await dialog.showOpenDialog(win,{title:'选择要监听的工作区目录',properties:['openDirectory']})
    if(result.canceled || !result.filePaths?.[0]) return {canceled:true,path:''}
    return {canceled:false,path:result.filePaths[0].replace(/\\/g,'/').replace(/\/+$/,'')}
  })
  ipcMain.handle('tm:pickConfigFile',async e=>{
    if(!trusted(e)) throw Error('非法来源')
    const result=await dialog.showOpenDialog(win,{
      title:'选择工具的配置文件（JSON 或 TOML）',
      properties:['openFile'],
      filters:[{name:'配置文件 (JSON / TOML)',extensions:['json','toml']},{name:'所有文件',extensions:['*']}],
    })
    if(result.canceled || !result.filePaths?.[0]) return {canceled:true,path:''}
    return {canceled:false,path:result.filePaths[0].replace(/\\/g,'/')}
  })
  const stableMcpScript=mcpInstaller.syncStableMcpScript(path.join(__dirname,'../server/mcp-server.mjs'),app.getPath('userData'))
  const stableHookScript=mcpInstaller.syncStableHookScript(path.join(__dirname,'../server/threadmind-hook.mjs'),app.getPath('userData'))
  const mcpOpts={
    homeDir:app.getPath(testing?'userData':'home'),
    codexHome,
    dbPath:file,
    mcpScript:stableMcpScript,
    hookScript:stableHookScript,
    nodePath:mcpInstaller.resolveNodePath()
  }
  const getMcpOpts=()=>({...mcpOpts,customAgents:customAgentsMod.loadCustomAgents(customAgentsFile)})
  ipcMain.handle('tm:info',e=>{
    if(!trusted(e)) throw Error('非法来源')
    return {
      dbPath:mcpOpts.dbPath,
      mcpScript:mcpOpts.mcpScript,
      nodePath:mcpOpts.nodePath
    }
  })
  ipcMain.handle('tm:mcp',async(e,action,target)=>{
    if(!trusted(e)) throw Error('非法来源')
    const opts=getMcpOpts()
    if(action==='status') return {ok:true,status:mcpInstaller.getStatus(opts)}
    if(action==='install') return mcpInstaller.installTarget(target||'all',opts)
    if(action==='uninstall') return mcpInstaller.uninstallTarget(target||'all',opts)
    if(action==='test') return mcpInstaller.testMcpServer(opts)
    return {ok:false,error:'不支持的 MCP 操作'}
  })
  ipcMain.handle('tm:customAgents',async(e,action,payload)=>{
    if(!trusted(e)) throw Error('非法来源')
    if(action==='list'||action==='presets'){
      const agents=customAgentsMod.loadCustomAgents(customAgentsFile)
      return {ok:true,agents,presets:customAgentsMod.AGENT_PRESETS,status:mcpInstaller.getStatus({...mcpOpts,customAgents:agents})}
    }
    if(action==='save'){
      const res=customAgentsMod.saveCustomAgent(customAgentsFile,payload,{homeDir:mcpOpts.homeDir})
      return {...res,status:mcpInstaller.getStatus(getMcpOpts())}
    }
    if(action==='delete'){
      const res=customAgentsMod.deleteCustomAgent(customAgentsFile,payload?.id||payload)
      return {...res,status:mcpInstaller.getStatus(getMcpOpts())}
    }
    return {ok:false,error:'不支持的自定义 Agent 操作'}
  })
  ipcMain.handle('tm:customSessions',async(e,agentId,location,ids)=>{
    if(!trusted(e)) throw Error('非法来源')
    const agent=customAgentsMod.loadCustomAgents(customAgentsFile).find(a=>a.id===agentId)
    if(!agent||!agent.sessionsDir) return {error:'该工具尚未配置聊天记录文件夹。'}
    try {
      const rootDir=customAgentsMod.expandPath(agent.sessionsDir,mcpOpts.homeDir)
      return {items:location===undefined?genericJsonl.catalog(rootDir,agent.sessionFormat):await genericJsonl.readSelected(rootDir,location,ids,agent.sessionFormat)}
    } catch(error) {
      return {error:error.message||'读取失败，请检查聊天记录文件夹路径是否正确。'}
    }
  })
  ipcMain.handle('tm:projectRule',(e,action,payload={})=>{
    if(!trusted(e)) throw Error('非法来源')
    const ruleOpts={
      projectName:payload?.projectName||'',
      projectId:payload?.projectId||'',
      homeDir:app.getPath(testing?'userData':'home'),
    }
    const workspacePath=payload?.workspacePath||''
    if(action==='status') return mcpInstaller.inspectProjectRule(workspacePath,ruleOpts)
    if(action==='sync') return mcpInstaller.syncProjectRule(workspacePath,ruleOpts)
    if(action==='remove') return mcpInstaller.removeProjectRule(workspacePath,ruleOpts)
    return {ok:false,error:'不支持的项目规则操作'}
  })
  let legacyProjects
  let lastFp = store.fingerprint()
  let watchTimer = null
  let dbWatcher = null
  const dbBase = path.basename(file)
  function startDbWatch() {
    if (dbWatcher) return
    try {
      dbWatcher = fs.watch(path.dirname(file), (_, name) => {
        if (name && !String(name).startsWith(dbBase)) return
        clearTimeout(watchTimer)
        watchTimer = setTimeout(() => {
          if (win.isDestroyed()) return
          try {
            const fp = store.fingerprint()
            if (fp && fp !== lastFp) {
              wc.send('tm:externalChange', { changed: true })
            }
          } catch {}
        }, 200)
      })
      dbWatcher.on?.('error', () => {})
    } catch {}
  }
  function stopDbWatch() {
    clearTimeout(watchTimer)
    watchTimer = null
    if (dbWatcher) {
      try { dbWatcher.close() } catch {}
      dbWatcher = null
    }
  }
  ipcMain.handle('tm:checkSync',e=>{
    if(!trusted(e)) throw Error('非法来源')
    const fp=store.fingerprint()
    return {changed:Boolean(fp && fp!==lastFp)}
  })
  let failed = false
  let managingBackup=false, reloadingWorkspace=false
  ipcMain.handle('tm:workspaceBackup',async(e,mode)=>{
    if(!trusted(e)||!['save','restore'].includes(mode))throw Error('非法请求')
    if(managingBackup||reloadingWorkspace||failed)return '工作区忙或读取异常，暂时无法操作'
    managingBackup=true
    try {
      return await require('./backup.cjs').manageBackup({
        dialog,win,store,mode,expected:lastFp,folder:path.join(app.getPath('userData'),'backups'),
        onRestore:fp=>{
          reloadingWorkspace=true
          lastFp=fp
          wc.reload()
        }
      })
    } catch(err) {
      if(err.code==='EEXIST')return '该文件已存在，请使用新文件名'
      if(err.code==='TM_CONFLICT')return '其他 Agent 已写入新进度，恢复已取消，请刷新后重试'
      return '操作失败：'+(err instanceof SyntaxError?'备份格式错误':err.message)
    } finally { managingBackup=false }
  })
  ipcMain.on('tm:theme',(e,theme)=>{
    if (!trusted(e)) return
    if (['light','dark','system'].includes(theme)) nativeTheme.themeSource = theme
  })
  ipcMain.on('tm:read',e=>{
    try {
      if (!trusted(e)) throw Error()
      const value=store.read()
      const projects=value?.state.data.projects
      legacyProjects=projects?.some(p=>!p.id?.trim()) ? projects.map(({id,name})=>({id,name})) : null
      reloadingWorkspace=false
      lastFp=value?.fingerprint ?? ''
      e.returnValue = {value}
    } catch { failed=true; e.returnValue={error:true} }
  })
  ipcMain.on('tm:write',(e,payload)=>{
    try {
      if (failed || reloadingWorkspace || !trusted(e)) throw Error()
      lastFp=store.write(payload, lastFp)
      if (legacyProjects) {
        try {
          migrateLocalProjectKeys(path.dirname(file),legacyProjects,payload.state.data.projects)
          legacyProjects=null
        } catch {
          // The workspace commit already succeeded. Keep local settings retryable.
          e.returnValue='settings-pending'
          return
        }
      }
      e.returnValue=true
    } catch (err) {
      if (err && err.code === 'TM_CONFLICT') e.returnValue='conflict'
      else e.returnValue=false
    }
  })
  ipcMain.handle('tm:clearSemanticCache',e=>{
    if(!trusted(e))throw Error('非法来源')
    return clearSemanticCache(path.dirname(file))
  })
  ipcMain.handle('tm:memoryReport',(e,project,enabled)=>{
    if(!trusted(e)||typeof project!=='string')throw Error('非法来源')
    const {DatabaseSync}=require('node:sqlite')
    const db=new DatabaseSync(file,{readOnly:true})
    try{return memoryReport(db,project,path.dirname(file),enabled)}
    finally{db.close()}
  })
  ipcMain.handle('tm:recall',async(e,project,task)=>{
    if(!trusted(e)) throw Error('非法来源')
    const { DatabaseSync }=require('node:sqlite')
    const db=new DatabaseSync(file,{readOnly:true})
    try{
      const r=await trackedRead(db,'threadmind_get_context',{project,task,includeEvidence:true,limit:12},path.dirname(file))
      return r.isError?{error:r.content[0].text}:JSON.parse(r.content[0].text)
    }finally{db.close()}
  })
  ipcMain.handle('tm:credential',async(e,action,config)=>{
    if(!trusted(e)||process.platform!=='win32'||!['exists','write','delete'].includes(action))throw Error('接口不可用')
    try {
      return {ok:true,found:(await vault(action,config))==='OK'}
    } catch {return {ok:false}}
  })
  ipcMain.handle('tm:ai',async(e,route,body)=>{
    if (!trusted(e) || !['/api/ai/status','/api/ai/test','/api/ai/organize','/api/ai/rank','/api/ai/ask','/api/ai/deep'].includes(route)) throw Error('接口不可用')
    const req=Object.assign(Readable.from([body || '{}']),{method:body?'POST':'GET',url:route})
    let result
    await ai(req,{setHeader(){},end(data){result=JSON.parse(data)}})
    return result
  })
  if(!testing && powerMonitor?.on){
    powerMonitor.on('resume',()=>{
      if(win.isDestroyed())return
      stopDbWatch()
      startDbWatch()
      let changed=false
      try{
        const fp=store.fingerprint()
        changed=Boolean(fp && fp!==lastFp)
      }catch{}
      wc.send('tm:externalChange',{changed,resumed:true})
    })
  }
  app.on('second-instance',()=>{win.restore();win.focus()})
  app.on('will-quit',()=>{stopDbWatch();store.close()})
  win.on('closed',()=>app.quit())
  const load=()=>win.loadFile(path.join(__dirname,'../dist-web/index.html'))
  await load()
  startDbWatch()
  if (testing) {
    await require('./verify.cjs')(wc,async()=>{
      stopDbWatch()
      store.close()
      store=openStore(file)
      lastFp=store.fingerprint()
      await load()
      startDbWatch()
    },file)
    stopDbWatch()
    app.quit()
  } else win.show()
}
