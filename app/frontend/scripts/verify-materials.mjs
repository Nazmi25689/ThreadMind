import assert from 'node:assert/strict'
import {materials} from '../src/canvas/materials.js'
const p={name:'竞赛',chats:[['记录','普通消息']],cards:{},handoffs:[]}
assert.deepEqual(materials(p),[])
p.chats[0].push('参赛案例：对话交接')
assert.equal(materials(p)[0].sources[0].line,1)
p.cards.k={title:'参赛案例',summary:'案例见 evidence/case/',refs:[[0,1]],state:'已否决'}
assert.deepEqual(materials(p),[])
p.cards.k.state='待确认'
p.handoffs.push({id:'a',agent:'Antigravity',completed:['实拍图在 evidence/case/']},
  {id:'b',agent:'Codex',changedFiles:['project/evidence/case/index.md']})
const saved=JSON.stringify(p)
const rows=materials(p)
assert.equal(rows.length,1)
assert.equal(rows[0].sources.length,3)
assert.equal(JSON.stringify(p),saved)
assert.deepEqual(materials({name:'其他项目',handoffs:p.handoffs}),[])
assert.deepEqual(materials({name:'竞赛',chats:[['对话','# AGENTS.md instructions 参赛材料']]}),[])
p.chats[0][2]='普通对话'
p.cards={}
p.handoffs=[]
assert.deepEqual(materials(p),[])
console.log('Automatic materials: isolation, references, deduplication and refresh OK')
