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
    if($('#tm-chat').classList.contains('is-chatting'))throw Error('Expected idle orb state')
    if(document.querySelectorAll('[data-example]').length<5)throw Error('Missing chat example chips')
    click('project'); click('createProject')
    $('#new-project').value='桌面回读验证'; click('saveProject')
    click('viewChat')
    click('menu'); click('new')
    $('#tm-title').value='粒子球对话验证卡'
    $('#tm-branch').value='思绪对话 / 视觉升级'
    click('review')
    if(!$('#tm-shade').hidden) click('dismiss')
    click('undo')
    click('menu'); click('import'); $('#tm-text').value='用户：参赛案例 使用离线模式'+ '。'.repeat(12000)
    click('addChat'); click('acceptChat')
    click('viewChat')
    click('syncAndOrganize')
    for(let i=0;i<100 && $('.bar [data-a="syncAndOrganize"]')?.disabled;i++) await new Promise(r=>setTimeout(r,25))
    if(!$('#deep-apply')||!$('#deep-select-all'))throw Error('Review or select-all missing')
    const deepDlg = $('#tm-dialog')
    if(deepDlg.scrollWidth > deepDlg.clientWidth + 2)throw Error('Review horizontal overflow')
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
  assert.ok(await run(`click('viewChat');const q=$('#tm-q');q.focus();q.value='使用离线模式';q.dispatchEvent(new Event('input',{bubbles:true}));const ok=$('#tm-results').textContent.includes('使用离线模式');return ok`))
  assert.ok(await run("return (await window.threadmindDesktop.ai('/api/ai/status')).ok"))
  assert.ok(await run("return !$('[data-a=\"recall\"]')"))
  console.log('Recall UI removed OK')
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
    const nested=JSON.parse(raw)
    Object.values(nested.project.cards)[0].branch='开发 / 画布'
    await choose(JSON.stringify(nested))
    $('#project-preview button').click()
    return rejected
  `)
  assert.equal(transfer,true)
  const copies=read().data.projects
  assert.equal(copies.at(-1).name,'桌面回读验证（副本 1）')
  assert.equal(copies.at(-2).id,p.id)
  assert.notEqual(copies.at(-1).id,p.id)
  assert.deepEqual(copies.at(-1).cards[Object.keys(p.cards)[0]].refs,[[0,0]])
  assert.equal(copies.at(-1).cards[Object.keys(p.cards)[0]].branch,'开发 / 画布')
  console.log('Project transfer, duplicate names and broken reference rejection OK')
  await require('./verify-bindings.cjs')(run,read,reopen,require('node:path').dirname(file))
  const layout=await run(`
    click('viewChat');click('project');click('createProject')
    $('#new-project').value='动态主题检查'
    $('#new-topics').value=Array.from({length:12},(_,i)=>'项目的第'+(i+1)+'个长名称主题').join('\\n')
    click('saveProject');click('viewChat')
    click('menu'); click('import')
    $('#tm-text').value=Array.from({length:13},(_,i)=>'用户：想法 '+i).join('\\n')
    click('addChat')
    document.querySelectorAll('#tm-review select').forEach((el,i)=>el.value=String(Math.min(i,11)))
    click('acceptChat')
    const q=$('#tm-q')
    q.focus()
    q.value='想法 11'
    q.dispatchEvent(new Event('input',{bubbles:true}))
    return { hit: !!$('#tm-results')?.textContent.includes('想法 11') }
  `)
  assert.equal(layout.hit, true)
  assert.equal(read().data.projects[read().v.p].topics.length, 12)
  assert.ok(Object.keys(read().data.projects[read().v.p].cards).length >= 13)
  await reopen()
  assert.equal(read().data.projects[read().v.p].topics.length, 12)
  console.log('12 topics, 13 ideas: import, search and reload OK')
  await require('./verify-memory.cjs')(run,read,reopen,require('node:path').dirname(file))
  await require('./verify-ag.cjs')(run,read,reopen,require('node:path').dirname(file))
  // External MCP write -> fs.watch push -> chat orb auto-refresh
  await run(`click('viewChat')`)
  const mcpMod = await import('../server/mcp-server.mjs')
  const extDb = new DatabaseSync(file)
  try {
    const activeProj = read().data.projects[read().v.p]
    const extRes = mcpMod.callTool(extDb, 'threadmind_propose_memory', {
      project: activeProj.id || activeProj.name,
      agent: 'codex',
      type: '决策',
      title: '外部实时同步验证卡',
      summary: '通过 MCP 直接写入数据库后自动刷新',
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
  const menuLayout = await run(`
    click('menu')
    const dlg = $('#tm-dialog')
    const modules = dlg.querySelectorAll('.menu-module').length
    const overflowX = dlg.scrollWidth > dlg.clientWidth + 2
    click('dismiss')
    return { modules, overflowX }
  `)
  assert.equal(menuLayout.modules, 6)
  assert.equal(menuLayout.overflowX, false)
  await run(`
    click('menu')
    click('workspaceBackup')
    if(!$('#backup-status')||!$('[data-a="backupWorkspace"]')||!$('[data-a="restoreWorkspace"]'))
      throw Error('Workspace backup controls missing')
    click('dismiss')
  `)
  console.log('Modular history & settings drawer: 6 modules, no horizontal overflow OK')
  await run(`
    click('menu');click('memoryHealth')
    const ready=async()=>{
      for(let i=0;i<100&&!$('[data-health-ready]');i++)await new Promise(r=>setTimeout(r,20))
      if(!$('[data-health-ready]'))throw Error('Missing health panel '+$('#tm-dialog').innerText.slice(0,120))
      if($('#tm-dialog').scrollWidth>$('#tm-dialog').clientWidth+2)throw Error('Health overflow')
    }
    await ready()
    click('healthToggle:on');await ready()
    click('healthToggle:off');await ready()
    click('dismiss')
  `)
  console.log('Desktop health panel, project toggle and layout OK')
  const railLayout = await run(`
    const buttons = [...document.querySelectorAll('.rail-foot button, .rail-quick-history button')]
    const anyOverflow = buttons.some(el => el.scrollWidth > el.clientWidth + 2)
    const undoRect = document.querySelector('.rail-quick-history [data-a="undo"]').getBoundingClientRect()
    return { count: buttons.length, anyOverflow, undoTop: undoRect.top, halfH: window.innerHeight / 2 }
  `)
  assert.equal(railLayout.count, 4)
  assert.equal(railLayout.anyOverflow, false)
  assert.ok(railLayout.undoTop < railLayout.halfH)
  console.log('Sidebar undo/redo top placement & uncrowded footer OK')
  const themeSync = await run(`
    const parseRgb = (str) => {
      const m = str.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?/)
      if (m) return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] === undefined ? 1 : Number(m[4]) }
      const s = str.match(/color\\(srgb\\s+([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)(?:\\s*\\/\\s*([\\d.]+))?/)
      if (s) return { r: Number(s[1]) * 255, g: Number(s[2]) * 255, b: Number(s[3]) * 255, a: s[4] === undefined ? 1 : Number(s[4]) }
      return null
    }
    const luma = (el, prop = 'backgroundColor') => {
      const val = getComputedStyle(el)[prop]
      const c = parseRgb(val)
      if (prop === 'backgroundColor' && (!c || c.a === 0)) {
        const bgImg = getComputedStyle(el).backgroundImage || ''
        const stops = [...bgImg.matchAll(/(?:rgba?\\([^)]+\\)|color\\(srgb\\s+[^)]+\\))/g)].map(x => parseRgb(x[0])).filter(Boolean)
        if (stops.length) {
          return stops.reduce((sum, s) => sum + (s.r + s.g + s.b) / 3, 0) / stops.length
        }
      }
      if (!c) return -1
      return (c.r + c.g + c.b) / 3
    }
    const checkDark = (label, sel, checkText = true) => {
      const el = $(sel)
      if (!el) throw Error('Theme test missing selector: ' + sel)
      const bg = luma(el)
      if (!(bg >= 0 && bg < 95)) throw Error(label + ' background not dark (' + bg.toFixed(1) + '): ' + getComputedStyle(el).backgroundColor)
      if (checkText) {
        const fg = luma(el, 'color')
        if (!(fg > 160)) throw Error(label + ' text not light (' + fg.toFixed(1) + '): ' + getComputedStyle(el).color)
      }
    }
    click('menu')
    const sel = $('#tm-theme')
    sel.value = 'dark'
    sel.dispatchEvent(new Event('change', { bubbles: true }))
    await new Promise(r => setTimeout(r, 260))
    click('dismiss')
    // Left rail
    checkDark('rail', '#tm-rail')
    checkDark('rail brand', '#tm-rail button.brand')
    checkDark('rail quick btn', '.rail-quick-btn')
    checkDark('rail foot btn', '.rail-foot button')
    // Collaboration overview
    click('viewHub')
    checkDark('hub hero', '.hub-hero')
    checkDark('hub agent card', '.agent-card')
    if ($('.sync-capsule')) checkDark('sync capsule', '.sync-capsule')
    checkDark('stat pill', '.stat-pill')
    // Agent detail
    const firstAgent = $('.agent-card')
    if (!firstAgent) throw Error('No agent card to inspect theme')
    firstAgent.click()
    checkDark('agent head', '.module-head-card')
    checkDark('agent sub-tabs', '.sub-tabs', false)
    checkDark('agent module card', '.module-card')
    checkDark('agent input', '.module-card input')
    // MCP warehouse
    click('mcpGuide')
    for (let i = 0; i < 40 && !$('.mcp-target-card'); i++) await new Promise(r => setTimeout(r, 25))
    checkDark('mcp head', '.module-head-card')
    checkDark('mcp target card', '.mcp-target-card')
    checkDark('mcp tool item', '.tool-list li')
    // History & settings drawer
    click('menu')
    checkDark('drawer dialog', '#tm-dialog')
    checkDark('drawer module', '.menu-module')
    checkDark('drawer tile', '.menu-quick-tile')
    const drawerSep = getComputedStyle($('#tm-dialog')).backgroundColor !== getComputedStyle($('.menu-module')).backgroundColor
    if (!drawerSep) throw Error('Drawer backdrop should differ from .menu-module (var(--base) fix)')
    click('dismiss')
    // Chat orb screen
    click('viewChat')
    checkDark('chat root', '#tm-shop')
    checkDark('chat bar', '.bar.paper')
    checkDark('chat form', '#ask-form')
    // Switch back to light and verify restoration
    click('menu')
    const sel2 = $('#tm-theme')
    sel2.value = 'light'
    sel2.dispatchEvent(new Event('change', { bubbles: true }))
    await new Promise(r => setTimeout(r, 260))
    const lightRail = luma($('#tm-rail'))
    if (!(lightRail > 220)) throw Error('Rail did not restore light background: ' + lightRail.toFixed(1))
    click('dismiss')
    return { drawerSep, lightRail }
  `)
  assert.equal(themeSync.drawerSep, true)
  console.log('Dark/light theme sync across rail, hub, agent, MCP, drawer and canvas OK')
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
    click('menu'); click('new')
    $('#tm-title').value='粒子球详情弹窗验证'
    $('#tm-branch').value='思绪对话'
    click('review'); if(!$('#tm-shade').hidden) click('dismiss')
    const q=$('#tm-q')
    q.focus()
    q.value='粒子球详情弹窗验证'
    q.dispatchEvent(new Event('input',{bubbles:true}))
    const hit=$('[data-a^="hit:"]')
    if(!hit) throw Error('Missing search hit for new card')
    hit.click()
    if($('#tm-shade').hidden || !$('#tm-dialog').textContent.includes('粒子球详情弹窗验证')) throw Error('Card detail modal missing')
    click('dismiss')
  `)
  console.log('3D particle orb canvas, decorative bubbles and card detail modal OK')
  await run(`
    click('menu');click('memoryHealth')
    for(let i=0;i<100&&!$('[data-health-ready]');i++)await new Promise(r=>setTimeout(r,20))
    if(!$('#tm-dialog').textContent.includes('衍生向量缓存'))throw Error('Missing cache stats in health panel')
    click('clearSemanticCache')
    for(let i=0;i<100&&!$('[data-health-ready]');i++)await new Promise(r=>setTimeout(r,20))
    if($('#tm-dialog').scrollWidth>$('#tm-dialog').clientWidth+2)throw Error('Health overflow after cache clear')
    click('dismiss')
    click('menu');click('onboarding')
    if(!$('.onboard-modal')||$('#tm-dialog').scrollWidth>$('#tm-dialog').clientWidth+2)throw Error('Onboarding modal invalid or overflow')
    click('dismiss')
    click('menu');click('onboarding');click('stages')
    if(!$('#tm-dialog').textContent.includes('项目进展'))throw Error('Stages modal missing content')
    click('dismiss')
  `)
  console.log('Health cache cleanup, onboarding modal & stages modal OK')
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
  console.log('Desktop SQLite reopen, source identity, undo/redo, trace and local API status OK')
}


