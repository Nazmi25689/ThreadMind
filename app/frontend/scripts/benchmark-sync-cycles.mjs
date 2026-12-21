// Accelerated logical clock. No live workspace, model, network or wall-clock timer.
import assert from 'node:assert/strict'
import {blankProject} from '../src/canvas/agent-import.js'
import {runIncrementalSync} from '../src/canvas/incremental-sync.js'

const day=24*60
const start=Date.UTC(2026,0,1)
let p=blankProject('同步循环测试','cycles')
const task={taskName:'开发/回归',currentTask:'检查索引',updatedAt:new Date(start).toISOString()}
p.agents.codex={id:'codex',platform:'codex',currentTask:'测试',tasks:[structuredClone(task)]}
p.syncConfig={enabled:true,intervalSec:60}
const session={id:'synthetic',title:'测试记录',messages:[]}
let added=0,processed=0,failures=0,restarts=0
for(let i=0;i<7*day;i++){
  const now=()=>new Date(start+i*60000).toISOString()
  const append=i%48===0
  if(append)session.messages.push({role:'用户',at:now(),step:i+1,content:'项目决定保留第 '+(i+1)+' 号记录并独立验证。'})
  const fail=i%day===0
  const result=await runIncrementalSync(p,{
    codexSessions:[session],now,aiEnabled:true,
    organizeFn:async lines=>{
      if(fail)throw Error('synthetic interruption')
      return lines.map((line,k)=>({title:line,summary:line,topic:0,type:'进展',lines:[k+1]}))
    },
  })
  assert.equal(result.ok,!fail)
  assert.equal(result.newMessages,append?1:0)
  added+=result.newMessages
  processed+=result.processedMessages
  if(!result.ok)failures++
  assert.equal(p.organized[0]??0,added-(fail?1:0))
  assert.equal(p.syncConfig.lastRunAt,now())
  assert.equal(p.chats.length,1)
  assert.deepEqual(p.agents.codex.tasks,[task])
  if(i%360===0){
    p=JSON.parse(JSON.stringify(p))
    restarts++
  }
}
assert.equal(processed,added)
assert.equal(Object.keys(p.cards).length,added+1)
assert.equal(p.syncConfig.lastError,'')
console.log({cycles:7*day,added,processed,failures,serializedReloads:restarts})
