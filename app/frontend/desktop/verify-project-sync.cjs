const assert = require('node:assert/strict')
const {DatabaseSync} = require('node:sqlite')

// Isolated self-test DB only. Reuse the Antigravity fixture from verify-ag.
module.exports=async function verifyProjectSync(run,read,reopen,file){
  const s=read(), front=s.data.projects[s.v.p]
  for(const p of s.data.projects) if(p.syncConfig) p.syncConfig.enabled=false
  const make=(name,path,enabled)=>({
    name,chats:[],topics:['测试'],meta:[],pos:{},edges:[],cards:{},history:[],
    syncConfig:{enabled,extraWorkspaces:[path]}
  })
  s.data.projects.push(make('旧后台','D:/test/fixture',true),make('无匹配','D:/test/absent',true),make('已关闭','D:/test/fixture',false))
  s.milestones=[{named:true,label:'旧版',v:{p:0},data:{projects:[structuredClone(s.data.projects.at(-3))]}}]
  delete s.data.projects.at(-3).topics
  const fs=require('node:fs'),path=require('node:path')
  const settings=path.join(path.dirname(file),'semantic-projects.json')
  fs.writeFileSync(settings,JSON.stringify({projects:['旧后台','other-id']}))
  const writer=new DatabaseSync(file)
  try {writer.prepare('update workspace set body=? where id=1').run(JSON.stringify(s))}
  finally {writer.close()}
  await reopen()
  await run("click('viewChat');click('viewHub')")
  const initial=read()
  const [back,other,disabled]=initial.data.projects.slice(-3)
  assert.ok(back.id && other.id && disabled.id)
  assert.deepEqual(JSON.parse(fs.readFileSync(settings)).projects,[back.id,"other-id"])
  assert.equal(initial.milestones[0].data.projects[0].id,back.id)
  const counts=await run(`
    const ids=${JSON.stringify([back.id,other.id,disabled.id])}
    const counts=()=>ids.map(id=>Object.values(JSON.parse(localStorage.getItem('threadmind:sync-days:v1:'+id)||'{}')).find(day=>day.runs))
    for(let i=0;i<160 && !counts()[1];i++)await new Promise(r=>setTimeout(r,100))
    return counts()
  `)
  assert.equal(counts[0]?.matchedAuto,1,JSON.stringify(counts))
  assert.ok(counts[0].added>0)
  assert.equal(counts[1]?.empty,1)
  assert.ok(!counts[2])
  const labels=await run(`
    click('project')
    const labels=[...document.querySelectorAll('.project-sync-note')].slice(-3).map(el=>el.textContent)
    if($('#tm-dialog').scrollWidth>$('#tm-dialog').clientWidth+2)throw Error('Project sync status overflow')
    click('dismiss')
    return labels
  `)
  assert.match(labels[0],/匹配 1 次/)
  assert.match(labels[1],/匹配 0 次/)
  assert.match(labels[2],/已关闭/)
  const after=read()
  assert.equal(after.v.p,s.v.p)
  assert.deepEqual(after.data.projects[s.v.p].chats,front.chats)
  assert.equal(after.data.projects.at(-3).chats.length,1)
  assert.ok(after.data.projects.at(-3).topics.length>1)
  assert.equal(after.data.projects.at(-2).chats.length,0)
  assert.equal(after.data.projects.at(-1).chats.length,0)
  assert.equal(after.past.at(-1).syncProjectId,back.id)
  await run(`
    if ($('[data-a="undo"]').title.includes('旧后台')) throw Error('Wrong undo owner')
    click('project')
    click('choose:${after.data.projects.length-3}')
    if (!$('[data-a="undo"]').title.includes('旧后台')) throw Error('Missing background undo')
    click('undo')
  `)
  assert.equal(read().data.projects.at(-3).chats.length,0)
  await run("click('redo')")
  assert.equal(read().data.projects.at(-3).chats.length,1)
  await reopen()
  assert.equal(read().data.projects.at(-3).id,back.id)
  // A and B both have local edits. Undoing A must keep B and its redo chain intact.
  await run(`
    click('viewHub')
    click('addAgentForm'); $('#new-agent-name').value='项目甲独立撤销'; $('#new-agent-path').value=''; click('saveNewAgent');if(!$('#tm-shade').hidden)click('dismiss')
    click('project');click('choose:${after.data.projects.length-2}')
    click('viewHub')
    click('addAgentForm'); $('#new-agent-name').value='项目乙独立撤销'; $('#new-agent-path').value=''; click('saveNewAgent');if(!$('#tm-shade').hidden)click('dismiss')
    click('project');click('choose:${after.data.projects.length-3}')
    click('undo')
  `)
  const contains=(offset,title)=>Object.values(read().data.projects.at(offset).agents||{}).some(a=>a.name===title)
  assert.ok(!contains(-3,'项目甲独立撤销') && contains(-2,'项目乙独立撤销'))
  await reopen()
  await run("click('redo')")
  assert.ok(contains(-3,'项目甲独立撤销') && contains(-2,'项目乙独立撤销'))
  console.log('Scoped undo across interleaved projects with redo after restart OK')
  console.log('Desktop migration, active view, two background bindings, disabled project, isolated CSV counters, undo/redo & restart OK')
}

