import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { blankProject } from '../src/canvas/agent-import.js'
import { runIncrementalSync } from '../src/canvas/incremental-sync.js'
import { callTool } from '../server/mcp-server.mjs'

const p = blankProject('脱敏演练', 'test')
const choice = '决定采用纯 2D 画布'
const paused = '暂缓 3D 画布'
const rejected = '否决 3D 画布，旋转会遮挡文字'
const session = (id, ...lines) => ({
  id, title: id, messages: lines.map((content, step) => ({role:'用户', content, step, at:'12:00'}))
})
const lock = {title:'同步设置', summary:'必须离线', type:'约束', state:'已确认', locked:true, refs:[], c:0}
p.cards.lock = structuredClone(lock)
p.localOnly = true
let calls = 0
const offline = {aiEnabled:true, organizeFn:async () => { calls++; throw Error('unexpected model call') }}
const initial = await runIncrementalSync(p, {
  ...offline, codexSessions:[session('甲', choice, paused)], antigravitySessions:[session('乙', choice)]
})
assert.equal(initial.createdCards, 2)
assert.equal(initial.skippedDuplicates, 1)
const find = title => Object.values(p.cards).find(c => c.title === title)
assert.deepEqual(find(choice).refs, [[0,0],[1,0]])
find(choice).state = '已确认'
find(paused).state = '暂缓'

// Simulate a failed provider, then retry the stored suffix with no new import.
p.localOnly = false
const suffix = [rejected, '允许上传', choice]
const failed = await runIncrementalSync(p, {
  antigravitySessions:[session('乙', choice, ...suffix)], aiEnabled:true,
  organizeFn:async () => { throw Error('timeout') }
})
assert.equal(failed.newMessages, 3)
assert.equal(failed.ok, false)
assert.equal(p.organized[1], 1)
const retry = await runIncrementalSync(p, {aiEnabled:true, organizeFn:async rows => {
  assert.deepEqual(rows, suffix.map(s => '用户：' + s))
  return suffix.map((summary,i) => ({title:i === 1 ? lock.title : summary, summary,
    type:i === 1 ? '约束' : '决策', lines:[i+1]}))
}})
assert.equal(retry.processedMessages, 3)
assert.equal(retry.createdCards, 2)
assert.deepEqual(p.cards.lock, lock)
const conflict = Object.values(p.cards).find(c => c.summary === '允许上传')
assert.equal(conflict.state, '待确认')
assert.deepEqual(conflict.refs, [[1,2]])
assert.equal(find(paused).state, '暂缓')
assert.equal(find(rejected).state, '待确认')
find(rejected).state = '已否决'
p.localOnly = true
assert.equal((await runIncrementalSync(p, offline)).processedMessages, 0)
assert.equal(calls, 0)

const echo = blankProject('同一会话', 'echo')
echo.localOnly = true
const pair = session('回声',choice,choice)
pair.messages[1].role = 'AI'
await runIncrementalSync(echo, {...offline,codexSessions:[pair]})
assert.deepEqual(Object.values(echo.cards).find(c => c.title === choice).refs, [[0,0],[0,1]])
assert.equal(calls, 0)

const db = new DatabaseSync(':memory:')
try {
  db.exec('CREATE TABLE workspace(id INTEGER PRIMARY KEY, body TEXT); CREATE TABLE sources(id TEXT PRIMARY KEY, body TEXT)')
  const chats = p.chats.map((chat,i) => {
    db.prepare('INSERT INTO sources VALUES(?,?)').run(String(i), JSON.stringify(chat))
    return String(i)
  })
  db.prepare('INSERT INTO workspace VALUES(1,?)').run(JSON.stringify({data:{projects:[{...p,chats}]}}))
  const run = (name,args) => {
    const result = callTool(db,'threadmind_'+name,{project:p.id,...args})
    assert.ok(!result.isError,result.content[0].text)
    return result.content[0].text
  }
  for (const agent of ['codex','antigravity']) {
    run('save_checkpoint',{agent,currentTask:'交接画布',memories:[{title:choice,summary:choice,type:'决策'}]})
  }
  const {matches} = JSON.parse(run('get_context',{task:'继续优化画布',includeEvidence:true}))
  const active = matches.filter(c => c.title === choice)
  assert.equal(active.length, 1)
  assert.deepEqual(active[0].evidence.map(e => [e.session,e.line]), [['甲',1],['乙',1],['乙',4]])
  for (const title of [paused,rejected]) {
    const card = matches.find(c => c.title === title)
    assert.equal(card.bucket,'history')
    assert.equal(card.evidence[0].quote,'用户：'+title)
  }
} finally {
  db.close()
}
console.log('Cross-agent sync, local isolation, retry, locked alternative, checkpoint dedup and recall OK')
