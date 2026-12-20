const path=require('node:path')
const fs=require('node:fs')
const {DatabaseSync}=require('node:sqlite')
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i

function workspace(uri){
  try {
    if(typeof uri!=='string'|| !uri.startsWith('file:///')) return ''
    return decodeURIComponent(uri.slice(8)).replace(/\\/g,'/').replace(/\/+$/,'').replace(/^([a-z]):/i,(_,d)=>d.toUpperCase()+':')
  } catch {return ''}
}
function catalog(root){
  const file=path.join(root,'conversation_summaries.db')
  if(!fs.existsSync(file)) throw Error('未找到当前 Windows 用户的反重力会话索引。请先在本机打开一次 Antigravity，再刷新。')
  const db=new DatabaseSync(file,{readOnly:true})
  try{
    const projects=new Map()
    const records=db.prepare(`SELECT conversation_id AS id,title,workspace_uris AS uris,
      last_modified_time AS modified FROM conversation_summaries
      WHERE coalesce(parent_conversation_id,'')='' AND trim(title)<>''
      ORDER BY last_modified_time DESC`).all()
    for(const row of records){
      if(!uuid.test(row.id))continue
      let uris=[]
      try{uris=JSON.parse(row.uris)}catch{}
      const paths=Array.isArray(uris)?uris.map(workspace).filter(Boolean):[]
      for(const location of new Set(paths.length?paths:['未关联目录'])){
        const key=location.toLowerCase()
        if(!projects.has(key)) projects.set(key,{label:location.split('/').at(-1),location,sessions:[]})
        projects.get(key).sessions.push({id:row.id,title:row.title,modified:row.modified})
      }
    }
    return [...projects.values()]
  }finally{db.close()}
}
function parseTranscript(text){
  const messages=[]
  let count=0
  for(const raw of text.replace(/^\uFEFF/,'').split(/\r?\n/)){
    if(!raw.trim())continue
    const row=JSON.parse(raw)
    count++
    const user=row.type==='USER_INPUT' && row.source==='USER_EXPLICIT'
    if(!user && !(row.type==='PLANNER_RESPONSE' && row.source==='MODEL'))continue
    if(!Number.isInteger(row.step_index)) continue
    const body=typeof row.content==='string'?row.content:''
    const at=typeof row.created_at==='string'?row.created_at:''
    const value=user?(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/.exec(body)?.[1]||''):body
    const content=value.trim() || (user && row.media?.length?'[仅附件，未导入图片]':'')
    if(content) messages.push({role:user?'用户':'AI',step:row.step_index,at,content})
  }
  if(!messages.length)throw Error('没有可读取的对话文字')
  return {messages,count}
}
async function readOne(root,session){
  const folder=path.join(root,'brain',session.id,'.system_generated','logs')
  for(const filename of ['transcript_full.jsonl','transcript.jsonl']){
    const file=path.join(folder,filename)
    try{
      const real=await fs.promises.realpath(file)
      if(path.relative(await fs.promises.realpath(root),real)!==path.relative(root,file)) throw Error('路径变化')
      if((await fs.promises.stat(real)).size>64*1024*1024) return {...session,error:'日志超过 64 MiB，请分段处理'}
      const result=parseTranscript(await fs.promises.readFile(real,'utf8'))
      return {...session,...result,reduced:filename==='transcript.jsonl'}
    }catch(e){
      if(e.code==='ENOENT')continue
      return {...session,error:'记录正在写入、格式不完整或不可读，请稍后刷新'}
    }
  }
  return {...session,error:'未找到本地会话日志，请在反重力中打开此会话后重试'}
}
async function readSelected(root,location,ids){
  const group=catalog(root).find(p=>p.location===location)
  if(!group || !Array.isArray(ids) || !ids.length) throw Error('请重新选择项目与会话')
  const sessions=[]
  for(const id of new Set(ids)){
    const item=group.sessions.find(s=>s.id===id)
    if(!item) throw Error('会话列表有变化，请刷新')
    sessions.push(await readOne(root,item))
  }
  return sessions
}
async function readBound(root, { workspacePaths = [], sessionIds = [], limit = 20 } = {}) {
  let groups
  try {
    groups = catalog(root)
  } catch (err) {
    return { ok: true, items: [], matchedCount: 0, skipped: true, reason: err.message }
  }
  const normList = [...new Set((workspacePaths || []).map((p) => String(p || '').replace(/\\/g, '/').replace(/\/+$/, '').replace(/^([a-z]):/i, (_, d) => d.toUpperCase() + ':').toLowerCase()).filter(Boolean))]
  const idSet = new Set((sessionIds || []).map((x) => String(x || '').trim()).filter(Boolean))
  if (!normList.length && !idSet.size) return { ok: true, items: [], matchedCount: 0, boundWorkspaces: normList, matchedSessions: [] }

  const picked = []
  const seen = new Set()
  for (const g of groups) {
    const locKey = String(g.location || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
    const matchDir = Boolean(locKey && locKey !== '未关联目录' && normList.some((ws) => locKey === ws || locKey.startsWith(ws + '/')))
    for (const s of g.sessions) {
      if (!matchDir && !idSet.has(s.id)) continue
      if (seen.has(s.id)) continue
      seen.add(s.id)
      picked.push(s)
    }
  }
  picked.sort((a, b) => String(b.modified).localeCompare(String(a.modified)))
  const slice = picked.slice(0, Math.max(1, Math.min(50, Number(limit) || 20)))
  const items = []
  for (const s of slice) {
    items.push(await readOne(root, s))
  }
  return {
    ok: true,
    items,
    matchedCount: picked.length,
    boundWorkspaces: normList,
    matchedSessions: slice.map((s) => ({ id: s.id, title: s.title })),
  }
}

module.exports={catalog,parseTranscript,readSelected,readBound}
