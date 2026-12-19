const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { Readable } = require('node:stream')
const { openStore } = require('./store.cjs')
const testing = process.argv.includes('--self-test')
app.setName('ThreadMind')
if (testing) app.setPath('userData',fs.mkdtempSync(path.join(app.getPath('temp'),'tm-test-')))
else app.setPath('userData',path.join(app.getPath('appData'),'ThreadMind'))
if (!app.requestSingleInstanceLock()) app.quit()
else app.whenReady().then(start).catch(error=>{
  if (testing) console.error(error)
  else dialog.showErrorBox('无法打开思绪',error.message)
  app.exit(1)
})
async function start(){
  const {createMiddleware} = await import('../server/ai-middleware.mjs')
  const ai = createMiddleware()
  const file = path.join(app.getPath('userData'),'memory.db')
  let store = openStore(file)
  const win = new BrowserWindow({
    show:false,width:1320,height:860,autoHideMenuBar:true,
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false}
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
  ipcMain.handle('tm:codex',async(e,location,ids)=>{
    if(!trusted(e)) throw Error('非法来源')
    try {
      return {items:location===undefined?codexAdapter.catalog(codexRoot):await codexAdapter.readSelected(codexRoot,location,ids)}
    } catch(error) {
      return {error:error.message.startsWith('未找到当前')?error.message:'读取失败，请稍后刷新。请确认 Codex 已在本机保存会话。'}
    }
  })
  ipcMain.handle('tm:scanBound',async(e,payload={})=>{
    if(!trusted(e)) throw Error('非法来源')
    const provider=payload?.provider||'all'
    const limit=Math.max(1,Math.min(50,Number(payload?.limit)||20))
    const out={ok:true,codex:[],antigravity:[]}
    try {
      if(provider==='all'||provider==='codex'){
        const res=await codexAdapter.readBound(codexRoot,{
          workspacePaths:payload?.codexWorkspaces||payload?.workspacePaths||[],
          sessionIds:payload?.codexSessionIds||[],
          limit,
        })
        out.codex=(res.items||[]).filter(x=>!x.error)
        out.codexErrors=(res.items||[]).filter(x=>x.error).map(x=>({id:x.id,title:x.title,error:x.error}))
      }
      if(provider==='all'||provider==='antigravity'){
        const res=await ag.readBound(agRoot,{
          workspacePaths:payload?.agWorkspaces||payload?.workspacePaths||[],
          sessionIds:payload?.agSessionIds||[],
          limit,
        })
        out.antigravity=(res.items||[]).filter(x=>!x.error)
        out.agErrors=(res.items||[]).filter(x=>x.error).map(x=>({id:x.id,title:x.title,error:x.error}))
      }
      return out
    } catch(err){
      return {ok:false,error:err.message||'增量扫描失败',codex:[],antigravity:[]}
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
  const stableMcpScript=mcpInstaller.syncStableMcpScript(path.join(__dirname,'../server/mcp-server.mjs'),app.getPath('userData'))
  const mcpOpts={
    homeDir:app.getPath(testing?'userData':'home'),
    codexHome,
    dbPath:file,
    mcpScript:stableMcpScript,
    nodePath:mcpInstaller.resolveNodePath()
  }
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
    if(action==='status') return {ok:true,status:mcpInstaller.getStatus(mcpOpts)}
    if(action==='install') return mcpInstaller.installTarget(target||'all',mcpOpts)
    if(action==='uninstall') return mcpInstaller.uninstallTarget(target||'all',mcpOpts)
    if(action==='test') return mcpInstaller.testMcpServer(mcpOpts)
    return {ok:false,error:'不支持的 MCP 操作'}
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
  let lastFp = store.fingerprint()
  ipcMain.handle('tm:checkSync',e=>{
    if(!trusted(e)) throw Error('非法来源')
    const fp=store.fingerprint()
    return {changed:Boolean(fp && fp!==lastFp)}
  })
  let failed = false
  ipcMain.on('tm:read',e=>{
    try {
      if (!trusted(e)) throw Error()
      const value=store.read()
      lastFp=store.fingerprint()
      e.returnValue = {value}
    } catch { failed=true; e.returnValue={error:true} }
  })
  ipcMain.on('tm:write',(e,payload)=>{
    try {
      if (failed || !trusted(e)) throw Error()
      store.write(payload)
      lastFp=store.fingerprint()
      e.returnValue=true
    } catch { e.returnValue=false }
  })
  ipcMain.handle('tm:ai',async(e,route,body)=>{
    if (!trusted(e) || !['/api/ai/status','/api/ai/test','/api/ai/organize'].includes(route)) throw Error('接口不可用')
    const req=Object.assign(Readable.from([body || '{}']),{method:body?'POST':'GET',url:route})
    let result
    await ai(req,{setHeader(){},end(data){result=JSON.parse(data)}})
    return result
  })
  app.on('second-instance',()=>{win.restore();win.focus()})
  app.on('will-quit',()=>store.close())
  win.on('closed',()=>app.quit())
  const load=()=>win.loadFile(path.join(__dirname,'../dist-web/index.html'))
  await load()
  if (testing) {
    await require('./verify.cjs')(wc,async()=>{
      store.close()
      store=openStore(file)
      await load()
    },file)
    app.quit()
  } else win.show()
}
