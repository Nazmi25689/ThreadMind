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
    click('viewHub')
    if($('#ask-form')||$('#ask-input')||$('#ask-panel')||$('#ask-content')||$('#ask-new')||$('#ask-examples'))throw Error('Ask UI should be removed')
    if($('[data-a="aiConfig"]'))throw Error('AI config entry should be removed')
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
  console.log('Standalone theme toggle persists OK')
}
