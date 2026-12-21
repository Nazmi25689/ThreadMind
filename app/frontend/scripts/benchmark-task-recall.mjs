// Default output contains no memory text. --pipe-text is for a trusted local tokenizer only.
if(process.argv.includes('--pipe-text')&&process.stdout.isTTY)throw Error('Do not print private memory text to the terminal')
import {DatabaseSync} from 'node:sqlite'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import * as current from '../server/mcp-server.mjs'
const baseline=await import(pathToFileURL(process.argv[2]))
const db=new DatabaseSync(current.defaultDbPath(),{readOnly:true})
db.exec('PRAGMA query_only=ON; BEGIN')
const project='盐城比赛'
const p=JSON.parse(db.prepare('select body from workspace where id=1').get().body).data.projects.find(x=>x.name===project)
const training=`撤回修改后关联变化怎么恢复 undo
桌面和手机的手势操作 zoom
把交互改得对新手更友好 simple
为什么不继续做立体视图 space
查看卡片对应的聊天记录 source
改需求之前判断会波及哪些内容 impact
新对话怎么自动继承项目规则 bbdab7a6
只处理绑定目录新增加的消息 ad3951d4
分层提炼对话降低模型开销 ee6cf70d
能否手动填写模型名称 da192403
各分组的背景色和状态怎么区分 6f007fd3
颜色说明放在哪个角落 7b527421
想法标签应该保留几种色彩 1de7c95d
工具栏里的重做按钮放在哪 4548360f
整理结果有个别格式错误时怎么办 983a9bcb
画布看不清想法之间的父子关系 42439b8c
默认应该从左到右还是从上到下排列 07c5ec84
翻到下一页后搜索定位丢失 b093735c
滚轮操作卡顿如何减少重复绘制 2a206eaf
在画布里追问项目最初的缘由 6477562e
阶段进度应该取哪个时间点 72b00e59
大分组拆成多级会不会改动底层数据 1fde78c4
问思绪的回答能跳转到出处吗 445b2b27
比赛展示用的案例放在哪 material_index
跨助手互相打招呼的验证记录 59bb9899
同步最近聊天的快捷入口 f4a6bb46
界面文案减少术语 8df0c5a8
新增内容会不会自动发给模型 ac83416c
安装包占用磁盘太多 691ffa90
接手摘要包含哪些内容 fadea302
重新连接助手的MCP服务 b4eae820
纯平面无限画布局部放大 4b63a422`.split('\n')
const validation=`刷新时能不能只给当前项目抓取新增记录 ad3951d4
希望在主视图上直接和助手连续对话 445b2b27
视图放大时不要反复保存整个树 2a206eaf
如何让新人一眼懂得各区域色块的意思 7b527421
帮我复盘多平台之间接力的例子 e2c810f8
多段聊天交给下一位助手会耗多少额度 d14c5e65
节点太密时如何逐层展开 flat
手滑改坏了能一起回滚吗 undo
如何切换成上下显示 07c5ec84
选择供应商后想自己改模型标识 da192403
为什么从空间探索回归平面 space
全局整理后有问题的条目是否会拖累其他结果 983a9bcb`.split('\n')
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
// Additional paraphrases written after the initial ranking changes. Keep the
// original 44 cases separate so their historical results remain comparable.
const paraphrases=`状态标签的色彩代表啥 7b527421
换个助手继续工作时读的交接包有哪些部分 fadea302
找两个不同平台互相验证的实例 e2c810f8
一批条目中部分失败还能保住其余的吗 983a9bcb
Codex重启MCP连接 b4eae820
撤销时把关联改动也还原 undo
我想直接在画布中追问并查原话 445b2b27
画布可以从左往右布局吗 07c5ec84`.split('\n')
const suites=process.argv.includes('--paraphrases')?[paraphrases]:[training,validation]
const ids=Object.keys(p.cards)
const compare=process.argv.includes('--compare-080')
const scratch=compare?fs.mkdtempSync(path.join(os.tmpdir(),'tm-bench-')):null
try{
for(const cases of suites)for(const [label,mod] of [['before',baseline],['after',current],...(compare?[['repeat',current]]:[])]){
  const misses=[],lost=[],timings=[]
  let top1=0,top3=0,chars=0,auto=0,remaining=0,omitted=0
  const texts=[]
  for(const [i,row] of cases.entries()){
    const [task,key]=row.split(' ')
    const exact=ids.filter(id=>id===key||id.endsWith(key))
    assert.equal(exact.length,1,'Check reference for case '+(i+1))
    const hybrid=compare||label==='after'&&process.argv.includes('--semantic')
    const start=Date.now()
    const args={project,task,semantic:hybrid,...(process.argv.includes('--default')?{}:{limit:8})}
    const name='threadmind_get_context'
    let response=compare&&label!=='before'?await mod.trackedRead(db,name,args,scratch):
      await (hybrid?mod.callToolAsync:mod.callTool)(db,name,args)
    if(label==='repeat'){
      const first=JSON.parse(response.content[0].text)
      assert.ok(first.receipt)
      response=await mod.trackedRead(db,name,{...args,since:first.receipt,inherited:true},scratch)
    }
    timings.push(Date.now()-start)
    assert.ok(!response.isError)
    const text=response.content[0].text
    const result=JSON.parse(text)
    if(hybrid)assert.equal(result.retrieval,'local-hybrid')
    assert.ok(text.length<=6000)
    auto+=result.supplements?.length||0
    remaining+=result.coverage?.remaining?.length||0
    omitted+=result.delta?.omitted||0
    const rank=result.matches.findIndex(x=>x.id===exact[0])
    if(rank<0)misses.push(i+1)
    if(rank<0&&!result.supplements?.some(x=>x.id===exact[0])&&!result.lexicalAlternatives?.some(x=>x.id===exact[0]))lost.push(i+1)
    if(rank===0)top1++
    if(rank>=0&&rank<3)top3++
    chars+=text.length
    if(process.argv.includes('--pipe-text'))texts.push(text)
  }
  console.log(JSON.stringify({label,n:cases.length,auto,remaining,omitted,...(label==='repeat'?{}:{top1,top3,firstPage:cases.length-misses.length,misses,lost}),firstMs:timings[0],medianMs:timings.sort((a,b)=>a-b)[Math.floor(timings.length/2)],chars,texts}))
}
assert.equal(db.prepare('select total_changes() n').get().n,0)
}finally{
  db.exec('ROLLBACK')
  db.close()
  if(scratch)fs.rmSync(scratch,{recursive:true,force:true})
}
