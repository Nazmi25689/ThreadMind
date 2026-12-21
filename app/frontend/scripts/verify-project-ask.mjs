import assert from 'node:assert/strict'
import { collectEvidence, questions } from '../src/canvas/question-evidence.js'

const p={
  name:'思绪',topics:['开发'],
  chats:[['初期','用户：我想做一个整理工具，痛点是找不到原话','用户：最初是空间画布','用户：否决三维，因为遮挡','用户：已完成布局测试','用户：未解决的问题是检索','用户：采用平面画布','密钥：sk-test1234567890']],
  agents:{test:{currentTask:'已完成画布',nextSteps:['检索']}},
  cards:{
    a:{title:'平面画布',summary:'采用平面',c:0,state:'已确认',refs:[[0,5]]},
    b:{title:'缩放',summary:'需要适配',c:0,refs:[]},
    c:{title:'secret: private123',summary:'敏感',refs:[]},
  },
  edges:[['a','b','影响']],
}
for(const [i,q] of questions.entries()){
  const items=collectEvidence(p,q,i===5?'a':'')
  assert.ok(items.length>0&&items.length<=18)
  assert.ok(items.every(t=>!t.text.includes('sk-test')&&!t.text.includes('private123')))
  if (i===5) assert.match(items[0].text,/平面画布 → 影响 → 缩放/)
  else assert.ok(items.some(t=>t.k===0&&t.i===(i===6?5:i)),q)
}
assert.deepEqual(collectEvidence(p,'海洋哺乳动物'),[])
assert.deepEqual(collectEvidence({cards:{},chats:[]},'找什么'),[])
p.chats.push(['长对话','无关'.repeat(600)+'我想做一个离线浏览器'])
assert.ok(collectEvidence(p,'离线浏览器').some(t=>t.text.includes('离线浏览器')))
console.log('Seven project questions, references, selection, long excerpts, sensitive filtering and empty state OK')
