const assert=require('node:assert/strict')
module.exports=async function verifyBindings(run,read,reopen,dir){
  const wait=`async function wait(selector,word=''){
    for(let i=0;i<150;i++) {
      const el=$(selector)
      if (el && el.textContent.includes(word)) return
      await new Promise(r=>setTimeout(r,20))
    }
    throw Error(selector+word+' '+$('#tm-dialog').innerText)
  }`
  const originalFetch=globalThis.fetch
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
    return {ok:true,json:async()=>({choices:[{message:{content:'OK'}}]})}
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
    await run(wait+`
      click('viewHub');click('viewChat')
      if($('#tm-chat').hidden)throw Error('Chat module hidden')
      if($('#ask-form')||$('#ask-input')||$('#ask-panel')||$('#ask-content')||$('#ask-new')||$('#ask-examples'))throw Error('Ask UI should be removed')
      const canvas=$('#chat-orb-canvas')
      if(!canvas||canvas.getBoundingClientRect().width<40||canvas.getBoundingClientRect().height<40)throw Error('Missing 3D orb canvas')
      if(getComputedStyle($('#chat-orb-bubbles')).pointerEvents!=='none')throw Error('Bubbles must be decorative')
      await wait('#chat-orb-bubbles .orb-bubble')
      if(!$('#chat-orb-sub').textContent.includes('纯视觉展示'))throw Error('Orb subtitle outdated: '+$('#chat-orb-sub').textContent)
    `)
    console.log('3D orb is pure visual decoration; ask UI removed OK')
  } finally {globalThis.fetch=originalFetch}
  console.log('Desktop AI config: provider switch, manual key isolation, vault and orb OK')
}
