import {collectEvidence,questions} from './question-evidence.js'
import {sensitiveLines} from './memory.js'

export function installQuestions({$,esc,project,selected,model,ask,act,onStateChange}) {
  const container=$('#tm-chat')
  const panel=$('#ask-panel')
  const body=$('#ask-body') || panel
  const input=$('#ask-input')
  const form=$('#ask-form')
  const submit=$('#ask-submit') || form.querySelector('button')
  const content=$('#ask-content')
  const prompts=$('#ask-prompts')
  const statusEl=$('#ask-status')
  let owner, turns=[], busy=false, generation=0

  function emitState(){
    const chatting=turns.length>0
    if(container){
      container.classList.toggle('is-chatting',chatting)
      container.classList.toggle('is-thinking',busy)
    }
    onStateChange?.({chatting,thinking:busy})
  }
  function status(){
    if(statusEl){
      statusEl.textContent=owner?.localOnly?'仅本地 · 不发送项目资料':model()?
        model()+' · 发送时附带相关项目摘录及最近 3 轮问答':'尚未接入模型'
    }
    if(submit) submit.disabled=busy
    if(input) input.placeholder=turns.length?'继续追问，按 Enter 发送…':'问思绪，项目进展到哪了？'
  }
  function examples(){
    if(!prompts || !owner) return
    const threadmind=/思绪|threadmind/i.test(owner.name) ||
      Object.values(owner.cards||{}).some(c=>/思绪|threadmind/i.test(c.title))
    const list=questions.map((q,i)=>i===0 && threadmind?'我们为什么要开发思绪？':q)
    prompts.innerHTML=list.map(q=>'<button type="button" class="ask-chip" data-example>'+esc(q)+'</button>').join('')
    prompts.hidden=false
  }
  function clear(){
    generation++
    busy=false
    turns=[]
    if(input) input.value=''
    if(content) content.replaceChildren()
    examples()
    status()
    emitState()
  }
  function scrollToEnd(){
    if(body) body.scrollTop=body.scrollHeight
  }
  function render(){
    if(prompts) prompts.hidden=turns.length>0
    status()
    emitState()
    if(!content) return
    content.innerHTML=turns.map((t,i)=>{
      const answer=t.answers?.map(row=>'<p>'+esc(row.text)+row.sources.map(n=>
        '<button type="button" class="ask-cite" data-cite="'+i+':'+(n-1)+'" aria-label="查看依据 '+n+'">['+n+']</button>').join('')+'</p>').join('')
      const controls=t.setup?'<button type="button" class="green" data-config>接入模型</button>':
        t.retry?'<button type="button" class="green" data-retry="'+i+'">重试</button>':''
      return '<div class="ask-user">'+esc(t.question)+'</div><div class="ask-reply">'+
        (answer||'')+(t.note?'<p class="dim">'+esc(t.note)+'</p>':'')+controls+
        '<div class="ask-proof" hidden></div></div>'
    }).join('')
    scrollToEnd()
  }
  async function send(){
    const raw=input?.value.trim() || ''
    if(!raw || busy || owner!==project()) return
    const history=turns.filter(t=>t.answers?.length).slice(-3).map(t=>({
      question:t.question,answer:t.answers.map(a=>a.text).join(' ').slice(0,800),
    })).filter(t=>!sensitiveLines([t.answer]).length)
    const t={question:raw}
    turns.push(t)
    input.value=''
    if(owner.localOnly) t.note='项目处于仅本地模式。未发送问题或资料。'
    else if(!model()){ t.note='请先接入模型，再发送问题。'; t.setup=true }
    else if(sensitiveLines([raw]).length) t.note='问题可能包含敏感信息，修改后再发送。'
    if(t.note){
      input.value=raw
      render()
      try { input.focus({preventScroll:true}) } catch {}
      return
    }
    const rev=++generation
    busy=true
    t.note='正在思考…'
    render()
    try{
      const follow=/^(那|它|这|还有|为什么呢|继续|展开|详细|再|具体|然后|上面|刚才)|^.{1,8}$/.test(raw)
      const query=follow && history.length?history.at(-1).question+' '+raw:raw
      t.items=collectEvidence(owner,query,selected())
      const result=await ask(raw,t.items.map(({label,text})=>({label,text})),history)
      if(rev!==generation || owner!==project()) return
      if(!result.ok) throw Error()
      t.answers=result.answers
      t.note=result.missing
    }catch{
      t.note='没有收到有效回答，请检查模型连接后重试。'
      t.retry=true
    }finally{
      if(rev===generation){
        busy=false
        render()
        try { input.focus({preventScroll:true}) } catch {}
      }
    }
  }
  form?.addEventListener('submit',e=>{
    e.preventDefault()
    send()
  })
  $('#ask-new')?.addEventListener('click',()=>{
    clear()
    try { input?.focus({preventScroll:true}) } catch {}
  })
  $('#ask-examples')?.addEventListener('click',()=>{
    if(!prompts) return
    if(prompts.hidden){
      examples()
      if(body) body.scrollTop=body.scrollHeight
    } else {
      prompts.hidden=true
    }
  })
  panel?.addEventListener('click',e=>{
    const b=e.target.closest('button')
    if(!b || owner!==project()) return
    if(b.hasAttribute('data-example')){
      if(!busy){ input.value=b.textContent; send() }
    } else if(b.hasAttribute('data-config')){
      act('aiConfig')
    } else if(b.dataset.retry!=null){
      if(!busy){ input.value=turns[b.dataset.retry].question; send() }
    } else if(b.dataset.cite){
      const [index,n]=b.dataset.cite.split(':')
      const {label,text,id,k,i}=turns[index].items[n]
      const proof=b.closest('.ask-reply').querySelector('.ask-proof')
      proof.hidden=!proof.hidden && proof.dataset.n===n
      proof.dataset.n=n
      const jump=id && owner.cards[id]?'card:'+id:k!=null && owner.chats[k]?.[i+1]?.includes(text)?'chat:'+k+':'+i:''
      proof.innerHTML='<small>'+esc(label)+'</small><p>'+esc(text)+'</p>'+
        (jump?'<button type="button" class="green" data-jump="'+esc(jump)+'">'+(id?'查看卡片':'查看原话')+'</button>':'')
      if(!proof.hidden) proof.scrollIntoView?.({block:'nearest'})
    } else if(b.dataset.jump){
      const [,key,line]=b.dataset.jump.split(':')
      if(line!=null ? owner.chats[key]?.[+line+1] : owner.cards[key]) act(b.dataset.jump)
    }
  })
  return {
    sync(visible){
      if(owner!==project()){
        const p=project()
        const same=owner && (p.id ? owner.id===p.id : !owner.id && owner.name===p.name)
        owner=p
        if(!same) clear()
      }
      if(visible){
        status()
        if(!turns.length && prompts && !prompts.children.length) examples()
        emitState()
      }
    },
    invalidate(){
      const draft=input?.value || ''
      clear()
      if(input) input.value=draft
    },
    isChatting(){
      return turns.length>0
    },
  }
}
