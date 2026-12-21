// Supported message exports only. Skip tool output, system messages and non-text parts.
function lineText(message) {
  const role=message?.role || message?.author?.role
  if (!['user','assistant'].includes(role) || message.metadata?.is_visually_hidden_from_conversation) return ''
  const content=message.content
  const parts=Array.isArray(content)?content:content?.parts
  const value=typeof content==='string'?content:Array.isArray(parts)?parts.map(part=>{
    if (typeof part==='string') return part
    if (['text','input_text','output_text'].includes(part?.type) && typeof part.text==='string') return part.text
    return ''
  }).filter(Boolean).join('\n'):''
  const label=role==='user'?'用户':'AI'
  return value.split(/\r\n?|\n/).filter(s=>s.trim()).map(s=>label+'：'+s).join('\n')
}
function activeMessages(thread){
  if(Array.isArray(thread)) return thread
  if(Array.isArray(thread?.messages)) return thread.messages
  if(!thread?.mapping || !thread.current_node) return []
  const chain=[],seen=new Set()
  let key=thread.current_node
  while(key) {
    if(seen.has(key) || !Object.hasOwn(thread.mapping,key)) throw Error('会话分支不完整，请检查导出文件')
    seen.add(key)
    const node=thread.mapping[key]
    chain.push(node.message)
    key=node.parent
  }
  return chain.reverse()
}
export function conversations(name,text){
  if(!/\.(json|jsonl)$/i.test(name)) return [{name,text}]
  let records
  try {
    const raw=text.replace(/^\uFEFF/,'')
    records=/\.jsonl$/i.test(name)?raw.split(/\r?\n/).filter(s=>s.trim()).map(s=>JSON.parse(s)):JSON.parse(raw)
  } catch { throw Error('JSON 格式有误，请检查文件或稍后重试') }
  if(records?.format==='threadmind-project-v1') throw Error('请在项目菜单选择「导入项目副本」')
  const threads=Array.isArray(records) && records.some(r=>r?.mapping || Array.isArray(r?.messages))?records:[records]
  const results=[]
  for(const thread of threads){
    const lines=activeMessages(thread).map(m=>{
      if(m?.type==='response_item') return m.payload?.type==='message'?lineText(m.payload):''
      if(m?.type==='event_msg') return ''
      return lineText(m)
    }).filter(Boolean)
    if(lines.length) results.push({
      name:typeof thread.title==='string' && thread.title.trim()?thread.title.trim():name,
      id:typeof thread.id==='string'?thread.id:typeof thread.conversation_id==='string'?thread.conversation_id:'',
      text:lines.join('\n')
    })
  }
  if(!results.length) throw Error('未找到可读的用户或助手消息，请检查文件格式。未导入工具日志。')
  return results
}
