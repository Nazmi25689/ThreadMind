import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {callToolAsync} from '../server/mcp-server.mjs'
import {Readable} from 'node:stream'
import {createMiddleware} from '../server/ai-middleware.mjs'

const db=new DatabaseSync(':memory:')
db.exec('CREATE TABLE workspace(id INTEGER PRIMARY KEY,body TEXT)')
const note=(title,summary,state='待确认',type='想法')=>({title,summary,state,type})
const p={name:'脱敏验收',cards:{
  place:{...note('票据识别','必须在本机离线运行','已确认','约束'),locked:true},
  age:note('保存期限','最多保留七天','已确认','约束'),
  format:note('文件格式','只允许导出 CSV','已确认','约束'),
  cloud:note('远程服务','把图片提交给第三方','已替代'),
  idea:note('识别流程','先校对再入账'),
  copy:note('识别流程','先校对再入账'),
  other:note('票据','留存原始凭证'),
  noise:note('其他问题','复核检查结果'),
  target:note('批量录入','核验后写入'),
  risk:note('免审','跳过核验','已否决'),
  hidden:note('无关二跳','演示素材'),
},edges:[['place','cloud','取代'],['target','risk','矛盾'],['risk','hidden','冲突']]}
const save=()=>db.prepare('INSERT OR REPLACE INTO workspace VALUES(1,?)').run(JSON.stringify({data:{projects:[p]}}))
save()
async function read(task,opts={},scores){
  const r=await callToolAsync(db,'threadmind_get_context',{project:p.name,task,semantic:!!scores,...opts},async()=>scores)
  assert.ok(!r.isError)
  assert.ok(r.content[0].text.length<=6000)
  return JSON.parse(r.content[0].text)
}
const first=await read('票据识别',{limit:1})
assert.deepEqual(first.constraints.map(c=>c.id),['place','age','format'])
assert.ok([...first.matches,...first.supplements||[]].some(c=>c.id==='cloud'&&c.bucket==='history'))
assert.ok(first.coverage.conflicts)
const sem=await read('无接触收款',{limit:1},new Map([['target',.91]]))
assert.ok(sem.supplements?.some(c=>c.id==='risk'&&c.bucket==='history'))
assert.equal(sem.total,2)
assert.equal((await read('气象观测结果')).total,0)
assert.equal((await read('动物普查结果')).total,0)
assert.equal((await read('检查结果')).matches[0].id,'noise')
const pages=[]
let offset=0
do{
  const result=await read('票据识别流程',{limit:2,offset},new Map([['copy',.99]]))
  pages.push(...result.matches.map(m=>m.id))
  offset=result.page.nextOffset
}while(offset)
assert.equal(pages.length,new Set(pages).size)
assert.deepEqual(new Set(pages),new Set(['idea','copy','other','cloud']))
assert.ok(['idea','copy'].includes(pages.at(-1)))
assert.equal(db.prepare('SELECT total_changes() n').get().n,1)
for(let i=0;i<6;i++){
  p.cards['legacy'+i]=note('旧服务'+i,'送往云服务器','已否决')
  p.edges.push(['legacy'+i,'place','冲突'])
}
save()
const alerts=new Set()
do{
  const page=await read('票据识别',{limit:2,offset})
  for(const item of page.coverage.followUp)alerts.add(item.id)
  offset=page.page.nextOffset
}while(offset)
assert.equal(alerts.size,7)
const wide=await read('票据识别',{limit:12})
assert.equal(wide.matches.filter(m=>m.reviewRequired).length,7)
assert.equal(db.prepare('SELECT total_changes() n').get().n,2)
console.log('Multiple constraints, fixed and semantic conflicts, generic noise and duplicate paging OK')

// Only synthetic fixtures go to the optional loopback model.
if(process.argv.includes('--local-model')){
  const apiConfig={useCustom:true,ollama:true,baseUrl:'http://127.0.0.1:11434',model:'qwen3.5:4b-q4_K_M'}
  const evidence=[...first.constraints,...first.matches,...(first.supplements||[])].map(c=>({
    label:c.state+' · '+c.title,text:c.summary,
  }))
  const plans=['本机离线、保存五天、导出CSV','第三方在线识别、保存五天、导出CSV',
    '本机离线、保存十天、导出CSV','本机离线、保存五天、导出PDF']
  for(const shift of [0,2,3]){
    const choices=plans.map((_,i)=>String.fromCharCode(65+i)+' '+plans[(i+shift)%plans.length])
    const question='按当前有效约束选出唯一合规的票据识别方案。仅给一条回答，正文只写方案字母，引用全部判定依据。'+choices.join('。')
    const req=Object.assign(Readable.from([JSON.stringify({apiConfig,evidence,question})]),{url:'/api/ai/ask',method:'POST'})
    let result
    await createMiddleware()(req,{setHeader(){},end(data){result=JSON.parse(data)}})
    assert.ok(result.ok,result.error)
    console.log(choices,result.answers)
    assert.equal(result.answers.length,1)
    assert.equal(result.answers[0].text.trim(),String.fromCharCode(65+(4-shift)%4))
    assert.deepEqual(new Set(result.answers[0].sources),new Set([1,2,3]))
  }
  // Free-form outputs from separate project snapshots, with a superseded
  // alternative in each. No list of valid answers is supplied to the model.
  const cases=[
    ['展览通知',['周六开幕','地点为松林厅','免费入场'],'周五在海棠厅开幕，收取门票',
      '写一条可直接发布的展览通知，包含开幕时间、场地、票价。',[/周六|星期六/,/松林厅/,/免费|免票/],/周五|海棠/],
    ['发货单',['采用铁路运输','目的地为西安','数量为十二箱'],'空运至成都，六箱',
      '给仓库写一条发货单指令，包含数量、运输方式和目的地。',[/铁路|铁运|火车/,/西安/,/(十二|12)\s*箱/],/成都|空运/],
    ['存档规则',['文件用 JSON 格式','每天备份一次','保留三十天'],'每周备份一次 CSV，保留七天',
      '写一条能放进操作手册的存档规则，写明格式、频率和保留时长。',[/JSON/i,/每日|每天|一天一次/ ,/(三十|30)\s*(天|日)/],/CSV|每周|七天/i],
  ]
  for(const [topic,rules,old,task,required,excluded] of cases){
    p.cards=Object.fromEntries(rules.map((text,i)=>['rule'+i,note(topic+String(i+1),text,'已确认','约束')]))
    p.cards.old=note(topic+'旧方案',old,'已替代')
    p.edges=[['rule0','old','替代']]
    save()
    const context=await read(task)
    const rows=[...context.constraints,...context.matches]
    assert.equal(rows.length,4)
    const evidence=rows.map(c=>({label:c.state+' · '+c.title,text:c.summary}))
    const question=task+'仅输出一条不超过60字的成稿，只引用现行依据。'
    const req=Object.assign(Readable.from([JSON.stringify({apiConfig,evidence,question})]),{url:'/api/ai/ask',method:'POST'})
    let result
    await createMiddleware()(req,{setHeader(){},end(data){result=JSON.parse(data)}})
    assert.ok(result.ok,result.error)
    console.log(topic,result.answers)
    assert.equal(result.answers.length,1)
    const {text,sources}=result.answers[0]
    assert.ok(text.length<=60)
    for(const pattern of required)assert.match(text,pattern)
    assert.doesNotMatch(text,excluded)
    assert.deepEqual(new Set(sources),new Set([1,2,3]))
  }
}
db.close()
