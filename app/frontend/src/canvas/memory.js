export const states=['待确认','探索中','已确认','执行中','已完成','暂缓','已否决','已替代']
const key=s=>s.trim()
const signature=lines=>JSON.stringify([...new Set(lines.map(key))].sort())
const grams=text=>{
  const s=text.slice(0,240).toLowerCase().replace(/\s/g,'')
  return new Set(Array.from({length:Math.max(0,s.length-1)},(_,i)=>s.slice(i,i+2)))
}
function score(a,b){
  let n=0
  for(const g of a) if(b.has(g)) n++
  return n<3 ? 0 : 2*n/(a.size+b.size)
}

// Keep matching local. A shared topic or an approximate match is never consent to merge.
export function candidates(project,rows,items){
  const index=Object.entries(project.cards).filter(([,c])=>c.origin!=='antigravity').map(([id,c])=>{
    const lines=c.refs.map(([k,i])=>project.chats[k][i+1])
    return {id,c,sig:signature(lines),grams:[c.title,...lines.slice(-3)].map(grams)}
  })
  for(const item of items){
    const lines=item.lines.map(n=>rows[n-1])
    const sig=signature(lines)
    const query=[item.title,...lines.slice(0,2)].map(grams)
    const matches=[]
    for(const ref of index){
      const exact=ref.sig===sig
      let similarity=exact ? 1 : 0
      if(!exact) for(const a of query) for(const b of ref.grams) similarity=Math.max(similarity,score(a,b))
      if(exact || similarity>=0.58) matches.push({id:ref.id,exact,similarity})
    }
    matches.sort((a,b)=>Number(b.exact)-Number(a.exact)||b.similarity-a.similarity)
    item.matches=matches.slice(0,4)
    const best=matches[0], card=best && project.cards[best.id]
    item.auto=!!(best?.exact && !matches[1]?.exact && !card.locked &&
      card.title===item.title && card.type===item.type && card.summary===item.summary &&
      (!card.state || card.state==='待确认'))
  }
}

export function addIdeas(p,selected,k,ai,indices){
  for(const item of selected){
    const refs=item.lines.map(n=>[k,indices?indices[n-1]:n-1])
    const target=p.cards[item.target]
    if(target && !target.locked){
      for(const [a,b] of refs){
        if(!target.refs.some(([x,y])=>a===x && b===y)) target.refs.push([a,b])
      }
      item.topic=target.c
      continue
    }
    const id='n'+crypto.randomUUID()
    p.cards[id]={c:item.topic,type:item.type,title:item.title,summary:item.summary,
      refs,origin:ai?'api':'offline',state:item.accepted && states.includes(item.suggestion)?item.suggestion:'待确认'}
    if(item.related && p.cards[item.related]) p.edges.push([id,item.related,'相关'])
  }
}
export function sensitiveLines(rows) {
  const pattern=/(?:-----BEGIN (?:[A-Z ]+)?PRIVATE KEY-----|\b(?:sk-|ghp_|github_pat_)[\w-]{12,}|\bBearer\s+[\w.-]{8,}|(?:api[_ -]?key|password|secret|access[_-]?token|密码|密钥)\s*["']?\s*[:：=]\s*["']?[^\s"']{4,}|(?:^|\D)1[3-9]\d{9}(?!\d)|[\w.+-]+@[\w-]+\.[\w.-]+)/i
  return rows.flatMap((s,i)=>pattern.test(s)?[i+1]:[])
}
