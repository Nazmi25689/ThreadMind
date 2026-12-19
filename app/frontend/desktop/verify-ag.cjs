const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {DatabaseSync}=require('node:sqlite')
module.exports=async function(run,read,reopen,dir){
  const root=path.join(dir,'.gemini','antigravity'),id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
  const logs=path.join(root,'brain',id,'.system_generated','logs')
  fs.mkdirSync(logs,{recursive:true})
  const db=new DatabaseSync(path.join(root,'conversation_summaries.db'))
  db.exec('create table conversation_summaries(conversation_id text,title text,workspace_uris text,last_modified_time text,parent_conversation_id text)')
  const add=db.prepare('insert into conversation_summaries values(?,?,?,?,?)')
  for(const parent of [null,id])add.run(parent?id.replace('a','b'):id,'fixture','["file:///d%3A/test/fixture"]','2026-01-01',parent)
  db.close()
  const user={type:'USER_INPUT',source:'USER_EXPLICIT',content:'<USER_REQUEST>必须使用离线模式。\n保留换行</USER_REQUEST>NOEXPORT'}
  const ai={type:'PLANNER_RESPONSE',source:'MODEL',content:'好的',thinking:'NOEXPORT'}
  const rows=[user,{type:'TOOL',content:'NOEXPORT'},ai,{...user,media:['NOEXPORT'],content:''}]
  const write=()=>fs.writeFileSync(path.join(logs,'transcript_full.jsonl'),rows.map((row,step_index)=>JSON.stringify({...row,step_index})).join('\n'))
  write()
  const preview=`async function wait(sel){for(let i=0;i<150;i++){if($(sel))return;await new Promise(r=>setTimeout(r,20))}throw Error(document.body.innerText.slice(-300))}
    click('agents');await wait('[data-a="agents:antigravity"]');click('agents:antigravity');await wait('#ag-all');$('#ag-all').click();$('#ag-preview').click();await wait('#ag-import');`
  const [n,md,json]=await run(preview+`
    let url
    const old=HTMLAnchorElement.prototype.click
    HTMLAnchorElement.prototype.click=function(){url=this.href}
    async function download(id){$(id).click();return (await fetch(url)).text()}
    try{return [document.querySelectorAll('#ag-list input').length,await download('#ag-md'),await download('#ag-json')]}
    finally{HTMLAnchorElement.prototype.click=old}`)
  assert.equal(n,1)
  assert.ok(!/NOEXPORT/.test(md+json)&&md.includes('离线模式'))
  assert.equal(JSON.parse(json).project.chats[0].length,4)
  await run(`$('#ag-import').click();click('organizeSaved:0');click('addChat');click('acceptChat')`)
  const last=()=>read().data.projects.at(-1)
  assert.equal(last().name,'fixture')
  assert.equal(last().chats.length,1)
  assert.ok(Object.keys(last().cards).length>1)
  await reopen()
  assert.ok(await run(preview+"return $('#ag-import').disabled"))
  rows.push(ai);write()
  await run(preview+"$('#ag-import').click()")
  assert.equal(last().chats.length,1)
  assert.equal(last().meta[0].length,4)
  rows[0]={...user,content:'<USER_REQUEST>更改</USER_REQUEST>'};write()
  await run(preview+"$('#ag-import').click()")
  assert.equal(last().chats.length,2)
  await reopen()
  const overview=Object.keys(last().cards).find(k=>last().cards[k].origin==='antigravity')
  assert.ok(await run(`click('card:${overview}');return !!document.querySelector('#tm-source [data-a="organizeSaved:0"]')`))
  await run(`click('closeSource');click('menu');click('importProject')
    const dt=new DataTransfer()
    dt.items.add(new File([${JSON.stringify(json)}],'session.threadmind.json'))
    const el=$('#tm-project-file')
    el.files=dt.files
    await el.onchange()
    $('#project-preview button').click()`)
  assert.equal(last().chats.length,1)
  assert.equal(last().antigravity[id].chat,0)
  console.log('Antigravity discovery, export, import, organize, reload, dedup, append and revision OK')
}
