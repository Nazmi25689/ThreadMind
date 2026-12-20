import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {callTool} from '../server/mcp-server.mjs'
import {taskTree} from '../src/canvas/task-tree.js'
const db=new DatabaseSync(':memory:')
db.exec('CREATE TABLE workspace(id INTEGER PRIMARY KEY,body TEXT); CREATE TABLE sources(id TEXT PRIMARY KEY,body TEXT)')
const project='任务测试'
const p={name:project,agents:{codex:{id:'codex',name:'Codex',currentTask:'开发中',primaryTask:'产品开发',nextSteps:['回归测试']}},taskAliases:{old:{agent:'codex',taskName:'资料'}},cards:{},topics:['设计'],chats:[],handoffs:[]}
db.prepare('insert into workspace values(1,?)').run(JSON.stringify({data:{projects:[p]},v:{p:0}}))
const read=()=>JSON.parse(db.prepare('select body from workspace').get().body).data.projects[0]
function save(taskName,currentTask,agent='codex'){
 const r=callTool(db,'threadmind_save_checkpoint',{project,agent,taskName,currentTask})
 assert.ok(!r.isError,JSON.stringify(r))
}
save('资料','收集')
save('产品开发 / 设计','初稿')
save('产品开发/设计/配色','绿色')
save(undefined,'校对','old')
let a=read().agents.codex
assert.equal(a.currentTask,'开发中')
assert.equal(a.tasks.length,3)
assert.equal(a.tasks[0].currentTask,'校对')
assert.deepEqual(a.nextSteps,['回归测试'])
assert.deepEqual(a.tasks[0].nextSteps,[])
assert.equal(taskTree(a).root.children.get('产品开发').children.get('设计').children.get('配色').task.currentTask,'绿色')
save(undefined,'已完成')
assert.deepEqual(read().agents.codex.tasks,a.tasks)
assert.equal(Object.keys(read().agents).length,1)
assert.equal(read().handoffs.length,5)
assert.match(callTool(db,'threadmind_get_handoff',{project}).content[0].text,/产品开发\/设计\/配色/)
console.log('Nested tasks, alias routing, independent checkpoints and handoff OK')
