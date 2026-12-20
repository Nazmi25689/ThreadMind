import {stages,technical} from './project-overview.js'
import { sensitiveLines } from './memory.js'

export const questions = [
  '我们为什么要开发这个项目？','最初的方案是什么？','期间否决了哪些方案，为什么？',
  '目前已经完成了什么？','哪些问题还没有解决？','修改一个核心决定会影响什么？','每个结论的原话依据在哪里？',
]

// Local retrieval only. Keep navigation keys and session names out of the model payload.
export function collectEvidence(p, question, selected = '') {
  const timeline=/演变|演进|过程|历程|阶段|从.*到|最开始|变化/.test(question)
  const early = timeline || /最初|为什么要|由来|初衷|起因/.test(question)
  const progress = timeline || /目前|进度|完成|还没|待办|下一步|现状/.test(question)
  const impact = /影响|修改|变更|改动/.test(question)
  const intent = [
    [early,/痛点|初衷|最初|原来|起因|我想做|目标|缘起|第一版|初版/],
    [/否决|放弃|废弃|推翻/.test(question),/否决|不做|放弃|砍掉|作废|推翻|淘汰|换成|取消/],
    [/还没|待办|未解决|下一步/.test(question),/待办|未解决|下一步|卡住|阻塞|待验证|尚未|未完成/],
    [/完成|进度|现状/.test(question),/已完成|通过|实现了|已修复|已验证|进展/],
    [impact,/依赖|影响|决策|决定|约束|锁定|冲突/],
    [/依据|结论|原话/.test(question),/确认|决定|结论|选定|采用/],
  ].filter(([active])=>active)
  const terms = new Set()
  for (const word of question.toLowerCase().match(/[a-z0-9_-]+|[\u3400-\u9fff]+/g) || []) {
    if (/^[a-z0-9_-]/.test(word)) terms.add(word)
    else for (let i=1;i<word.length;i++) terms.add(word.slice(i-1,i+1))
  }
  if(terms.size===0 && question.trim().length===1) terms.add(question.trim())
  for (const word of ['我们','什么','哪些','这个','项目','怎么','如何','是否','哪里','的是','为什么','为什','么要']) terms.delete(word)
  const score = text => {
    const lower = text.toLowerCase()
    let rank = 0
    for (const term of terms) if (lower.includes(term)) rank += term.length>2 ? 4 : 1
    for (const [,pattern] of intent) if (pattern.test(text)) rank += 5
    return rank
  }
  const groups = [[],[],[]]
  const add = (group, label, text, bonus, link={}) => {
    if (!text.trim() || sensitiveLines([label,text]).length) return
    groups[group].push({label:label.slice(0,110),text:text.slice(0,420),rank:score(label+' '+text)+bonus,...link})
  }
  const linked = new Set()
  const related = new Map()
  for (const [a,b,label] of p.edges || []) {
    if (!p.cards[a] || !p.cards[b]) continue
    if (a===selected) linked.add(b)
    if (b===selected) linked.add(a)
    if (!impact && a!==selected && b!==selected) continue
    for (const id of [a,b]) {
      if (!related.has(id)) related.set(id,[])
      related.get(id).push(p.cards[a].title+' → '+label+' → '+p.cards[b].title)
    }
  }
  const refs = new Map()
  for (const [id,c] of Object.entries(p.cards)) {
    if(technical(c.title) || c.type==='会话')continue
    const label = [id===selected?'选中卡片':'卡片',p.topics?.[c.c],c.branch,c.type,c.locked?'已锁定':c.state].filter(Boolean).join(' · ')
    const text = [c.title,c.summary,...(related.get(id)||[]).slice(0,3)].filter(Boolean).join('\n')
    const bonus = id===selected ? 100 : linked.has(id) ? 12 : 0
    const relevance=score(label+' '+text)+bonus
    if(relevance || progress || early || impact) add(0,label,text,bonus,{id})
    for (const [k,i] of c.refs||[]) {
      const key = k+':'+i
      if(relevance>0) refs.set(key,Math.max(refs.get(key)||0,relevance+1))
    }
  }
  for (const limit of p.limits||[]) if(impact || score(limit) || /红线|约束/.test(question)) add(2,'项目红线',limit,impact?12:0)
  for (const [name,agent] of Object.entries(p.agents||{})) {
    for (const t of [agent,...(agent.tasks||[])]) {
      const text = [t.currentTask,...(t.completed||[]).map(s=>'已完成 '+s),...(t.nextSteps||[]).map(s=>'下一步 '+s)].filter(Boolean).join('\n')
      const label=['进度',name,t.taskName,t.updatedAt].filter(Boolean).join(' · ')
      if (progress || score(label+' '+text)) add(2,label,text,progress?6:0)
    }
  }
  const milestones=stages(p).history
  if(timeline && milestones.length){
    const size=Math.min(6,milestones.length)
    for(let i=0;i<size;i++){
      const h=milestones[Math.round(i*(milestones.length-1)/Math.max(size-1,1))]
      add(2,'阶段记录 · '+h.when+' · '+h.name,h.text,80-i)
    }
  }
  for (const [k,chat] of p.chats.entries()) {
    for (let i=0;i<chat.length-1;i++) {
      const raw=chat[i+1]
      if(technical(raw))continue
      const bonus=refs.get(k+':'+i)||0
      const label=['原话',p.meta?.[k]?.[i],'对话 '+(k+1),'第 '+(i+1)+' 行'].filter(Boolean).join(' · ')
      let best='', weight=-1
      for(let start=0;start<raw.length;start+=360){
        const part=raw.slice(start,start+420)
        const value=score(part)
        if(value>weight){best=part;weight=value}
        if(start+420>=raw.length) break
      }
      if (weight>0 || bonus || early || progress) {
        add(1,label,best,bonus+(early ? 1/(k+1) : (k+1)/(p.chats.length+1)),{k,i})
      }
    }
  }
  for(const group of groups) {
    if (!early) group.reverse()
    group.sort((a,b)=>b.rank-a.rank)
  }
  const items=[]
  // Mix cards, direct quotations and checkpoints so a large source cannot crowd out other types.
  for(let i=0;i<18 && items.length<18;i++){
    for(const group of groups) if(group[i] && items.length<18) items.push(group[i])
  }
  return items
}
