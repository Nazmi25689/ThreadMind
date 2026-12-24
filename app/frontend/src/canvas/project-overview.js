import {classifyCards, isSourceOnlyCard} from './memory.js'

export function technical(text) {
  return /^(?:(?:用户|AI|assistant|user)\s*[:：]\s*)?(?:<(?:send_user_message|request_user_input|tool_|function_|environment_context|permissions |turn_aborted)|# (?:Files? mentioned|Selected text|AGENTS\.md instructions)|@\[(?:Quote|Selection))/i.test(String(text||'').trim())
}

export function reviewGroups(cards) {
  const buckets=classifyCards(cards)
  const locked=new Set(Object.values(cards).filter(c=>c?.locked).map(c=>String(c.title||'').trim().toLowerCase()))
  const groups=[[],[],[]]
  for(const entry of [...buckets.pending,...buckets.review].reverse()){
    const {id,card:c,bucket}=entry
    const conflict=c.locked || locked.has(String(c.title||'').trim().toLowerCase())
    const automatic=id.startsWith('inc_') || technical(c.title)
    const index=conflict ? 0 : automatic ? 2 : bucket==='review' || entry.state==='探索中' ? 1 : 0
    groups[index].push({...entry,conflict})
  }
  groups[0].sort((a,b)=>Number(b.conflict)-Number(a.conflict) ||
    Number(/决策|约束|决定/.test(b.card.type))-Number(/决策|约束|决定/.test(a.card.type)))
  return groups
}

// Presentation only. Never write inferred decisions back to the memory store.
export function decisionSections(project){
  const cards=project.cards||{}
  const [proposals,explore,archive]=reviewGroups(cards)
  const buckets=classifyCards(cards)
  const active=new Map([...buckets.redlines,...buckets.consensus,...proposals,...explore,...archive].map(e=>[e.id,e]))
  const key=s=>String(s||'').trim().normalize('NFKC').toLowerCase()
  const locks=new Map()
  for(const e of buckets.redlines){
    const title=key(e.card.title)
    if(!title)continue
    if(!locks.has(title))locks.set(title,[])
    locks.get(title).push(e)
  }
  const required=new Map(),linked=new Set()
  function flag(e,reason,other){
    if(required.has(e.id))return
    required.set(e.id,{...e,reason,other,conflict:!!other||e.card.locked})
  }
  for(const [from,to,rel] of project.edges||[]){
    if(from===to||!/^(冲突|矛盾|conflict)$/i.test(String(rel).trim()))continue
    const a=active.get(from),b=active.get(to)
    if(!a||!b)continue
    const [target,other]=a.bucket==='pending'||a.bucket==='review'?[a,b]:[b,a]
    flag(target,'两条记忆存在冲突',other)
    linked.add(other.id)
  }
  for(const e of active.values()){
    const c=e.card
    const other=locks.get(key(c.title))?.find(o=>o.id!==e.id&&key(o.card.summary)!==key(c.summary))
    if(other&&!linked.has(e.id)){
      flag(e,'与锁定内容不一致',other)
      linked.add(other.id)
    }else if(c.locked&&['pending','review'].includes(e.bucket))flag(e,'锁定内容尚未生效')
  }
  for(const e of [...proposals,...explore]){
    const c=e.card
    if(linked.has(e.id)||e.state==='探索中'||technical(c.title)||e.id.startsWith('inc_'))continue
    const title=String(c.title||'').trim(),summary=String(c.summary||'').trim()
    const text=title+' '+summary
    const request=/(?:需要?|等待|请|待)(?:由)?(?:用户|你|本人)(?:来)?(?:拍板|决定|选择|确认|裁决)|待拍板|等待确认方案|待决策/
    const direct=request.test(title)||request.test(summary.slice(0,18))||
      (/^(决策|约束|决定|问题|待办)$/.test(c.type)&&request.test(summary))
    const resolved=/无需|不需要|已确认|已决定|已拍板|已经确认|不必|已解决|不再需要|取消请求/.test(text)
    if(c.needsDecision===true||(direct&&!resolved))
      flag(e,'明确请求你决定')
  }
  const rest=[...proposals,...explore,...archive].filter(e=>!required.has(e.id))
  const auto=e=>e.id.startsWith('inc_')||technical(e.card.title)
  return [[...required.values()],rest.filter(e=>!auto(e)),rest.filter(auto)]
}

const compact=s=>String(s||'').replace(/[\r\n\s]+/g,' ').trim()
export function stages(p) {
  const log=[...(p.handoffs||[])].reverse().filter(h=>h.currentTask||h.completed?.length)
    .sort((a,b)=>String(b.at||'').localeCompare(String(a.at||'')))
  const tasks=Object.values(p.agents||{}).flatMap(a=>[a,...(a.tasks||[])]).filter(t=>t.currentTask)
    .sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||'')))
  // Agent timestamps also change on sync or status updates, without a new project milestone.
  const latest=log[0] || tasks[0]
  const cards=Object.entries(p.cards||{}).reverse().filter(([id,c])=>!id.startsWith('inc_')&&!technical(c.title)&&!isSourceOnlyCard(c)).map(([,c])=>c)
  const now=latest?.currentTask || cards.find(c=>c.state==='执行中')?.title
  const done=latest?.completed?.[0] || (!latest&&cards.find(c=>c.state==='已完成')?.title)
  const next=latest?.nextSteps?.[0] || (!latest&&cards.find(c=>c.type==='待办'&&/^(已确认|执行中)$/.test(c.state))?.title)
  const history=[]
  for(const h of log){
    const name=h.taskName||h.stage||'项目进展'
    if(history.at(-1)?.name===name)continue
    history.push({name,when:String(h.at||'').slice(0,10),text:compact(h.currentTask||h.completed?.[0])})
  }
  return {now:compact(now),done:compact(done),next:compact(next),history}
}

