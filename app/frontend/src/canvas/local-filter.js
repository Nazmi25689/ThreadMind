import { isEnvInjectionText } from './memory.js'

// Keep the stored text untouched. Groups map 1-based model lines back to all original rows.
const WRAPPER_NOISE_RE=/^(?:#\s*(?:Files? mentioned by the user|Response annotations|Selected text)\b|<(?:send_user_message_question_reply|request_user_input)\b|@\[(?:Quote|Selection)\b)/i
export function filterRows(rows) {
  const lines=[], groups=[], seen=new Map()
  let fence=''
  for (const [i,raw] of rows.entries()) {
    let s=String(raw||'').trim()
    const role=s.match(/^(用户|AI|user|assistant)\s*[：:]\s*/i)?.[0]||''
    if(role)fence=''
    const afterRole=s.slice(role.length).trimStart()
    if(isEnvInjectionText(s)||/^(?:tool|system|developer|工具调用|系统消息)\s*[：:]/i.test(s)||WRAPPER_NOISE_RE.test(afterRole))continue
    const clean=[]
    for(const line of s.slice(role.length).split(/\r?\n/)){
      const marker=line.trimStart().match(/^(`{3}|~{3})/)?.[1]
      if(marker){if(!fence)fence=marker;else if(marker===fence)fence='';continue}
      if(fence||/^\s*(?:at .+\(.*:\d+:\d+\)|File ".+", line \d+|Traceback \(most recent call last\)|data:image\/|\[仅附件|<image\b|\d{4}-\d\d-\d\d[ T]\S+\s+\[?(?:INFO|DEBUG|TRACE|ERROR)\b)/i.test(line))continue
      if(line.length>600 && (/^\s*[{[]/.test(line)||/^[A-Za-z0-9+/=]+$/.test(line.trim())))continue
      clean.push(line)
    }
    const body=clean.join('\n').trim()
    if(!body||/^(?:好的[，, ]*已记录|谢谢|收到|辛苦了|thanks)[。！!\s]*$/i.test(body))continue
    s=role+body
    if(seen.has(s)){groups[seen.get(s)].push(i);continue}
    seen.set(s,lines.length)
    lines.push(s)
    groups.push([i])
  }
  return {lines,groups}
}

export function mapIdeas(items,groups) {
  return items.map(item=>({...item,lines:[...new Set(item.lines.flatMap(n=>{
    if(!Number.isInteger(n)||!groups[n-1])throw Error('提取结果缺少原文依据')
    return groups[n-1].map(i=>i+1)
  }))].sort((a,b)=>a-b)}))
}
