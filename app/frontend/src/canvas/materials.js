import {classifyCard,isEnvInjectionText} from './memory.js'

const explicit=/参赛(?:材料|案例|留痕|证据|作品|素材|记录)|(?:比赛|初赛|复赛|决赛|答辩)(?:用的?|的)?(?:素材|材料|留痕|证据|截图|报告|PPT|视频)|路演稿/i
const trail=/留痕|实拍图|证据留档|截图归档|互审报告|(?:^|\/)evidence\//i
const clean=s=>String(s??'').replaceAll('\\','/').trim()
const short=s=>s.replace(/\s+/g,' ').slice(0,120)
const folder=s=>s.match(/(?:^|[^\w])evidence\/([^\/\s，。；（）()]+)/i)?.[1]?.toLowerCase()

// Avoid rescanning long imported transcripts on every canvas redraw.
const chatCache=new WeakMap()
function matches(chat,i){
  let rows=chatCache.get(chat)
  if(!rows)chatCache.set(chat,rows=[])
  if(rows[i]?.text!==chat[i]){
    const text=chat[i]
    rows[i]={text,hit:explicit.test(text)||trail.test(clean(text))}
  }
  return rows[i].hit
}

// A derived index: keep original records and their review states untouched.
export function materials(p){
  const candidates=[]
  function add(text,source,title='',extra='',group=''){
    const s=clean(text)
    if(!s||isEnvInjectionText(s)||(!explicit.test(s)&&!trail.test(s)))return
    if(!trail.test(s)&&/(准备推进|后续考虑|计划制作|待制作|尚未开始).{0,30}(材料|素材|PPT)/i.test(s))return
    candidates.push({s,source,title,extra,key:group||folder(s),direct:explicit.test(s)})
  }
  const covered=new Set()
  for(const [id,c] of Object.entries(p.cards||{})){
    if(c.materialIndex)continue
    const kind=classifyCard(c)
    if(kind==='source')continue
    if(kind==='history'||explicit.test(c.title+' '+c.summary)||trail.test(clean(c.summary)))
      for(const ref of c.refs||[])covered.add(ref.join(':'))
    if(kind==='history')continue
    add(c.title+' '+c.summary,{id,label:[c.origin||'画布',c.state,c.sourceSession].filter(Boolean).join(' · ')},c.title,c.summary)
  }
  for(const h of p.handoffs||[]){
    const label=[h.agentName||h.agent,'交接',h.stage,h.at?.slice(0,10)].filter(Boolean).join(' · ')
    const rows=[...(h.completed||[]),...(h.changedFiles||[]),...(h.verified||[]),h.currentTask].map(clean)
    const folders=new Set(rows.map(folder).filter(k=>k&&!k.endsWith('.zip')))
    const group=folders.size===1?[...folders][0]:''
    for(const text of rows){
      if(group&&text===clean(h.currentTask)&&!folder(text))continue
      add(text,{label,handoff:h.id},short(text),text.length>120?text:'',group)
    }
  }
  for(const [k,chat] of (p.chats||[]).entries()){
    for(let i=1;i<chat.length;i++){
      if(!matches(chat,i)||covered.has(k+':'+(i-1)))continue
      add(chat[i],{label:'对话 · '+chat[0]+' · 第 '+i+' 条',chat:k,line:i-1})
    }
  }
  const contest=/比赛|参赛|竞赛|大赛|初赛|决赛/.test([p.name,...p.topics||[]].join(' '))||candidates.some(x=>x.direct)
  if(!contest)return []
  const groups=new Map()
  for(const {s,source,title,extra,key} of candidates){
    const pos=s.search(explicit)>=0?s.search(explicit):s.search(trail)
    const name=title||(!explicit.test(s)&&key?'素材目录 · '+key:short(s.slice(Math.max(0,pos-26))))
    const index=key?'folder:'+key:'text:'+s
    if(!groups.has(index))groups.set(index,{title:name,sources:[],notes:[]})
    const g=groups.get(index)
    const note=source.chat!==undefined?s.slice(Math.max(0,pos-80),pos+250):name===g.title?extra:s
    if(note&&!g.notes.includes(note))g.notes.push(note)
    if(!g.sources.some(x=>x.label===source.label&&x.handoff===source.handoff&&x.id===source.id&&x.chat===source.chat))g.sources.push(source)
  }
  return [...groups.values()]
}


// One ordinary canvas card links to the live source groups. Never overwrite user edits.
export function ensureMaterialCard(p){
  if(!p?.cards||p.dismissedMaterials||Object.values(p.cards).some(c=>c.materialIndex||c.title==='参赛材料'))return false
  const groups=materials(p)
  if(!groups.length)return false
  const source=groups.flatMap(g=>g.sources).find(s=>s.id)
  const c=source?p.cards[source.id].c:0
  let id='material_index'
  while(Object.hasOwn(p.cards,id))id+='_'
  p.cards[id]={c,title:'参赛材料',type:'资料',state:'待确认',refs:[],materialIndex:true,
    summary:'汇集项目中的参赛案例、交接记录和对话出处，随项目内容更新。'}
  return true
}
