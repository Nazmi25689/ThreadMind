const assert = require('node:assert/strict')
const { DatabaseSync } = require('node:sqlite')
module.exports=async function verify(wc,reopen,file) {
  const run=code=>wc.executeJavaScript(`(async()=>{
    const $=s=>document.querySelector(s)
    const click=a=>{
      const button=$('button[data-a="'+a+'"]')
      if(!button)throw Error('Missing action '+a)
      button.click()
    }
    for(let i=0;!$('#tm-chat') && i<100;i++) await new Promise(r=>setTimeout(r,40))
    if(!$('#tm-chat')) throw Error(document.body.innerText.slice(0,150))
    ${code}
  })()`)
  await require('./verify-ui.cjs')(wc,run,process.env.THREADMIND_UI_AUDIT)
  await reopen()
  await run(`
    if ($('#tm-hub').hidden !== false) throw Error('Expected default hub view')
    if (!$('.agent-card.st-green') || !$('.agent-card.st-gray')) throw Error('Expected green and gray agent cards')
    const cardHeights=[...document.querySelectorAll('.agent-card')].map(el=>el.getBoundingClientRect().height)
    if (cardHeights.length<2 || !cardHeights.every(h=>Math.abs(h-224)<=2)) throw Error('Fixed card height mismatch: '+JSON.stringify(cardHeights))
    if(!$('.hub-tools')||!$('.agent-card').getClientRects().length)throw Error('Routine controls should always be visible')
    const syncLink=$('.hub-sync-link')
    if(!syncLink?.offsetWidth||syncLink.scrollWidth>syncLink.clientWidth+1)throw Error('Sync status missing or clipped')
    click('showSyncSettings')
    if(!$('#hub-sync-settings').contains(document.activeElement))throw Error('Sync settings keyboard focus')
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
    click('viewChat')
    if($('#tm-chat').hidden)throw Error('Chat module hidden')
    const orbCanvas=$('#chat-orb-canvas')
    if(!orbCanvas || orbCanvas.getBoundingClientRect().width<40)throw Error('Missing 3D orb canvas')
    if($('#ask-form')||$('#ask-input')||$('#ask-panel'))throw Error('Ask UI should be removed')
    if($('[data-a="menu"]'))throw Error('History & settings drawer should be removed')
    click('project'); click('createProject')
    $('#new-project').value='桌面回读验证'; click('saveProject')
    click('viewHub')
  `)
  const db=new DatabaseSync(file,{readOnly:true})
  const read=()=>JSON.parse(db.prepare('select body from workspace').get().body)
  const state=read()
  assert.ok(state.data.projects.some(p=>p.name==='桌面回读验证'))
  assert.equal(state.v.p,state.data.projects.length-1)
  assert.equal(read().data.projects.at(-1).chats.length,0)
  console.log('Project creation and persistence OK')
  assert.equal(await run("return !document.querySelector('[data-a=\"aiConfig\"]') && !!document.querySelector('[data-a=\"toggleTheme\"]')"),true)
  console.log('AI setup UI removed, theme toggle present OK')
  // Seed data search and card detail via the 3D orb module's top search bar
  await run(`
    click('project');$('[data-a="choose:0"]').click()
    click('viewChat')
    const q=$('#tm-q')
    q.focus();q.value='参赛选思绪';q.dispatchEvent(new Event('input',{bubbles:true}))
    if(!$('#tm-results').textContent.includes('参赛选思绪'))throw Error('Search did not find seeded card')
    if(!$('[data-a^="hit:"]'))throw Error('Missing card hit result')
  `)
  console.log('Search over seeded cards OK')
  await require('./verify-bindings.cjs')(run,read,reopen,require('node:path').dirname(file))
  await require('./verify-ag.cjs')(run,read,reopen,require('node:path').dirname(file))
  await require('./verify-memory.cjs')(run,read,reopen,require('node:path').dirname(file))
  // External MCP write -> fs.watch push -> chat orb auto-refresh
  await run(`click('viewChat')`)
  const mcpMod = await import('../server/mcp-server.mjs')
  const extDb = new DatabaseSync(file)
  try {
    const activeProj = read().data.projects[read().v.p]
    const extRes = mcpMod.callTool(extDb, 'threadmind_save_checkpoint', {
      project: activeProj.id || activeProj.name,
      agent: 'codex',
      currentTask: '外部实时同步验证',
      memories: [{
        type: '决策',
        title: '外部实时同步验证卡',
        summary: '通过 MCP 直接写入数据库后自动刷新',
      }],
    })
    assert.ok(!extRes.isError, extRes.content[0].text)
  } finally {
    extDb.close()
  }
  const syncObserved = await run(`
    const q=$('#tm-q')
    q.focus()
    q.value='外部实时同步验证卡'
    for (let i = 0; i < 80; i++) {
      q.dispatchEvent(new Event('input',{bubbles:true}))
      if ($('#tm-results')?.textContent.includes('外部实时同步验证卡')) {
        return { chatVisible: !$('#tm-chat').hidden }
      }
      await new Promise(r => setTimeout(r, 50))
    }
    throw Error('Chat module did not auto-refresh after external MCP write')
  `)
  assert.equal(syncObserved.chatVisible, true)
  console.log('Realtime external MCP write -> watcher push -> chat orb auto-refresh OK')
  // Unified syncAndOrganize button regression
  const chatSync = await run(`
    const sync = $('.bar [data-a="syncAndOrganize"]')
    if (!sync?.offsetWidth || sync.textContent !== '同步并整理') return false
    sync.click()
    for (let i = 0; i < 100 && sync.disabled; i++) await new Promise(r => setTimeout(r, 25))
    const hasReview = !$('#tm-shade').hidden
    if (hasReview) click('dismiss')
    return !sync.disabled && !$('#tm-chat').hidden && hasReview
  `)
  assert.equal(chatSync, true)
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
    click('dismiss')
    click('showSyncSettings')
    const sub=()=> $('#hub-sync-settings .sync-capsule-sub')?.textContent || ''
    $('#hub-sync-settings [data-a="runIncrementalSync"]').click()
    for(let i=0;i<100 && !sub().includes('最新同步');i++) await new Promise(r=>setTimeout(r,25))
    if(!sub().includes('最新同步')) throw Error('Missing latest sync timestamp')
    click('manageSyncWorkspaces')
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
  const railLayout = await run(`
    const buttons = [...document.querySelectorAll('.rail-foot button, .rail-quick-history button')]
    const anyOverflow = buttons.some(el => el.scrollWidth > el.clientWidth + 2)
    const undoRect = document.querySelector('.rail-quick-history [data-a="undo"]').getBoundingClientRect()
    return { count: buttons.length, anyOverflow, undoTop: undoRect.top, halfH: window.innerHeight / 2 }
  `)
  assert.equal(railLayout.count, 3)
  assert.equal(railLayout.anyOverflow, false)
  assert.ok(railLayout.undoTop < railLayout.halfH)
  console.log('Sidebar undo/redo top placement & uncrowded footer OK')
  // Delete project modal, index safety, undo/redo and persistence
  const delTest = await run(`
    click('project')
    click('createProject')
    $('#new-project').value = '待删除验证项目'
    click('saveProject')
    click('project')
    const dlg = $('#tm-dialog')
    const overflowX = dlg.scrollWidth > dlg.clientWidth + 2
    const rows = [...dlg.querySelectorAll('.project-row')]
    const delBtns = dlg.querySelectorAll('.project-del-btn')
    if (delBtns.length !== rows.length) throw Error('Missing delete buttons in project list')
    const targetIdx = rows.length - 1
    $('[data-a="askDeleteProject:' + targetIdx + '"]').click()
    if (!$('#tm-dialog').textContent.includes('待删除验证项目')) throw Error('Delete confirm modal missing target name')
    $('[data-a="confirmDeleteProject:' + targetIdx + '"]').click()
    return { overflowX, targetIdx }
  `)
  assert.equal(delTest.overflowX, false)
  assert.ok(!read().data.projects.some(x => x.name === '待删除验证项目'))
  const activeAfterDel = read().data.projects[read().v.p]
  assert.ok(activeAfterDel)
  assert.ok(!(activeAfterDel.history || []).some(h => String(h.label).startsWith('删除项目：')))
  await run("click('undo')")
  assert.ok(read().data.projects.some(x => x.name === '待删除验证项目'))
  await run("click('redo')")
  assert.ok(!read().data.projects.some(x => x.name === '待删除验证项目'))
  // Delete non-active project keeps current project active
  const nonActiveDel = await run(`
    click('project')
    click('createProject')
    $('#new-project').value = '保留当前项目测试'
    click('saveProject')
    const addedIdx = document.querySelectorAll('.project-row').length
    click('project')
    const total = document.querySelectorAll('.project-row').length
    $('[data-a="choose:0"]').click()
    click('project')
    $('[data-a="askDeleteProject:' + (total - 1) + '"]').click()
    $('[data-a="confirmDeleteProject:' + (total - 1) + '"]').click()
    return { total }
  `)
  assert.equal(read().v.p, 0)
  assert.ok(!read().data.projects.some(x => x.name === '保留当前项目测试'))
  console.log('Delete project modal, index safety, undo/redo and persistence OK')
  // Custom Agent modal, presets, dynamic MCP install & delete
  const customUi = await run(`
    click('mcpGuide')
    for (let i = 0; i < 40 && !document.querySelector('[data-a="openAddCustomAgent"]'); i++) await new Promise(r => setTimeout(r, 25))
    click('openAddCustomAgent')
    for (let i = 0; i < 40 && !document.querySelector('[data-preset="claude-code"]'); i++) await new Promise(r => setTimeout(r, 25))
    document.querySelector('[data-preset="claude-code"]').click()
    const filledName = $('#ca-name').value
    const dlg = $('#tm-dialog')
    const overflowX = dlg.scrollWidth > dlg.clientWidth + 2
    $('#ca-save').click()
    for (let i = 0; i < 40 && !document.querySelector('[data-a="mcpInstall:claude-code"]'); i++) await new Promise(r => setTimeout(r, 25))
    const hasBadge = !!document.querySelector('.custom-agent-badge')
    click('mcpInstall:claude-code')
    for (let i = 0; i < 40 && !document.querySelector('[data-a="mcpInstall:claude-code"]')?.textContent.includes('已永久接通'); i++) await new Promise(r => setTimeout(r, 25))
    const installedOk = document.querySelector('[data-a="mcpInstall:claude-code"]')?.textContent.includes('已永久接通')
    click('deleteCustomAgent:claude-code')
    click('confirmDeleteCustomAgent:claude-code')
    for (let i = 0; i < 40 && document.querySelector('[data-a="mcpInstall:claude-code"]'); i++) await new Promise(r => setTimeout(r, 25))
    const removedOk = !document.querySelector('[data-a="mcpInstall:claude-code"]')
    return { filledName, overflowX, hasBadge, installedOk, removedOk }
  `)
  assert.deepEqual(customUi, { filledName: 'Claude Code', overflowX: false, hasBadge: true, installedOk: true, removedOk: true })
  console.log('Custom Agent modal, presets, dynamic MCP install & delete OK')
  await run(`
    click('viewChat')
    const c=$('#chat-orb-canvas')
    const cr=c.getBoundingClientRect()
    if(cr.width<=40 || cr.height<=40) throw Error('Orb canvas invalid size: '+cr.width+'x'+cr.height)
    if(getComputedStyle($('#chat-orb-bubbles')).pointerEvents!=='none') throw Error('Bubbles must be decorative pointer-events:none')
    const q=$('#tm-q')
    q.focus()
    q.value='参赛选思绪'
    q.dispatchEvent(new Event('input',{bubbles:true}))
    const hit=$('[data-a^="hit:"]')
    if(!hit) throw Error('Missing search hit for seeded card')
    hit.click()
    if($('#tm-shade').hidden || !$('#tm-dialog').textContent.includes('参赛选思绪')) throw Error('Card detail modal missing')
    click('dismiss')
  `)
  console.log('3D particle orb canvas, decorative bubbles and card detail modal OK')
  await run(`
    click('viewHub')
    click('stages')
    if(!$('#tm-dialog').textContent.includes('项目进展'))throw Error('Stages modal missing content')
    if($('#tm-dialog').scrollWidth>$('#tm-dialog').clientWidth+2)throw Error('Stages modal overflow')
    click('dismiss')
  `)
  console.log('Stages modal OK')
  await require('./verify-project-sync.cjs')(run,read,reopen,file)
  db.close()
  if(process.platform==='win32'){
    const fs=require('node:fs'),path=require('node:path')
    const {openStore}=require('./store.cjs')
    const {saveBackup}=require('./backup.cjs')
    const {offlineDialog}=require('./recovery.cjs')
    const dir=fs.mkdtempSync(path.join(path.dirname(file),'restore-test-'))
    const broken=path.join(dir,'memory.db'), backup=path.join(dir,'copy.tmbackup')
    const source=openStore(file)
    let snapshot
    try{snapshot=source.read()}finally{source.close()}
    saveBackup(backup,snapshot)
    fs.writeFileSync(broken,'damaged')
    await offlineDialog(dir,{
      showOpenDialog:async()=>({filePaths:[backup]}),
      showMessageBox:async()=>({response:1}),
    })
    const restored=openStore(broken)
    try{assert.deepEqual(restored.read().sources,snapshot.sources)}finally{restored.close()}
    console.log('Offline recovery from damaged SQLite workspace OK')
  }
  console.log('Desktop SQLite reopen, source identity, undo/redo and trace OK')
}
