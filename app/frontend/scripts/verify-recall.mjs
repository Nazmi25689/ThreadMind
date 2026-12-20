import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {callTool,handleRpc} from '../server/mcp-server.mjs'
const db=new DatabaseSync(':memory:')
db.exec('CREATE TABLE workspace(id INTEGER PRIMARY KEY,body);CREATE TABLE sources(id TEXT PRIMARY KEY,body)')
const quote='用户：取消立体方案，改成二维。'
db.prepare('INSERT INTO sources VALUES(?,?)').run('src',JSON.stringify(['画布讨论',quote,'用户：# AGENTS.md instructions 私有配置']))
const p={id:'a',name:'设计项目',topics:['交互','其他'],chats:['src'],meta:{0:['Codex · 12:00']},
  cards:{
    lock:{title:'保留离线',locked:true,state:'已确认'},
    req:{title:'字号限制',type:'约束',state:'已确认'},
    main:{title:'纯 2D 画布',state:'已确认',c:0,refs:[[0,0],[0,1],[99,2]]},
    old:{title:'3D 旋转',state:'已否决',locked:true},
    waiting:{title:'画布待定',state:'待核对'},
    raw:{title:'画布记录',type:'会话'},
    env:{title:'画布',summary:'# AGENTS.md instructions'},
    other:{title:'报名材料',state:'已确认'},
    draft:{title:'画布布局'},
  },edges:[['main','old','替代'],['main','raw','来源']],agents:{codex:{currentTask:'完成布局'}}}
db.prepare('INSERT INTO workspace VALUES(1,?)').run(JSON.stringify({data:{projects:[p,{id:'b',name:'副本',cards:{x:{title:'画布不外泄'}}},{id:'c',name:'副本'}]}}))
const run=(name,args={})=>callTool(db,'threadmind_get_'+name,{project:'a',...args})
const read=(...args)=>JSON.parse(run(...args).content[0].text)
const task='继续优化画布'
assert.equal(handleRpc(db,{method:'tools/list',id:1}).result.tools.length,8)
for(const project of ['设计','副本',''])assert.ok(run('context',{task,project}).isError)
for(const bad of [{},{task:' '},{task,limit:-1},{task,limit:51},{task,includeEvidence:'false'}])assert.ok(run('context',bad).isError)
const result=read('context',{task,includeEvidence:true})
assert.deepEqual(result.constraints.map(x=>x.id),['lock','req'])
assert.equal(result.progress[0].task,'完成布局')
assert.deepEqual(result.matches.map(x=>x.id).sort(),['draft','main','old','waiting'])
assert.equal(result.matches[0].id,'main')
assert.equal(result.matches.find(x=>x.id==='old').bucket,'history')
assert.equal(result.matches.find(x=>x.id==='waiting').bucket,'pending')
assert.equal(result.matches.find(x=>x.id==='draft').bucket,'review')
assert.deepEqual(result.matches[0].evidence,[{session:'画布讨论',line:1,meta:'Codex · 12:00',quote}])
assert.ok(!JSON.stringify(read('context',{task})).includes(quote))
assert.equal(read('context',{task:'物流系统'}).matches.length,0)
assert.equal(read('context',{task:'canvas',limit:1}).matches[0].id,'main')
assert.deepEqual(read('constraints',{includeEvidence:true}).constraints,result.constraints)
assert.ok(run('related',{cardId:'raw'}).isError)
assert.deepEqual(read('related',{cardId:'old'}).matches.map(x=>x.id),['main'])
assert.equal(read('related',{cardId:'main'}).matches[0].via.relation,'替代')
assert.equal(db.prepare('select total_changes() as n').get().n,2)
db.close()
console.log('Recall: strict scope, evidence, filtering, buckets, graph, constraints, limits and read-only OK')
