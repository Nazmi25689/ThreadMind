const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
module.exports=async function verifyUI(wc,run,folder) {
  const win=require('electron').BrowserWindow.fromWebContents(wc)
  const size=win.getContentSize()
  if(folder)fs.mkdirSync(folder,{recursive:true})
  const pages=[
    ['overview','viewHub'],['sync','showSyncSettings'],['projects','project'],['settings','menu'],
    ['onboard','onboarding'],['stages','stages'],['inbox','inbox'],['health','memoryHealth'],
    ['agent','pickAgent:antigravity'],['agent-chats','agentTab:sessions'],['agent-memory','agentTab:memory'],['mcp','mcpGuide'],['canvas','viewCanvas'],
    ['organize','syncAndOrganize'],['model','aiConfig'],['backup','workspaceBackup']
  ]
  const problems=[]
  try{
    for(const width of [1280,960,1440]) {
      if (width===1440) await run(`
        click('menu')
        const theme=$('#tm-theme')
        theme.value='dark'
        theme.dispatchEvent(new Event('change',{bubbles:true}))
        click('dismiss')
        if($('#tm-shop').dataset.theme!=='dark')throw Error('Theme switch failed')
      `)
      win.setContentSize(width,width===960?680:800)
      for(const [name,action] of pages) {
        const result=await run(`
          const delay=ms=>new Promise(r=>setTimeout(r,ms))
          if(!$('#tm-shade').hidden) click('dismiss')
          if(['onboarding','inbox','memoryHealth','workspaceBackup'].includes('${action}')) click('menu')
          click('${action}')
          await delay(170)
          if (['pickAgent:antigravity','mcpGuide'].includes('${action}') && $('#tm-hub').scrollTop>1) throw Error('Unexpected scroll on ${action}')
          if ('${name}'==='canvas' && $('#tm-area').hidden) throw Error('Missing canvas')
          const modal=!$('#tm-shade').hidden
          const main=modal?$('#tm-dialog'):$('#tm-hub').hidden?$('.bar'):$('#tm-hub')
          const diff=main.scrollWidth-main.clientWidth
          const broken=[...main.querySelectorAll('button')].filter(el=>el.offsetWidth && !el.disabled &&
            !el.innerText.trim()&&!el.title&&!el.getAttribute('aria-label')).length
          return {diff,broken,modal,title:main.querySelector('h3,h2,h1')?.textContent?.slice(0,18)}
        `)
        if (name==='overview') {
          const info=await run(`
            const cards=[...document.querySelectorAll('.agent-card')]
            return cards.map(el=>({w:el.offsetWidth,h:el.getBoundingClientRect().height,name:el.querySelector('.agent-name')?.textContent}))
          `)
          assert.ok(info.every(c=>c.w>0 && Math.abs(c.h-224)<=2), 'Agent cards must share fixed height at '+width+': '+JSON.stringify(info))
        }
        if (name==='canvas') {
          assert.equal(await run(`
            const actions=[...document.querySelectorAll('.bar > button')].filter(el=>el.offsetWidth)
            return actions.length===1 && actions[0].dataset.a==='syncAndOrganize'
          `),true,'Canvas top bar must only have syncAndOrganize at '+width)
          assert.ok(await run(`
            const right=$('#tm-nav .nav-right')
            return !!right?.querySelector('[data-a="home"]') && !!right?.querySelector('[data-a="treeDirection"]')
          `),'Reset view and layout toggle must be on the right side at '+width)
          assert.ok(await run(`
            return [...document.querySelectorAll('#tm-nodes .topic')].every(el=>!/会话\\s*$/.test(el.textContent.replace(/\\d+.*$/,'')))
          `),'Canvas must not show Agent session pseudo-topics')
          await new Promise(resolve=>setTimeout(resolve,500))
          assert.ok(await run(`
            const box=$('#tm-area').getBoundingClientRect()
            const nodes=[...document.querySelectorAll('#tm-nodes .node')]
            return nodes.length>0 && nodes.every(el=>{
              const r=el.getBoundingClientRect()
              return r.left>=box.left-1 && r.top>=box.top-1 && r.right<=box.right+1 && r.bottom<=box.bottom+1
            })
          `),'Canvas clipped after entering at '+width)
        }
        if(result.diff>2 || result.broken)problems.push([width,name,result])
        if(folder) {
          await new Promise(resolve=>setTimeout(resolve,150))
          const img=await wc.capturePage()
          if(!img.isEmpty())fs.writeFileSync(path.join(folder,width+'-'+name+'.png'),img.resize({width:760}).toPNG())
        }
      }
      await run("if(!$('#tm-shade').hidden)click('dismiss'); click('viewHub')")
    }
    await run(`
      click('menu')
      const theme=$('#tm-theme')
      theme.value='light'
      theme.dispatchEvent(new Event('change',{bubbles:true}))
      click('dismiss')
      const open=$('[data-a="menu"]')
      open.focus();open.click()
      if(!$('.tm-layout').inert)throw Error('Background not inert')
      const buttons=[...$('#tm-dialog').querySelectorAll('button,input,textarea,select,a[href],[tabindex]')].filter(el=>el.tabIndex>=0&&!el.disabled&&el.getClientRects().length)
      const key=(key,shiftKey=false)=>document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key,shiftKey,bubbles:true,cancelable:true}))
      buttons.at(-1).focus();key('Tab')
      if(document.activeElement!==buttons[0])throw Error('Forward tab escape')
      key('Tab',true)
      if(document.activeElement!==buttons.at(-1))throw Error('Reverse tab escape')
      key('Escape')
      if(document.activeElement!==open || $('.tm-layout').inert)throw Error('Return focus')
      click('menu');click('onboarding');$('#tm-dialog [data-a="viewCanvas"]').click()
      if(!$('#tm-shade').hidden || $('#tm-area').hidden)throw Error('Guide canvas')
      click('viewHub')
    `)
    await run(`
      click('menu');click('inbox')
      const input=$('#inbox-filter-input')
      input.value='yan'
      input.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true}))
      if(!input.isConnected)throw Error('IME interrupted')
      input.value='盐城'
      input.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}))
      if($('#inbox-filter-input').value!=='盐城')throw Error('IME query missing')
      click('inboxClearFilter');click('dismiss')
      click('pickAgent:antigravity')
      const active=$('.sub-tabs [aria-selected=true]')
      active.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))
      if(document.activeElement.dataset.a!=='agentTab:sessions')throw Error('Agent tab key navigation')
      click('viewHub')
    `)
    assert.deepEqual(problems,[])
    console.log('UI audit OK:',pages.length,'surfaces at 1280 and 960 light, 1440 dark, clipping, focus, IME, keyboard and guide navigation')
  } finally {win.setContentSize(...size)}
}
