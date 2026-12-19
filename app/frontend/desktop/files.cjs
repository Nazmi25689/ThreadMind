const fs = require('node:fs/promises')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const limit = 8 * 1024 * 1024

// Only handles returned by the native picker can address files. A project
// export never includes the capability or the path.
function fileAccess(dialog, win, store) {
  return {
    async pickFolder(){
      const result=await dialog.showOpenDialog(win,{title:'绑定资料目录',properties:['openDirectory']})
      if(result.canceled) return null
      const p=await fs.realpath(result.filePaths[0])
      return {id:store().grant(p,randomUUID()),name:path.basename(p),path:p}
    },
    async list(id){
      const root=store().lookup(id)
      if(!root || await fs.realpath(root)!==root) throw Error('目录不可用')
      const entries=await fs.readdir(root,{withFileTypes:true})
      return entries.filter(e=>e.isFile() && !e.name.startsWith('.') &&
        /\.(txt|md|json|jsonl)$/i.test(e.name) && !/\.threadmind\.json$/i.test(e.name))
        .map(e=>({name:e.name,path:path.join(root,e.name)}))
    },
    async select(id,names){
      const wanted=new Set(names)
      const entries=await this.list(id)
      return entries.filter(e=>wanted.has(e.name)).map(e=>({...e,id:store().grant(e.path,randomUUID())}))
    },
    async pick() {
      const result = await dialog.showOpenDialog(win,{
        title:'绑定本地对话文件',
        filters:[{name:'UTF-8 文本',extensions:['txt','md','json','jsonl']}],
        properties:['openFile','multiSelections']
      })
      if (result.canceled) return []
      const paths = await Promise.all(result.filePaths.map(p=>fs.realpath(p)))
      return paths.map(p=>{
        if (!/\.(txt|md|json|jsonl)$/i.test(p)) throw Error('仅支持 TXT、MD、JSON、JSONL')
        return {id:store().grant(p,randomUUID()),name:path.basename(p),path:p}
      })
    },
    async read(id) {
      const p=store().lookup(id)
      if (!p) return {error:'绑定已失效，请重新选择文件'}
      try {
        if (!/\.(txt|md|json|jsonl)$/i.test(p) || await fs.realpath(p)!==p) return {error:'目标位置已变化，请重新绑定'}
        const file=await fs.open(p,'r')
        try {
          const stat=await file.stat()
          if (!stat.isFile() || stat.size>limit) return {error:'请选择 8 MiB 以内的普通文本文件'}
          const bytes=await file.readFile()
          if (bytes.length>limit || bytes.includes(0)) return {error:'文件过大或并非 UTF-8 纯文本'}
          return {text:new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
        } finally { await file.close() }
      } catch(e) {
        return {error:e.code==='ERR_ENCODING_INVALID_ENCODED_DATA'?'请另存为 UTF-8 再试':'无法读取，检查文件是否移动或被占用。原记录已保留。'}
      }
    }
  }
}
module.exports={fileAccess}
