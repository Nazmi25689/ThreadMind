const assert = require('node:assert/strict')
const { DatabaseSync } = require('node:sqlite')
module.exports=async function verify(wc,reopen,file) {
  const run=code=>wc.executeJavaScript(`(async()=>{
    const $=s=>document.querySelector(s)
    const click=a=>$('[data-a="'+a+'"]').click()
    for(let i=0;!$('#tm-area') && i<100;i++) await new Promise(r=>setTimeout(r,40))
    if(!$('#tm-area')) throw Error(document.body.innerText.slice(0,150))
    ${code}
  })()`)
  await run(`
    if ($('#tm-hub').hidden !== false) throw Error('Expected default hub view')
    if (!$('.agent-card.st-green') || !$('.agent-card.st-gray')) throw Error('Expected green and gray agent cards')
    click('pickAgent:antigravity')
    click('setAgentStatus:antigravity:active')
    click('undo')
    click('viewCanvas')
    click('project'); click('createProject')
    $('#new-project').value='桌面回读验证'; click('saveProject')
    click('viewCanvas')
    click('import'); $('#tm-text').value='用户：使用离线模式'+ '。'.repeat(12000)
    click('addChat'); click('acceptChat')
    click('undo')
  `)
  const db=new DatabaseSync(file,{readOnly:true})
  const read=()=>JSON.parse(db.prepare('select body from workspace').get().body)
  const state=read()
  const id=state.future[0].data.projects.at(-1).chats[0]
  assert.equal(typeof id,'string')
  assert.equal(state.data.projects.at(-1).chats.length,0)
  assert.equal(db.prepare('select body from sources where id=?').get(id).body.includes('。'.repeat(12000)),true)
  await reopen()
  await run("click('menu');click('redo')")
  const p=read().data.projects.at(-1)
  assert.equal(p.name,'桌面回读验证')
  assert.equal(p.chats[0],id)
  assert.equal(db.prepare('select count(*) n from sources').get().n,read().data.projects.reduce((s,p)=>s+p.chats.length,0))
  assert.ok(!JSON.stringify(read()).includes('。'.repeat(1000)))
  await reopen()
  assert.ok(await run(`click('card:${Object.keys(p.cards)[0]}');click('trace');return $('#tm-source').textContent.includes('。'.repeat(12000))`))
  assert.ok(await run("return (await window.threadmindDesktop.ai('/api/ai/status')).ok"))
  const transfer=await run(`
    let captured
    const original=HTMLAnchorElement.prototype.click
    HTMLAnchorElement.prototype.click=function(){captured=this.href}
    click('menu');click('exportProject')
    HTMLAnchorElement.prototype.click=original
    const raw=await (await fetch(captured)).text()
    click('importProject')
    const el=$('#tm-project-file')
    async function choose(text) {
      const dt=new DataTransfer()
      dt.items.add(new File([text],'copy.json'))
      el.files=dt.files
      await el.onchange()
    }
    const broken=JSON.parse(raw)
    Object.values(broken.project.cards)[0].refs=[[99,0]]
    await choose(JSON.stringify(broken))
    const rejected=!$('#project-preview button')
    await choose(raw)
    $('#project-preview button').click()
    return rejected
  `)
  assert.equal(transfer,true)
  const copies=read().data.projects
  assert.equal(copies.at(-1).name,'桌面回读验证（副本 1）')
  assert.equal(copies.at(-2).id,p.id)
  assert.notEqual(copies.at(-1).id,p.id)
  assert.deepEqual(copies.at(-1).cards[Object.keys(p.cards)[0]].refs,[[0,0]])
  console.log('Project transfer, duplicate names and broken reference rejection OK')
  await require('./verify-bindings.cjs')(run,read,reopen,require('node:path').dirname(file))
  const layout=await run(`
    click('viewCanvas');click('project');click('createProject')
    $('#new-project').value='动态主题检查'
    $('#new-topics').value=Array.from({length:12},(_,i)=>'项目的第'+(i+1)+'个长名称主题').join('\\n')
    click('saveProject');click('viewCanvas')
    click('import')
    $('#tm-text').value=Array.from({length:13},(_,i)=>'用户：想法 '+i).join('\\n')
    click('addChat')
    document.querySelectorAll('#tm-review select').forEach((el,i)=>el.value=String(Math.min(i,11)))
    click('acceptChat')
    click('fold:11');click('fold:11');click('topic:11')
    const boxes=[...document.querySelectorAll('#tm-nodes .node')].map(el=>el.getBoundingClientRect())
    const overlaps=boxes.some((a,i)=>boxes.slice(i+1).some(b=>a.x<b.right && b.x<a.right && a.y<b.bottom && b.y<a.bottom))
    return {overlaps,count:boxes.length}
  `)
  assert.deepEqual(layout,{overlaps:false,count:26})
  assert.equal(read().v.topic,11)
  await reopen()
  assert.equal(await run("return document.querySelectorAll('#tm-nodes .topic').length"),12)
  console.log('12 topics, 13 ideas: layout bounds, fold, select and reload OK')
  await require('./verify-memory.cjs')(run,read,reopen,require('node:path').dirname(file))
  await require('./verify-ag.cjs')(run,read,reopen,require('node:path').dirname(file))
  db.close()
  console.log('Desktop SQLite reopen, source identity, undo/redo, trace and local API status OK')
}


