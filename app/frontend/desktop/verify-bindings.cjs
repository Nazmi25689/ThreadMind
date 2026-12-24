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
  const gatewayCalls=[]
  globalThis.fetch=async(url,options)=>{
    if(url==='https://gateway.fixture.invalid/v1/chat/completions'){
      gatewayCalls.push(options.headers.Authorization)
      return {ok:true,json:async()=>({model:'test',choices:[{message:{content:'OK'}}]})}
    }
    if(url==='https://api.deepseek.com/chat/completions'){
      assert.equal(options.headers.Authorization,'Bearer fixture-deepseek')
      assert.equal(JSON.parse(options.body).model,'fixture-new-model')
      return {ok:true,json:async()=>({model:'deepseek-flash',choices:[{message:{content:'OK'}}]})}
    }
    assert.equal(url,'https://fixture.invalid/v1/chat/completions')
    sent=JSON.parse(JSON.parse(options.body).messages[1].content)
    if(sent.sources){
      if(sent.question==='还有呢？'){
        assert.equal(sent.history[0].answer,'找到了这条原话')
        const content=JSON.stringify({answers:[{text:'第二轮回答',sources:[1]}]})
        return {ok:true,json:async()=>({choices:[{message:{content}}]})}
      }
      const source=sent.sources.find(row=>row.label.startsWith('原话') && row.text.includes('只发送这一行'))
      assert.ok(source)
      const content=JSON.stringify({answers:[
        {text:'找到了这条原话',sources:[source.number]},
        {text:'无效引用内容',sources:[999]},
      ]})
      return {ok:true,json:async()=>({choices:[{message:{content}}]})}
    }
    if(sent.cards){
      assert.ok(sent.cards.length>0&&sent.cards.every(c=>!c.refs&&!c.sourceSession))
      return {ok:true,json:async()=>({choices:[{message:{content:'{"suggestions":[]}'}}]})}
    }
    const content=JSON.stringify({ideas:[{title:'新增',summary:'新内容',topic:'新进展',type:'想法',lines:[1]}]})
    return {ok:true,json:async()=>({choices:[{message:{content}}]})}
  }
  try {
    await run(wait+`
      click('aiConfig')
      const mode=$('#tm-ai-mode'),source=$('#tm-csg-source'),input=$('#csg-key')
      mode.value='default';mode.dispatchEvent(new Event('change'))
      if(source.value!=='env'||input.value||!input.parentElement.hidden)throw Error('Default key mode')
      click('testAi')
      await wait('#ai-test-status','连接成功')
      source.value='manual';source.dispatchEvent(new Event('change'))
      if(input.parentElement.hidden)throw Error('Missing manual key field')
      click('testAi')
      await wait('#ai-test-status','请先输入')
      input.value='gw-sk-fixture'
      click('testAi')
      await wait('#ai-test-status','连接成功')
      click('saveAiConfig')
      if(localStorage.getItem('threadmind:ai-config:v1').includes('gw-sk-fixture'))throw Error('Manual key persisted')
      click('aiConfig')
      if($('#csg-key').value!=='gw-sk-fixture'||$('#ai-api-key').value)throw Error('Key isolation')
      $('#tm-csg-source').value='env'
      $('#tm-csg-source').dispatchEvent(new Event('change'))
      if($('#csg-key').value)throw Error('Manual key not cleared')
      click('testAi')
      await wait('#ai-test-status','连接成功')
      click('dismiss')
    `)
    assert.deepEqual(gatewayCalls,['Bearer fixture-env','Bearer gw-sk-fixture','Bearer fixture-env'])
    if(process.platform==='win32'){
      const vault=require('./credentials.cjs')('https://gateway.fixture.invalid/v1',true)
      const config={manualOpenCSG:true}
      try{
        await run(wait+`
          click('aiConfig')
          await wait('#remember-key:enabled')
          if($('#remember-key').checked)throw Error('Must opt in')
          $('#remember-key').checked=true
          $('#csg-key').value='fixture-remembered'
          click('saveAiConfig')
          await wait('#tm-shade[hidden]')
          if(JSON.stringify(localStorage).includes('fixture-remembered'))throw Error('Key leaked')
        `)
        assert.equal(await vault('exists',{useCustom:true,baseUrl:'https://fixture.invalid/v1'}),'')
        await reopen()
        await run(wait+`
          click('aiConfig')
          await wait('#remember-key:checked')
          if($('#csg-key').value)throw Error('Saved key exposed')
          click('testAi')
          await wait('#ai-test-status','连接成功')
          $('#remember-key').checked=false
          click('saveAiConfig')
          await wait('#tm-shade[hidden]')
        `)
        assert.equal(gatewayCalls.at(-1),'Bearer fixture-remembered')
        assert.equal(await vault('exists',config),'')
        const other={useCustom:true,provider:'custom',baseUrl:'https://fixture.invalid/v1',apiKey:'fixture-a'}
        try{
          await vault('write',other)
          assert.equal(await vault('exists',{...other,provider:'deepseek'}),'')
          assert.equal(await vault('exists',{...other,baseUrl:other.baseUrl+'/other'}),'')
          await vault('write',{...other,apiKey:'fixture-b'})
          assert.equal(await vault('read',other),'fixture-b')
        }finally{await vault('delete',other)}
        console.log('Windows Credential Manager save, reload, isolation and deletion OK')
      }finally{await vault('delete',config)}
    }
    fs.appendFileSync(first,'\n用户：只发送这一行')
    await run(wait+`
      click('aiConfig')
      const mode=$('#tm-ai-mode'),key=$('#ai-api-key'),url=$('#ai-base-url')
      const selectProvider=id=>{mode.value=id;mode.dispatchEvent(new Event('change'))}
      const saved=localStorage.getItem('threadmind:ai-config:v1')
      selectProvider('deepseek')
      $('#ai-custom-model').value='fixture-new-model'
      key.value='fixture-deepseek'
      click('testAi')
      await wait('#ai-test-status','连接成功')
      if(localStorage.getItem('threadmind:ai-config:v1')!==saved)throw Error('Test changed saved provider')
      click('saveAiConfig')
      if(localStorage.getItem('threadmind:ai-config:v1').includes('fixture-deepseek'))throw Error('Persisted key')
      click('aiConfig')
      if($('#ai-custom-model').value!=='fixture-new-model')throw Error('Model not restored')
      const switchTo=id=>{const el=$('#tm-ai-mode');el.value=id;el.dispatchEvent(new Event('change'))}
      for(const [id,host,model] of [['qwen','dashscope.aliyuncs.com','qwen-plus'],['openai','api.openai.com','gpt-4o-mini']]){
        switchTo(id)
        if($('#ai-api-key').value||!$('#ai-base-url').readOnly||new URL($('#ai-base-url').value).hostname!==host||$('#ai-custom-model').value!==model)throw Error('Provider isolation '+id)
        $('#ai-api-key').value='fixture-other'
      }
      switchTo('deepseek')
      if($('#ai-custom-model').value!=='fixture-new-model')throw Error('Provider lost custom model')
      switchTo('custom')
      if($('#ai-base-url').readOnly||$('#ai-base-url').value||$('#ai-api-key').value)throw Error('Custom fields not reset')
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
    await run(wait+`
      click('syncAndOrganize')
      $('#deep-ai').click()
      await wait('#deep-status','AI 核对')
      click('dismiss')
    `)
    assert.ok(sent.cards?.length)
    await run(wait+`
      click('viewChat')
      const input=$('#ask-input')
      input.focus(); input.click()
      if(!input.offsetWidth||document.querySelectorAll('[data-example]').length!==7)throw Error('Question entry '+[input.offsetWidth,document.querySelectorAll('[data-example]').length,document.activeElement.id,$('#tm-chat').hidden,input.closest('[inert]')?.tagName])
      const idleH=$('.chat-orb-stage').getBoundingClientRect().height
      input.value='只发送这一行的原话依据在哪里？'
      $('#ask-form').requestSubmit()
      if($('#ask-send')||$('#ask-sources'))throw Error('Unexpected preview step')
      if(!$('#tm-chat').classList.contains('is-chatting'))throw Error('Expected chatting retreat state')
      if($('#ask-panel').scrollWidth>$('#ask-panel').clientWidth+2) throw Error('Question overflow')
      await wait('#ask-content','找到了这条原话')
      if($('#ask-content').textContent.includes('无效引用内容'))throw Error('Invalid source')
      // 隐藏窗口下 CSS 过渡不推进，临时禁用过渡量最终布局高度
      const stage=$('.chat-orb-stage')
      stage.style.transition='none'
      const chatH=stage.getBoundingClientRect().height
      stage.style.transition=''
      if(chatH>=idleH)throw Error('Orb stage did not retreat while chatting: '+idleH+' -> '+chatH)
      input.value='还有呢？'
      $('#ask-form').requestSubmit()
      await wait('#ask-content','第二轮回答')
      if(document.querySelectorAll('.ask-user').length!==2)throw Error('No thread')
      const citation=$('[data-cite]')
      citation.click()
      if($('.ask-proof').hidden)throw Error('No source expansion')
      $('.ask-proof button').click()
      if(!$('.chat-scroll-body .chosen')?.textContent.includes('只发送这一行'))throw Error('Wrong quote')
      click('dismiss')
      input.value='密码：abcd1234'
      $('#ask-form').requestSubmit()
      if(!$('#ask-content').textContent.includes('敏感信息'))throw Error('Sensitive question')
      $('#ask-new').click()
      if($('.ask-user'))throw Error('Thread not cleared')
      if($('#tm-chat').classList.contains('is-chatting'))throw Error('Expected idle state after new chat')
    `)
    assert.ok(sent.sources.length<=18 && sent.sources.every(r=>Object.keys(r).sort().join(',')==='label,number,text'))
    console.log('Fullscreen 3D orb multi-turn chat, retreat transition, mock model, citation validation and quote navigation OK')
    await reopen()
    assert.ok(current().topics.includes('新进展'))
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
