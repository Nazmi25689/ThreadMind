const fs=require('node:fs')
const path=require('node:path')
const assert=require('node:assert/strict')
const {dialog}=require('electron')

module.exports=async function verifyBindings(run,read,reopen,dir) {
  const first=path.join(dir,'测试.txt'), second=path.join(dir,'第二个.md')
  fs.writeFileSync(first,'第一条\r\n第二条\r\n')
  fs.writeFileSync(second,'仅保存原文')
  const original=dialog.showOpenDialog
  dialog.showOpenDialog=async()=>({canceled:false,filePaths:[first,second]})
  const current=()=>read().data.projects.at(-1)
  const wait=`async function wait(selector,word=''){
    for(let i=0;i<150;i++) {
      const el=$(selector)
      if (el && el.textContent.includes(word)) return
      await new Promise(r=>setTimeout(r,20))
    }
    throw Error(selector+word+' '+$('#tm-dialog').innerText)
  }`
  const open="click('menu');click('sources');"
  const check=`click('syncFile:0');await wait('[data-a="sourceOnly"]');`
  const accept="click('addChat');click('acceptChat');"
  await run(wait+open+`click('bindFiles');await wait('[data-a="syncFile:1"]')
    click('bindFiles');await wait('#binding-status','已绑定到')
    click('syncFile:1');await wait('[data-a="sourceOnly"]');click('sourceOnly')`)
  dialog.showOpenDialog=original
  assert.equal(current().bindings.length,2)
  await reopen()
  await run(wait+open+check+accept)
  const before=current(), count=Object.keys(before.cards).length
  assert.equal(before.bindings[0].chunks.length,1)
  const old=before.bindings[0].chunks[0]
  await run(wait+open+"click('syncFile:0');await wait('#binding-status','无变化');click('dismiss')")
  assert.deepEqual(current(),before)
  fs.appendFileSync(first,'第三条\n')
  assert.equal(await run(wait+open+check+"const text=$('#tm-text').value;"+accept+"return text"),'第三条')
  assert.equal(Object.keys(current().cards).length,count+1)
  fs.writeFileSync(first,'第一条\n更正内容\n第三条\n')
  const changed=await run(wait+open+check+"const text=$('#tm-text').value;"+accept+"return text")
  assert.equal(changed,'更正内容')
  assert.equal(current().chats[old],before.chats[old])
  assert.deepEqual(Object.values(current().cards).at(-1).refs,[[current().chats.length-1,1]])
  await reopen()
  await run(wait+open+"click('syncFile:0');await wait('#binding-status','无变化');click('dismiss')")
  fs.writeFileSync(first,'第一条\n第三条')
  await run(wait+open+check+"click('sourceOnly')")
  assert.equal(Object.keys(current().cards).length,count+2)
  const originalFetch=globalThis.fetch
  const previousTopics=current().topics
  let sent
  globalThis.fetch=async(url,options)=>{
    assert.equal(url,'https://fixture.invalid/v1/chat/completions')
    sent=JSON.parse(JSON.parse(options.body).messages[1].content)
    const content=JSON.stringify({ideas:[{title:'新增',summary:'新内容',topic:'新进展',type:'想法',lines:[1]}]})
    return {ok:true,json:async()=>({choices:[{message:{content}}]})}
  }
  try {
    fs.appendFileSync(first,'\n用户：只发送这一行')
    await run(wait+`
      click('aiConfig')
      $('#tm-ai-mode').value='custom'
      $('#ai-enabled').checked=true
      $('#ai-base-url').value='https://fixture.invalid/v1'
      $('#ai-custom-model').value='fixture'
      $('#ai-api-key').value='fixture'
      click('saveAiConfig')
    `+open+check+`click('organize');await wait('.tm-include');click('acceptChat')`)
    assert.deepEqual(sent.lines,[[1,'用户：只发送这一行']])
    assert.deepEqual(Object.keys(sent).sort(),['lines','task'])
    assert.ok(sent.task.includes('空白项目'))
    assert.equal(Object.values(current().cards).at(-1).origin,'api')
    assert.deepEqual(current().topics,[...previousTopics,'新进展'])
    assert.equal(Object.values(current().cards).at(-1).c,previousTopics.length)
    await reopen()
    assert.ok(await run("return document.querySelector('[data-a=\"topic:1\"]').textContent.includes('新进展')"))
  } finally {globalThis.fetch=originalFetch}
  console.log('Mock desktop API: only new rows and topics sent')
  fs.unlinkSync(first)
  await run(wait+open+"click('syncFile:0');await wait('#binding-status','无法读取');click('unbindFile:0')")
  assert.equal(current().bindings.length,1)
  await run("click('dismiss');click('undo')")
  assert.equal(current().bindings.length,2)
  assert.equal(current().chats[old],before.chats[old])
  console.log('Bindings OK: multiple, duplicate, reload, append, rewrite, delete, missing file and undo')
}