// A projection for navigation only. Never persist inferred paths or replace a user's branches.
const themes=[
  ['画布与交互',/画布|布局|节点|气泡|界面|交互|缩放|配色|\bUI\b|侧栏|弹窗/i],
  ['记忆与整理',/记忆|整理|检索|原话|回溯|问答|卡片|提取|分类/],
  ['协作与同步',/同步|交接|接入|工作区|MCP|Agent|Codex|反重力|会话/i],
  ['模型与用量',/模型|额度|用量|token|API|网关|推理|密钥/i],
  ['比赛与材料',/比赛|报名|答辩|参赛|路演|评委|赛题|获奖|计划书|奖项|演示/],
  ['开发与验证',/打包|版本|测试|修复|构建|排错|安装|部署|报错|代码/],
  ['选题与需求',/痛点|定位|选题|方向|需求|用户群|调研|竞品|方案/],
]
export function projectPaths(cards,groups) {
  const paths=new Map()
  for(const ids of groups){
    if(ids.length<16)continue
    const byTheme=new Map()
    for(const id of ids){
      const c=cards[id]
      if(c.branch?.trim())continue
      const match=text=>themes.find(([,pattern])=>pattern.test(text))?.[0]
      const theme=isSourceOnlyCard(c)||technical(c.title)?'来源与记录':
        match(c.title)||match(c.summary)||match(c.sourceSession)||'其他讨论'
      if(!byTheme.has(theme))byTheme.set(theme,[])
      byTheme.get(theme).push(id)
    }
    for(const [theme,keys] of byTheme){
      const byKind=new Map()
      for(const id of keys){
        const c=cards[id]
        const kind=technical(c.title)?'工具记录':c.type==='会话'?'会话索引':
          /已否决|已替代|暂缓/.test(c.state)?'历史方案':
          c.locked||/已确认|已完成|执行中/.test(c.state)?'已定与进展':
          /决策|决定|约束|规则|要求/.test(c.type)?'决策与约束':
          /问题|待办|痛点/.test(c.type)?'问题与待办':'想法与讨论'
        const path=keys.length>7?theme+'/'+kind:theme
        if(!byKind.has(path))byKind.set(path,[])
        byKind.get(path).push(id)
      }
      for(const [path,members] of byKind){
        const counts=new Map()
        for(const id of members){
          const c=cards[id]
          const session=compact(c.sourceSession).replace(/[/／]/g,' · ').slice(0,24)
          counts.set(session,(counts.get(session)||0)+1)
        }
        const frequent=[...counts].filter(([name,n])=>name&&n>1).sort((a,b)=>b[1]-a[1]).slice(0,6).map(([name])=>name)
        for(const id of members){
          const session=compact(cards[id].sourceSession).replace(/[/／]/g,' · ').slice(0,24)
          paths.set(id,members.length>12&&frequent.length ? path+'/'+(frequent.includes(session)?session:'其他来源') : path)
        }
      }
    }
  }
  return paths
}

