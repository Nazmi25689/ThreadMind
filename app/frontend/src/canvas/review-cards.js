import {classifyCard} from './memory.js'

export const relations=['重复','替代','冲突','依赖','补充','归类','归档']
export function validateProposals(suggestions,cards) {
  if(!Array.isArray(suggestions)||suggestions.length>20)throw Error('整理建议数量无效')
  const seen=new Set()
  return suggestions.map(s=>{
    const {action,from,to,reason}=s||{}
    const a=cards[from],b=cards[to]
    const archive=action==='归档'
    if(!relations.includes(action)||!Number.isInteger(from)||!a||
       (!archive&&(!Number.isInteger(to)||!b||from===to))||
       (!a.changed&&(archive||!b.changed))||typeof reason!=='string'||!reason.trim()||reason.length>200)
      throw Error('模型引用了无效的卡片或建议')
    if((['重复','替代','归类','归档'].includes(action)&&a.locked)||
       (['重复','替代'].includes(action)&&(!b.confirmed||(action==='重复'&&b.locked)))||
       (action==='归类'&&a.topic===b.topic))throw Error('建议不满足锁定或确认条件')
    const key=[action,from,archive?'':to].join(':')
    if(seen.has(key))throw Error('模型重复提交了建议')
    seen.add(key)
    return {action,from,...(archive?{}:{to}),reason:reason.trim()}
  })
}

function compact(c,topics) {
  const bucket=classifyCard(c)
  if(bucket==='source'||bucket==='history')return null
  return {title:String(c.title||'').slice(0,80),summary:String(c.summary||'').slice(0,320),
    topic:String(topics[c.c]||'未分类').slice(0,60),type:String(c.type||'想法').slice(0,24),
    state:String(c.state||'未标记').slice(0,16),locked:c.locked===true,confirmed:bucket==='consensus'||bucket==='redline'}
}

// Local change marker. No message text, API key, paths or evidence are put into a batch.
function stamp(card){
  let h=2166136261
  for(const ch of JSON.stringify(card))h=Math.imul(h^ch.codePointAt(0),16777619)
  return h>>>0
}
export function reviewBatch(p,topics){
  const fresh=[],known=[]
  for(const [id,c] of Object.entries(p.cards)){
    const card=compact(c,topics)
    if(!card)continue
    const changed=p.reviewed?.[id]!==stamp(card)
    ;(changed?fresh:known).push({id,card:{...card,changed}})
  }
  const batch=fresh.slice(0,16)
  const group=new Set(batch.map(x=>x.card.topic))
  const ids=new Set(batch.map(x=>x.id))
  const neighbors=new Set()
  for(const [a,b] of p.edges||[]){
    if(ids.has(a))neighbors.add(b)
    if(ids.has(b))neighbors.add(a)
  }
  const score=x=>Number(x.card.locked)+2*Number(group.has(x.card.topic))+3*Number(neighbors.has(x.id))
  if(batch.length)batch.push(...known.sort((a,b)=>score(b)-score(a)).slice(0,8))
  return {pending:fresh.length,ids:batch.map(x=>x.id),cards:batch.map(x=>x.card)}
}

function normKey(s) {
  return String(s || '')
    .normalize('NFKC')
    .replace(/[\r\n\s]+/g, ' ')
    .replace(/[。.!！?？；;，,、：:\s]+$/g, '')
    .trim()
    .toLowerCase()
}

export function localReview(batch) {
  const out=[]
  const seen=new Set()
  const push=(item)=>{
    const k=[item.action,item.from,item.to].join(':')
    if(!seen.has(k)){seen.add(k);out.push(item)}
  }
  for(const [from,a] of batch.cards.entries()){
    if(!a.changed||!a.summary)continue
    const at=normKey(a.title),as=normKey(a.summary)
    if(!a.locked){
      const to=batch.cards.findIndex((b,j)=>j!==from&&b.confirmed&&!b.locked&&b.type===a.type&&b.topic===a.topic&&
        normKey(b.title)===at&&normKey(b.summary)===as&&a.summary.length<320&&a.title.length<80&&(!a.confirmed||!b.changed||j<from))
      if(to>=0){
        push({from,to,action:'重复',reason:'标题、摘要、类型与主题相同。保留两张卡的原话依据。'})
        continue
      }
    }
    const conflictIdx=batch.cards.findIndex((b,j)=>j!==from&&(b.locked||b.confirmed)&&at&&normKey(b.title)===at&&normKey(b.summary)!==as)
    if(conflictIdx>=0){
      push({from,to:conflictIdx,action:'冲突',reason:'同名但摘要不同，与已锁定/已确认卡片存在潜在冲突，请核对原话。'})
      continue
    }
    if(!a.confirmed&&!a.locked&&a.summary.length<320&&a.title.length<80){
      const dupDraft=batch.cards.findIndex((b,j)=>j!==from&&!b.confirmed&&normKey(b.title)===at&&normKey(b.summary)===as&&(!b.changed||j<from))
      if(dupDraft>=0){
        push({from,to:dupDraft,action:'补充',reason:'疑似重复草稿（双方尚未确认，先建立关联以便核对）'})
      }
    }
  }
  return out
}

export function applyReview(p,topics,batch,selected){
  const now=reviewBatch(p,topics)
  if(JSON.stringify(now)!==JSON.stringify(batch))throw Error('卡片已有变化，请重新预览。')
  const actions=validateProposals(selected,batch.cards)
  const archived=new Set()
  for(const {action,from} of actions){
    if(['重复','替代','归档'].includes(action)){
      if(archived.has(from))throw Error('同一张卡只能归档一次，请调整勾选。')
      archived.add(from)
    }
  }
  if(actions.some(s=>archived.has(s.to)||(s.action==='归类'&&archived.has(s.from))))throw Error('同一张卡不能同时作为保留和归档对象。')
  const cards={...p.cards}, edges=[...(p.edges||[])]
  for(const {action,from,to,reason} of actions){
    const a=batch.ids[from],b=batch.ids[to]
    if(action==='归类')cards[a]={...cards[a],c:p.cards[b].c}
    if(action==='重复'){
      const refs=[...(cards[b].refs||[])]
      for(const ref of cards[a].refs||[])if(!refs.some(r=>r[0]===ref[0]&&r[1]===ref[1]))refs.push(ref)
      cards[b]={...cards[b],refs}
    }
    if(archived.has(from)&&['重复','替代','归档'].includes(action))
      cards[a]={...cards[a],state:'已替代',reviewReason:reason}
    if(b&&action!=='归类'){
      const [start,end,label]=action==='替代'?[b,a,'替代']:[a,b,action]
      if(!edges.some(([x,y,l])=>x===start&&y===end&&l===label))edges.push([start,end,label])
    }
  }
  const reviewed={...p.reviewed}
  for(const id of batch.ids)reviewed[id]=stamp(compact(cards[id],topics))
  return {cards,edges,reviewed}
}
