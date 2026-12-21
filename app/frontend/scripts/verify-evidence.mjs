import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {callTool} from '../server/mcp-server.mjs'

const db=new DatabaseSync(':memory:')
db.exec('CREATE TABLE workspace(id INTEGER PRIMARY KEY,body TEXT); CREATE TABLE sources(id TEXT PRIMARY KEY,body TEXT)')
const date=(days,h=12)=>{
  const d=new Date()
  d.setDate(d.getDate()+days)
  d.setHours(h,0,0,0)
  return d.toISOString()
}
const label=(a,d,h)=>a+' · '+date(d,h)+' · 步骤 1'
const p={id:'test',name:'test',agents:{bot:{name:'Custom'}},chats:[
  's',['旧','目标回复','目标旧','目标更早'],['无年份','目标未知'],['自定义','目标自定义'],
  ['Codex · 交接摘录 · '+date(-2),'目标摘录']],
  meta:{0:[label('WorkBuddy',0,15),label('WorkBuddy',0,14)],1:[label('Antigravity',-1),label('Antigravity',-6),label('Antigravity',-7)],
    2:['我 · 12/17 13:45'],3:[label('Custom',-3)]},
  cards:{mcp_1:{origin:'codex',refs:[[4,0]],title:'摘录'},a:{title:'目标卡',refs:[[0,1]]}}}
for(let i=0;i<42;i++)p.cards['extra'+i]={title:'目标'+i,summary:'长'.repeat(450)}
db.prepare('INSERT INTO sources VALUES(?,?)').run('s',JSON.stringify(['最新','目标回复','目标提问']))
db.prepare('INSERT INTO workspace VALUES(1,?)').run(JSON.stringify({data:{projects:[p]}}))
const read=args=>callTool(db,'threadmind_search_evidence',{project:'test',query:'目标',...args})
function page(args){
  const result=read(args)
  assert.ok(!result.isError)
  const text=result.content[0].text
  if(!args.full)assert.ok(text.length<=6000)
  const data=JSON.parse(text)
  return Array.isArray(data)?{items:data}:data
}
const first=page({})
assert.equal(first.items[0].copies,2)
assert.equal(first.items[0].agent,'WorkBuddy')
assert.equal(first.items[4].kind,'card')
assert.equal(first.items[4].id,'a')
const all=[]
let offset=0
do{
  const result=page({offset})
  all.push(...result.items)
  offset=result.nextOffset
}while(offset)
assert.equal(all.length,50)
assert.equal(new Set(all.map(x=>x.id||x.text)).size,50)
assert.equal(page({full:true}).items.length,51)
assert.deepEqual(page({range:'today'}).items.map(h=>h.text||h.id),['目标回复','目标提问','a'])
assert.deepEqual(page({range:'yesterday',agent:'反重力'}).items.map(h=>h.line),[1])
assert.deepEqual(page({range:'last7days',agent:'ANTIGRAVITY'}).items.map(h=>h.line),[1,2])
assert.equal(page({agent:'bot'}).items[0].agent,'Custom')
assert.equal(page({agent:'codex',range:'last7days'}).items[0].text,'目标摘录')
assert.ok(read({range:'invalid'}).isError)
db.close()
console.log('Evidence order, stable pages, date boundaries, agent aliases and lossless full search OK')
