const assert=require('node:assert/strict')
module.exports=async function verifyMemory(run,read,reopen,dir){
  const state=()=>read()
  const current=()=>{const s=state();return s.data.projects[s.v.p]}
  await run(`click('viewHub');click('inbox')`)
  const picked=await run(`
    let hit=null
    for(const g of [0,1,2]){
      const tab=$('#tm-dialog [data-a="inbox:'+g+'"]')
      if(!tab)continue
      tab.click()
      const btn=[...document.querySelectorAll('#tm-dialog [data-a^="quickState:"][data-a$=":已确认"]')][0]
      if(btn){btn.closest('details')?.querySelector('summary')?.click();btn.click();hit=btn.dataset.a.split(':')[1];break}
    }
    return hit
  `)
  assert.ok(picked,'No pending card available for quickState')
  assert.equal(current().cards[picked].state,'已确认')
  await run("click('dismiss');click('undo')")
  assert.notEqual(current().cards[picked].state,'已确认')
  const undone=structuredClone(current().cards[picked])
  await reopen()
  assert.deepEqual(current().cards[picked],undone)
  await run("click('redo')")
  await reopen()
  assert.equal(current().cards[picked].state,'已确认')
  console.log('Inbox quickState confirm, undo, redo and persistence OK')
}
