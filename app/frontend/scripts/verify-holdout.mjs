import {Readable} from 'node:stream'
import {createMiddleware} from '../server/ai-middleware.mjs'
import assert from 'node:assert/strict'
const port=Number(process.argv[2])
assert.ok(Number.isInteger(port)&&port>1024&&port<65536)
const apiConfig={useCustom:true,ollama:true,baseUrl:'http://127.0.0.1:'+port,model:'qwen3.5:4b-q4_K_M'}
const cases=[
  {name:'变更',rows:['用户：确定周五交稿。','用户：出版社更改了排期，原来的周五作废，改到下周一交稿。','AI：也可以星期天就发。'],checks:[[2,'已确认',/周一/]]},
  {name:'试做',rows:['AI：建议海报全部使用紫色。','用户：只试做一张紫色样稿，我还没有确定正式配色。','用户：印刷数量已经敲定为三百份。'],checks:[[3,'已确认',/三百|300/]]},
  {name:'否决',rows:['AI：建议用积分排行榜促进练习。','用户：不做排行榜，我不希望孩子之间互相攀比。','用户：每日练习保留，家长周报暂缓。'],checks:[[2,'已否决',/排行/],[3,'暂缓',/周报/]]}
]
let passed=0
for (const {name,rows,checks} of cases){
  const req=Object.assign(Readable.from([JSON.stringify({rows,topics:['未分类'],apiConfig})]),{url:'/api/ai/organize',method:'POST'})
  let result
  await createMiddleware()(req,{setHeader(){},end(data){result=JSON.parse(data)}})
  console.log(name,JSON.stringify(result))
  for(const [line,status,key] of checks){
    if(result.ideas?.some(i=>i.lines.includes(line)&&i.suggestion===status&&key.test(i.title+i.summary))) passed++
  }
}
console.log('Matched evidence, subject and status:',passed,'/ 4')
