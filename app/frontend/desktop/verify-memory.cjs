const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {dialog}=require('electron')
module.exports=async function verifyMemory(run,read,reopen,dir){
  const current=()=>read().data.projects.at(-1)
  const content='用户：界面采用纯二维画布'
  const upload=(name,text=content)=>`
    click('menu'); click('import')
    $('#tm-name').value=${JSON.stringify(name)}
    $('#tm-text').value=${JSON.stringify(text)}
    click('addChat')
  `
  await run(`click('project');click('createProject');$('#new-project').value='多来源核对';click('saveProject')`+upload('甲')+"click('acceptChat')")
  const md=await run(`
    click('menu');click('inbox')
    if(!$('#tm-dialog [data-a^="hit:"]'))throw Error('No pending idea')
    click('dismiss');click('menu')
    let url
    const old=HTMLAnchorElement.prototype.click
    HTMLAnchorElement.prototype.click=function(){url=this.href}
    click('exportNotes');HTMLAnchorElement.prototype.click=old
    click('dismiss')
    return await (await fetch(url)).text()
  `)
  assert.match(md,/待确认/)
  assert.match(md,/出处 · 甲/)
  const id=Object.keys(current().cards)[0]
  const card=()=>current().cards[id]
  await run(upload('乙')+"click('acceptChat')")
  assert.deepEqual(card().refs,[[0,0],[1,0]])
  assert.equal(Object.keys(current().cards).length,1)
  await run("click('undo')")
  assert.equal(card().refs.length,1)
  await run("click('menu');click('redo')")
  await reopen()
  const needle=(String(card().title||'')||'界面').slice(0,4)
  const open="const q=$('#tm-q');q.focus();q.value="+JSON.stringify(needle)+";q.dispatchEvent(new Event('input',{bubbles:true}));"+
    "const hitEl=[...document.querySelectorAll('#tm-results [data-a]')].find(e=>e.dataset.a.indexOf('hit:"+id+":')===0);"+
    "if(!hitEl)throw Error('Search hit missing: '+$('#tm-results').innerText.slice(0,160));"+
    "hitEl.click();"
  await run(open+"click('decision');$('.keep-ref').checked=false;$('#tm-decision').value='已确认';$('#tm-locked').checked=true;click('saveDecision')")
  assert.equal(card().state,'已确认')
  assert.equal(card().locked,true)
  assert.deepEqual(card().refs,[[1,0]])
  const lock=await run(upload('丙')+"return [...$('#tm-match0').options].map(o=>o.value)")
  assert.deepEqual(lock,['new','link:'+id])
  await run("click('acceptChat');click('menu');click('inbox')")
  assert.equal(await run(`return $('#tm-dialog').textContent.includes('与锁定卡同名') && !$('#tm-dialog [data-a^="quickState:"][data-a$=":已确认"]')`),true)
  await run("click('dismiss');click('undo')")
  await run(open+"click('decision');$('#tm-locked').checked=false;click('saveDecision')")
  assert.equal(card().locked,false)
  const near=await run(upload('丁','用户：界面暂缓采用纯二维画布')+"return $('#tm-match0').value")
  assert.equal(near,'new')
  await run(`$('#tm-match0').value='link:${id}';click('acceptChat')`)
  assert.equal(current().edges.at(-1)[1],id)
  assert.equal(card().refs.length,1)
  const file=path.join(dir,'sessions.json')
  const thread=(id,title)=>({id,title,messages:[{role:'user',content:'资料'+id}]})
  fs.writeFileSync(file,JSON.stringify([thread('a','会话甲'),thread('b','会话乙')]))
  const original=dialog.showOpenDialog
  dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]})
  const wait=`async function wait(sel){
    for(let i=0;i<150;i++) {
      if($(sel))return
      await new Promise(r=>setTimeout(r,20))
    }
    throw Error(sel+$('#tm-dialog').textContent)
  }`
  const select=`click('syncFile:0');await wait('[data-a="thread:0:1"]');click('thread:0:1');await wait('[data-a="sourceOnly"]');click('sourceOnly')`
  try {
    await run(wait+`click('menu');click('sources');click('bindFiles');await wait('[data-a="syncFile:0"]');`+select)
  } finally {dialog.showOpenDialog=original}
  assert.equal(current().bindings[0].sessions[0].key,'b')
  await reopen()
  await run(wait+"click('menu');click('sources');"+select.replaceAll('thread:0:1','thread:0:0'))
  assert.deepEqual(current().bindings[0].sessions.map(s=>s.key),['b','a'])
  const folder=path.join(dir,'folder')
  fs.mkdirSync(folder)
  fs.writeFileSync(path.join(folder,'接受.md'),'这里是测试')
  fs.writeFileSync(path.join(folder,'排除.exe'),'不会读取')
  fs.mkdirSync(path.join(folder,'sub'))
  dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]})
  try {
    await run(wait+`click('menu');click('sources');click('bindFolder');await wait('[data-a="listFolder:0"]')
    click('listFolder:0');await wait('#choose-files')
    if(document.querySelectorAll('.folder-choice').length!==1)throw Error('unexpected files')
    $('.folder-choice').checked=true;$('#choose-files').click()
    await wait('[data-a="syncFile:1"]');click('dismiss')`)
  } finally {dialog.showOpenDialog=original}
  assert.equal(current().bindings[1].name,'接受.md')
  assert.equal(await run(`
    $('#tm-q').focus();$('#tm-q').value='资料b';$('#tm-q').dispatchEvent(new Event('input',{bubbles:true}))
    $('#tm-results [data-a^="chat:"]').click()
    return $('.chat-scroll-body .chosen').textContent.includes('资料b')
  `),true)
  await run(`click('dismiss');click('menu');click('versions')
    $('#version-name').value='核对完毕';click('markVersion');click('dismiss')`)
  const countBefore=current().chats.length
  await run(upload('新增记录','新增记录不应进入历史版本')+"click('acceptChat')")
  await reopen()
  await run(`
    click('menu');click('versions')
    const milestone=[...document.querySelectorAll('[data-a^="compareVersion:"]')].find(el=>el.textContent.includes('核对完毕'))
    milestone.click();$('#tm-dialog [data-a^="restoreVersion:"]').click()
  `)
  assert.equal(current().chats.length,countBefore)
  assert.equal(read().milestones.length,2)
  assert.equal(current().folders.length,1)
  await reopen()
  await run("click('undo')")
  assert.equal(current().chats.length,countBefore+1)
  await run(`click('menu');click('projectPrivacy');$('#project-local').checked=true;click('savePrivacy')`)
  await reopen()
  assert.equal(current().localOnly,true)
  assert.ok(await run(`
    click('viewChat')
    $('#ask-input').value='目前进度'
    $('#ask-form').requestSubmit()
    return !$('#ask-send') && $('#ask-content').textContent.includes('仅本地')
  `))
  assert.equal(await run("click('menu');click('import');return !!document.querySelector('[data-a=organize]')"),false)
  assert.equal(await run(`$('#tm-text').value='email: fake@example.invalid';$('#tm-text').oninput();return $('#tm-err').textContent.includes('敏感')`),true)
  // Verify quickState confirm/undo/reopen flow in unified inbox
  const quickId=await run(`click('dismiss');click('menu');click('inbox');click('inbox:1');const btn=$('[data-a^="quickState:"][data-a$=":已确认"]');const id=btn.dataset.a.split(':')[1];btn.closest('details').querySelector('summary').click();btn.click();return id`)
  assert.equal(current().cards[quickId].state,'已确认')
  await run(`click('dismiss');click('undo')`)
  const undone = structuredClone(current().cards[quickId])
  await reopen()
  assert.deepEqual(current().cards[quickId],undone)
  assert.notEqual(current().cards[quickId].state,'已确认')
  await run(`click('menu');click('redo')`)
  await reopen()
  assert.equal(current().cards[quickId].state,'已确认')
  console.log('Inbox quickState confirm, undo and persistence OK')
  console.log('Project local-only and sensitive preview OK')
  console.log('Folder filtering, raw search, milestones, restore and undo OK')
  console.log('Multi-source correction, lock, undo, related cards and JSON sessions OK')
}
