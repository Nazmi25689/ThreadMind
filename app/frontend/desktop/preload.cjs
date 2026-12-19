const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('threadmindDesktop',{
  antigravity:(location,ids)=>ipcRenderer.invoke('tm:antigravity',location,ids),
  codex:(location,ids)=>ipcRenderer.invoke('tm:codex',location,ids),
  scanBound:payload=>ipcRenderer.invoke('tm:scanBound',payload),
  openFolder:dirPath=>ipcRenderer.invoke('tm:openPath',dirPath),
  info:()=>ipcRenderer.invoke('tm:info'),
  mcp:(action,target)=>ipcRenderer.invoke('tm:mcp',action,target),
  projectRule:(action,payload)=>ipcRenderer.invoke('tm:projectRule',action,payload),
  checkSync:()=>ipcRenderer.invoke('tm:checkSync'),
  folder:(id,names)=>ipcRenderer.invoke('tm:folder',id,names),
  pickFiles:()=>ipcRenderer.invoke('tm:pick'),
  readFile:id=>ipcRenderer.invoke('tm:file',id),
  read:()=>ipcRenderer.sendSync('tm:read'),
  write:payload=>ipcRenderer.sendSync('tm:write',payload),
  ai:(route,body)=>ipcRenderer.invoke('tm:ai',route,body)
})
