const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('threadmindDesktop',{
  antigravity:(location,ids)=>ipcRenderer.invoke('tm:antigravity',location,ids),
  codex:(location,ids)=>ipcRenderer.invoke('tm:codex',location,ids),
  workbuddy:(location,ids)=>ipcRenderer.invoke('tm:workbuddy',location,ids),
  scanBound:payload=>ipcRenderer.invoke('tm:scanBound',payload),
  openFolder:dirPath=>ipcRenderer.invoke('tm:openPath',dirPath),
  pickDirectory:()=>ipcRenderer.invoke('tm:pickDirectory'),
  pickConfigFile:()=>ipcRenderer.invoke('tm:pickConfigFile'),
  customAgents:(action,payload)=>ipcRenderer.invoke('tm:customAgents',action,payload),
  customSessions:(agentId,location,ids)=>ipcRenderer.invoke('tm:customSessions',agentId,location,ids),
  clearSemanticCache:()=>ipcRenderer.invoke('tm:clearSemanticCache'),
  memoryReport:(project,enabled)=>ipcRenderer.invoke('tm:memoryReport',project,enabled),
  recall:(project,task)=>ipcRenderer.invoke('tm:recall',project,task),
  info:()=>ipcRenderer.invoke('tm:info'),
  mcp:(action,target)=>ipcRenderer.invoke('tm:mcp',action,target),
  projectRule:(action,payload)=>ipcRenderer.invoke('tm:projectRule',action,payload),
  workspaceBackup:mode=>ipcRenderer.invoke('tm:workspaceBackup',mode),
  checkSync:()=>ipcRenderer.invoke('tm:checkSync'),
  onExternalChange:cb=>{
    const fn=(_,data)=>cb(data)
    ipcRenderer.on('tm:externalChange',fn)
    return ()=>ipcRenderer.removeListener('tm:externalChange',fn)
  },
  folder:(id,names)=>ipcRenderer.invoke('tm:folder',id,names),
  pickFiles:()=>ipcRenderer.invoke('tm:pick'),
  readFile:id=>ipcRenderer.invoke('tm:file',id),
  read:()=>ipcRenderer.sendSync('tm:read'),
  write:payload=>ipcRenderer.sendSync('tm:write',payload),
  setTheme:theme=>ipcRenderer.send('tm:theme',theme),
  credential:process.platform==='win32'?(action,config)=>ipcRenderer.invoke('tm:credential',action,config):undefined,
  ai:(route,body)=>ipcRenderer.invoke('tm:ai',route,body)
})
