const assert=require('node:assert/strict')
module.exports=async function verifyMemory(run,read,reopen,dir){
  await run(`click('viewHub')`)
  const hasGov = await run(`return !!document.querySelector('[aria-label="记忆治理与 Token 治理"], [aria-label="记忆治理与省钱看板"]')`)
  assert.ok(hasGov, 'Expected governance capsule on overview')
  const noInboxPill = await run(`return !$('[data-a="inbox"]') && !$('[data-a="deepReview"]') && !$('[data-a="stages"]')`)
  assert.ok(noInboxPill, 'Routine inbox/deepReview/stages buttons should be removed from overview')
  console.log('Overview governance capsule & declutter OK')
}
