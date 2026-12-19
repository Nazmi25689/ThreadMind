import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { createMiddleware } from '../server/ai-middleware.mjs'
const port=Number(process.argv[2])
assert.ok(Number.isInteger(port)&&port>1024&&port<65536)
const rows=['AI：建议把小票上传云端识别。','用户：否决云端上传，必须在本地识别。','用户：决定优先开发本地记账。','用户：会员积分暂缓，不是取消。']
const topics=['隐私要求','开发顺序']
const apiConfig={useCustom:true,ollama:true,baseUrl:'http://127.0.0.1:'+port,model:'qwen3.5:4b-q4_K_M'}
const req=Object.assign(Readable.from([JSON.stringify({apiConfig,rows,topics})]),{url:'/api/ai/organize',method:'POST'})
let result
await createMiddleware()(req,{setHeader(){},end(data){result=JSON.parse(data)}})
assert.ok(result.ok,result.error)
console.log(JSON.stringify(result.ideas))
for (const [line,phrase] of [[2,/本地/],[3,/记账/],[4,/暂缓|推迟|延后/]]) {
  assert.ok(result.ideas.some(i=>i.lines.includes(line) && phrase.test(i.title+i.summary)),'缺少关键依据 '+line)
}
assert.ok(result.ideas.some(i=>i.suggestion==='已否决' && i.lines.includes(1)&& i.lines.includes(2)))
assert.ok(result.ideas.some(i=>i.suggestion==='暂缓' && i.lines.includes(4)))
const second=Object.assign(Readable.from([JSON.stringify({apiConfig,topics:['未分类'],rows:[
  '用户：我的展览面向小学生，展签必须用简体中文。',
  'AI：可以增加英文语音导览。',
  '用户：文字说明请控制在六十字以内。',
  '用户：展馆的面积还没确认，需要找场地方核实。',
  '用户：谢谢。'
]})]),{url:'/api/ai/organize',method:'POST'})
await createMiddleware()(second,{setHeader(){},end(data){result=JSON.parse(data)}})
assert.ok(result.ok,result.error)
console.log(JSON.stringify(result.ideas))
assert.ok(!result.ideas.some(i=>i.suggestion==='已确认' && i.lines.includes(2)))
assert.ok(result.ideas.some(i=>i.lines.includes(4)))
assert.ok(result.ideas.some(i=>typeof i.topic==='string' && i.topic!=='未分类'))
