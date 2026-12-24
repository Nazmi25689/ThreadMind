const assert=require('node:assert/strict')
module.exports=async function verifyBindings(run,read,reopen,dir){
  await run(`
    const wait=async(selector,word='')=>{
      for(let i=0;i<150;i++) {
        const el=$(selector)
        if (el && el.textContent.includes(word)) return
        await new Promise(r=>setTimeout(r,20))
      }
      throw Error(selector+word+' missing')
    }
    click('viewHub');click('viewChat')
    if($('#tm-chat').hidden)throw Error('Chat module hidden')
    if($('#ask-form')||$('#ask-input')||$('#ask-panel')||$('#ask-content')||$('#ask-new')||$('#ask-examples'))throw Error('Ask UI should be removed')
    if($('[data-a="aiConfig"]'))throw Error('AI config entry should be removed')
    const canvas=$('#chat-orb-canvas')
    if(!canvas||canvas.getBoundingClientRect().width<40||canvas.getBoundingClientRect().height<40)throw Error('Missing 3D orb canvas')
    if(getComputedStyle($('#chat-orb-bubbles')).pointerEvents!=='none')throw Error('Bubbles must be decorative')
    await wait('#chat-orb-bubbles .orb-bubble')
    if(!$('#chat-orb-sub').textContent.includes('纯视觉展示'))throw Error('Orb subtitle outdated: '+$('#chat-orb-sub').textContent)
  `)
  // Theme toggle is a standalone control and persists in the workspace
  await run(`
    click('viewHub')
    if($('#tm-shop').dataset.theme!=='light')throw Error('Expected default light theme: '+$('#tm-shop').dataset.theme)
    if(!$('[data-a="toggleTheme"]').textContent.includes('深色'))throw Error('Theme toggle label: '+$('[data-a="toggleTheme"]').textContent)
    click('toggleTheme')
    if($('#tm-shop').dataset.theme!=='dark')throw Error('Theme toggle failed: '+$('#tm-shop').dataset.theme)
    if(!$('[data-a="toggleTheme"]').textContent.includes('浅色'))throw Error('Theme toggle label after switch')
  `)
  await reopen()
  await run(`
    if($('#tm-shop').dataset.theme!=='dark')throw Error('Theme not persisted after reopen')
    click('toggleTheme')
    if($('#tm-shop').dataset.theme!=='light')throw Error('Theme toggle back failed')
  `)
  console.log('3D orb pure visual decoration; standalone theme toggle persists OK')
}