// Show substantive groups before generic discussion or tool records.
export function orderBranches(tree) {
  const priority=n=>n.title==='来源与记录'?3:n.title==='其他讨论'?2:n.inferred?1:0
  for(const topic of tree.root.children){
    if(!topic.grouped)continue
    topic.children.sort((a,b)=>priority(a)-priority(b)||b.count-a.count)
  }
}

// Presentation only. Read-only timeline summarizing active redlines, consensus and decision evolutions.
export function decisionTimeline(project) {
  const cards = project?.cards || {}
  const buckets = classifyCards(cards)
  const redlines = buckets.redlines.map(({ id, card }) => ({
    id,
    title: compact(card.title),
    summary: compact(card.summary),
    state: card.state || '已确认',
    type: card.type || '约束',
  }))
  const confirmed = buckets.consensus.map(({ id, card }) => ({
    id,
    title: compact(card.title),
    summary: compact(card.summary),
    state: card.state || '已确认',
    type: card.type || '决策',
  }))
  const evolutions = []
  const seen = new Set()
  for (const [from, to, rel] of project?.edges || []) {
    const label = String(rel || '').trim()
    if (!/^(替代|取代|冲突|矛盾|有冲突)$/i.test(label)) continue
    const a = cards[from], b = cards[to]
    if (!a || !b || isSourceOnlyCard(a) || isSourceOnlyCard(b)) continue
    const key = [from, to, label].join(':')
    if (seen.has(key)) continue
    seen.add(key)
    evolutions.push({
      id: from,
      peerId: to,
      kind: label,
      title: compact(a.title),
      peerTitle: compact(b.title),
      state: a.state || '未标记',
      reason: compact(a.reviewReason || b.reviewReason || ''),
    })
  }
  for (const [id, c] of Object.entries(cards)) {
    if (isSourceOnlyCard(c)) continue
    if (Array.isArray(c.trail) && c.trail.length) {
      evolutions.push({
        id,
        kind: '试改',
        title: compact(c.title),
        state: c.state || '未标记',
        reason: c.trail.slice(-2).map((t) => compact(t.title || t)).filter(Boolean).join(' → '),
      })
    }
  }
  for (const { id, card, state } of buckets.history) {
    if (evolutions.some((e) => e.id === id && /^(替代|取代|冲突|矛盾|有冲突)$/.test(e.kind))) continue
    evolutions.push({
      id,
      kind: state || '历史',
      title: compact(card.title),
      state: state || '历史',
      reason: compact(card.reviewReason || card.summary || '').slice(0, 120),
    })
  }
  return { redlines, confirmed, evolutions }
}

export function branchRelations(node,tree,p) {
  if(!node?.parent)return []
  const groupOf=new Map(), sessions=new Map()
  for(const sibling of node.parent.children){
    if(sibling.kind!=='branch' && sibling.kind!=='topic')continue
    const chats=new Set()
    function walk(n){
      if(n.kind==='card'){
        groupOf.set(n.id,sibling)
        for(const [k] of p.cards[n.id]?.refs||[])chats.add(k)
      }
      n.children.forEach(walk)
    }
    walk(sibling)
    sessions.set(sibling,chats)
  }
  const linked=new Map()
  for(const [a,b,label] of p.edges){
    const x=groupOf.get(a),y=groupOf.get(b)
    const peer=x===node?y:y===node?x:null
    if(!peer || peer===node || !tree.all.has(peer.id))continue
    if(!linked.has(peer))linked.set(peer,{peer,label:label||'关联',count:0,direct:true,from:a,to:b,outgoing:x===node})
    linked.get(peer).count++
  }
  for(const [peer,chats] of sessions){
    if(peer===node || linked.has(peer))continue
    const count=[...chats].filter(k=>sessions.get(node)?.has(k)).length
    if(count)linked.set(peer,{peer,label:'共同对话',count,direct:false})
  }
  return [...linked.values()].sort((a,b)=>Number(b.direct)-Number(a.direct)||b.count-a.count)
}
