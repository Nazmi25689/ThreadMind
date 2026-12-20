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
    click('deepReview')
    if(!$('#deep-apply')||$('#deep-ai'))throw Error('Expected offline review')
    $('#deep-apply').click()
    for(let i=0;i<100&&$('#deep-apply');i++)await new Promise(r=>setTimeout(r,15))
    click('deepReview')
    if(!$('#deep-reset'))throw Error('Review progress missing')
    click('dismiss');click('undo')
    click('pickAgent:antigravity')
    const main=$('#agent-task-input').value
    $('#branch-name').value='设计'
    $('#branch-progress').value='已出初稿'
    click('saveAgentDetail:antigravity')
    $('#branch-parent').value='设计'
    $('#branch-name').value='配色'
    click('saveAgentDetail:antigravity')
    if(!$('.task-branch .task-branch')||$('#agent-task-input').value!==main||$('[data-task-index="0"]').value!=='已出初稿')throw Error('Nested tasks overwrote parent')
    click('undo');click('undo')
    click('setAgentStatus:antigravity:active')
    click('undo')
    click('viewCanvas')
    if([...document.querySelectorAll('#tm-lines .edge-path:not(.is-trunk-edge),#tm-labels .rel')].some(el=>getComputedStyle(el).display!=='none'))throw Error('Idle canvas shows secondary links')
    const link=$('#tm-lines .edge-path:not(.is-trunk-edge):not(.is-topic-edge)')
    if(link){
      const id=link.dataset.b
      click('card:'+id)
      if(![...document.querySelectorAll('#tm-lines .is-edge-active')].some(el=>getComputedStyle(el).display!=='none'&&(el.dataset.a===id||el.dataset.b===id)))throw Error('Missing selection links')
      click('closeSource')
    }
    click('project'); click('createProject')
    $('#new-project').value='桌面回读验证'; click('saveProject')
    click('viewCanvas')
    if($('[data-a=materials]'))throw Error('Leaked materials')
    click('import'); $('#tm-text').value='用户：参赛案例 使用离线模式'+ '。'.repeat(12000)
    click('addChat'); click('acceptChat')
    click('card:material_index')
    if(!$('#tm-source #material-list')?.textContent.includes('使用离线模式'))throw Error('Missing automatic collection')
    click('closeSource')
    if(!$('.cluster-zone')||!$('.node[data-state]'))throw Error('Missing branch or state')
    const key=$('#color-key')
    key.querySelector('summary').click()
    const card=$('.node[data-state]')
    const swatch=key.querySelector('[data-state="'+card.dataset.state+'"]')
    if(!key.open||!swatch||getComputedStyle(swatch,'::before').backgroundColor!==getComputedStyle(card.querySelector('.tag')).backgroundColor)throw Error('Incorrect state legend')
    if(key.querySelector('span').style.getPropertyValue('--branch')!==$('.cluster-zone').style.getPropertyValue('--branch'))throw Error('Incorrect topic legend')
    const rect=key.getBoundingClientRect()
    if(rect.top<0||rect.right>innerWidth||rect.bottom>$('.zoom').getBoundingClientRect().top)throw Error('Legend out of bounds')
    key.open=false
    click('canvasReview')
    if(!$('#deep-apply'))throw Error('Canvas review missing')
    click('dismiss')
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
  assert.ok(await run(`
    click('recall')
    $('#recall-task').value='离线模式'
    $('#recall-form').requestSubmit()
    for(let i=0;i<100&&!$('#recall-list button');i++) await new Promise(r=>setTimeout(r,20))
    if(!$('#recall-list button'))throw Error($('#recall-status').textContent)
    const ok=$('#recall-list details').textContent.includes('使用离线模式')
    $('#recall-list button').click()
    return ok && !$('#tm-source').hidden
  `))
  console.log('Desktop task recall, evidence and canvas navigation OK')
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
  // External MCP write -> fs.watch push -> canvas auto-refresh preserves zoom/pan view
  await run(`
    click('viewCanvas')
    click('plus')
    if (!$('#tm-scale').textContent.includes('120%')) {
      for (let i = 0; i < 4 && $('#tm-scale').textContent !== '120%'; i++) click('plus')
    }
  `)
  const mcpMod = await import('../server/mcp-server.mjs')
  const extDb = new DatabaseSync(file)
  try {
    const activeProj = read().data.projects[read().v.p]
    const extRes = mcpMod.callTool(extDb, 'threadmind_propose_memory', {
      project: activeProj.id || activeProj.name,
      agent: 'codex',
      type: '决策',
      title: '外部实时同步验证卡',
      summary: '通过 MCP 直接写入数据库后画布自动出现',
    })
    assert.ok(!extRes.isError, extRes.content[0].text)
  } finally {
    extDb.close()
  }
  const syncObserved = await run(`
    for (let i = 0; i < 80; i++) {
      if ([...document.querySelectorAll('#tm-nodes .node strong')].some(el => el.textContent.includes('外部实时同步验证卡'))) {
        return { scale: $('#tm-scale').textContent, canvasVisible: !$('#tm-area').hidden }
      }
      await new Promise(r => setTimeout(r, 50))
    }
    throw Error('Canvas did not auto-refresh after external MCP write')
  `)
  assert.equal(syncObserved.canvasVisible, true)
  assert.equal(syncObserved.scale, '120%')
  console.log('Realtime external MCP write -> watcher push -> canvas auto-refresh OK')
  // Cross-conversation sub-branch discovery drawer & modal regression
  const branchUi = await run(`
    click('discoverBranches')
    const hasModal = !!$('#branch-prop-list')
    click('dismiss')
    click('topic:0')
    const hasTopicDrawer = !$('#tm-source').hidden && $('#tm-source').textContent.includes('子分支与独立进度')
    click('closeSource')
    return { hasModal, hasTopicDrawer }
  `)
  assert.deepEqual(branchUi, { hasModal: true, hasTopicDrawer: true })
  console.log('Canvas sub-branch discovery modal & topic drawer OK')
  // Sync workspaces manager modal E2E regression
  const wsAdd = await run(`
    click('viewHub')
    click('manageSyncWorkspaces')
    $('#sync-ws-input').value = 'D:/Demo/ExtraWorkspace'
    $('#sync-ws-add').click()
    for (let i = 0; i < 40 && !$('#sync-ws-extra')?.textContent.includes('D:/Demo/ExtraWorkspace'); i++) {
      await new Promise(r => setTimeout(r, 25))
    }
    return !!$('#sync-ws-extra')?.textContent.includes('D:/Demo/ExtraWorkspace')
  `)
  assert.equal(wsAdd, true)
  const projAfterAdd = read().data.projects[read().v.p]
  assert.ok(projAfterAdd.syncConfig?.extraWorkspaces?.includes('D:/Demo/ExtraWorkspace'))
  const wsDel = await run(`
    $('.sync-ws-del').click()
    for (let i = 0; i < 40 && $('#sync-ws-extra')?.textContent.includes('D:/Demo/ExtraWorkspace'); i++) {
      await new Promise(r => setTimeout(r, 25))
    }
    click('dismiss')
    return !$('#sync-ws-extra')
  `)
  assert.equal(wsDel, true)
  const projAfterDel = read().data.projects[read().v.p]
  assert.ok(!projAfterDel.syncConfig?.extraWorkspaces?.includes('D:/Demo/ExtraWorkspace'))
  console.log('Sync workspaces modal: add, persist & remove OK')
  db.close()
  console.log('Desktop SQLite reopen, source identity, undo/redo, trace and local API status OK')
}


