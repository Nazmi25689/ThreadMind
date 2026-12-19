// Run after building with --outDir dist-web. Uses jsdom without opening a browser.
const { JSDOM } = require('jsdom')
const fs = require('node:fs')
const assert = require('node:assert/strict')
const dir = 'dist-web/assets/'
const bundle = fs.readFileSync(
  dir + fs.readdirSync(dir).find((n) => /^board-.*[.]js$/.test(n)),
  'utf8',
)
for (const [width, height] of [
  [1920, 1080],
  [1366, 768],
  [1024, 768],
  [768, 1024],
  [390, 844],
  [320, 640],
]) {
  const init = (snapshot, key="threadmind:canvas-radial:v2") => {
    const w = new JSDOM('<div id="root"></div>', {
      url: 'http://localhost:5173',
      runScripts: 'outside-only',
    }).window
    const $ = (s) => w.document.querySelector(s)
    w.ResizeObserver = class {
      observe() {}
    }
    Object.defineProperty(w.HTMLElement.prototype, 'clientWidth', {
      get() {
        return width
      },
    })
    Object.defineProperty(w.HTMLElement.prototype, 'clientHeight', {
      get() {
        return this.id === 'tm-area' ? height - 210 : height
      },
    })
    if (snapshot) w.localStorage.setItem(key, snapshot)
    const errors = []
    w.addEventListener('error', (e) => errors.push(e.message))
    w.fetch=async url=>{
      assert.equal(url,'/api/ai/status')
      return {ok:false}
    }
    w.eval(bundle)
    const click = (a) => {
      let el = $('[data-a="' + a + '"]')
      assert.ok(el, a)
      el.click()
      assert.deepEqual(errors, [])
    }
    const read = () =>
      JSON.parse(w.localStorage.getItem('threadmind:canvas-radial:v2'))
    return { w, $, click, read }
  }
  const { w, $, click, read } = init()
  assert.equal($('#tm-hub').hidden, false)
  assert.equal($('.agent-page'), null)
  assert.equal($('.agent-card.st-green .agent-name').textContent.includes('Codex'), true)
  assert.equal($('.agent-card.st-gray .agent-name').textContent.includes('Antigravity'), true)
  click('pickAgent:antigravity')
  assert.match($('.agent-page').textContent, /Antigravity/)
  click('agentTab:sessions')
  assert.match($('.agent-page').textContent, /同步的对话记录/)
  click('agentTab:memory')
  assert.match($('.agent-page').textContent, /沉淀的记忆卡片/)
  click('agentTab:overview')
  click('setAgentStatus:antigravity:active')
  assert.equal(read().data.projects[0].agents.antigravity.status, 'active')
  click('undo')
  click('mcpGuide')
  assert.match($('.mcp-page').textContent, /MCP 共享记忆仓库/)
  click('viewCanvas')
  assert.equal($('#tm-hub').hidden, true)
  assert.equal(w.document.querySelectorAll('.node').length, 16)
  assert.equal($('#tm-scale').textContent, '100%')
  assert.equal($('#tm-shop').style.colorScheme, 'light')
  assert.equal($('#records'), null)
  assert.equal($('#eras'), null)
  const camera=()=>$('#tm-stage').style.transform
  const initialCamera=camera()
  const doubleTap=()=>{for(const detail of [1,2])$('[data-a="topic:1"]').dispatchEvent(new w.MouseEvent('click',{detail,bubbles:true}))}
  doubleTap()
  assert.equal($('[data-a="fold:1"]').getAttribute('aria-expanded'),'false')
  assert.equal(camera(),initialCamera)
  doubleTap()
  assert.equal($('[data-a="fold:1"]').getAttribute('aria-expanded'),'true')
  click('home')
  click('fold:0')
  click('fold:2')
  assert.equal(w.document.querySelectorAll('.node').length,10)
  assert.equal(camera(),initialCamera)
  click('fold:0')
  assert.equal(w.document.querySelectorAll('.node').length,13)
  click('fold:2')
  assert.equal(camera(),initialCamera)
  click('card:flat')
  assert.equal(camera(),initialCamera)
  assert.equal(w.document.querySelectorAll('.node').length, 16)
  assert.equal(read().v.z, 100)
  assert.ok($('[data-id="flat"]').classList.contains('active'))
  assert.ok($('[data-id="find"]').classList.contains('is-neighbor'))
  assert.ok($('[data-id="early"]').classList.contains('is-dimmed'))
  assert.ok($('#tm-source').classList.contains('detail-drawer'))
  const focused = read().v
  click('viewCanvas')
  click('trace')
  assert.match($('#tm-source').textContent, /纯2d/)
  assert.equal($('#tm-area').hidden, false)
  click('discard')
  assert.deepEqual(read().v, focused)
  click('trial')
  click('preview')
  assert.ok($('.inspected'))
  click('impact:undo')
  assert.match($('.explain').textContent, /连带影响/)
  click('discard')
  assert.deepEqual(read().v, focused)
  click('trial')
  click('preview')
  assert.equal(read().data.projects[0].cards.flat.title, '纯 2D 画布')
  click('adopt')
  assert.equal(read().data.projects[0].cards.flat.title, '改用 3D 空间')
  const saved = w.localStorage.getItem('threadmind:canvas-radial:v2')
  const restored = init(saved)
  const previous=JSON.parse(saved)
  previous.data.projects[0].cards.flat.title='已保存的旧项目'
  const old=init(JSON.stringify(previous),'threadmind:workspace:v1')
  old.click('viewCanvas')
  assert.match(old.$('#tm-nodes').textContent,/已保存的旧项目/)
  old.w.close()
  const legacy = JSON.parse(saved)
  delete legacy.version
  legacy.data.theme = 'system'
  legacy.v.era = 'past'
  const migrated = init(JSON.stringify(legacy))
  migrated.click('viewCanvas')
  assert.equal(migrated.$('#tm-shop').style.colorScheme, 'light')
  assert.match(migrated.$('#tm-nodes').textContent, /改用 3D 空间/)
  migrated.w.close()
  legacy.data.theme = 'dark'
  const dark = init(JSON.stringify(legacy))
  dark.click('viewCanvas')
  assert.equal(dark.$('#tm-shop').style.colorScheme, 'dark')
  dark.w.close()
  restored.click('viewCanvas')
  assert.match(restored.$('.active').textContent, /3D/)
  restored.click('undo')
  assert.equal(restored.read().data.projects[0].cards.flat.title, '纯 2D 画布')
  restored.w.close()
  click('viewCanvas')
  click('trace')
  assert.match($('.trail').textContent, /纯 2D 画布 → 改用 3D 空间/)
  click('undo')
  assert.equal(read().data.projects[0].cards.flat.title, '纯 2D 画布')
  click('home')
  click('multi')
  click('card:flat')
  click('card:choose')
  click('memory')
  assert.match($('#memory-list').textContent, /参赛选思绪/)
  assert.doesNotMatch($('#memory-list').textContent, /聊天细节难找/)
  click('memory')
  click('memory')
  $('[data-limit="0"]').click()
  assert.equal(read().data.projects[0].limits.length, 2)
  click('undo')
  click('merge')
  const after = read(),
    id = after.v.id,
    project = after.data.projects[0]
  assert.equal(project.cards[id].context.items.length, 2)
  assert.equal(project.cards[id].context.limits.length, 3)
  assert.equal(project.edges.filter((e) => e[1] === id).length, 2)
  assert.equal(project.cards.flat.title, '纯 2D 画布')
  assert.match($('#tm-source').textContent, /本地草稿|合并思路/)
  click('undo')
  assert.equal(read().data.projects[0].cards[id], undefined)
  click('home')
  click('multi')
  click('topic:0')
  click('topic:2')
  click('merge')
  assert.equal(
    read().data.projects[0].cards[read().v.id].context.items[1].id,
    't2',
  )
  click('undo')
  click('home')
  click('topic:2')
  $('#branch-text').value = '手机只用手势缩放'
  click('branch')
  assert.equal(
    read().data.projects[0].cards[read().v.id].title,
    '手机只用手势缩放',
  )
  click('undo')
  click('home')
  for (const name of ['flat', 'find']) {
    $('[data-id="' + name + '"]').dispatchEvent(
      new w.MouseEvent('click', { ctrlKey: true, bubbles: true }),
    )
  }
  assert.deepEqual(read().v.picked, ['flat', 'find'])
  click('clearPick')
  click('box')
  const area = $('#tm-area')
  area.setPointerCapture = () => {}
  for (const [type, x, y] of [
    ['pointerdown', 0, 0],
    ['pointermove', width, 2200],
    ['pointerup', width, 2200],
  ]) {
    area.dispatchEvent(
      new w.MouseEvent(type, { bubbles: true, clientX: x, clientY: y }),
    )
  }
  assert.equal(read().v.picked.length, 15)
  click('clearPick')
  click('home')
  click('card:find')
  click('toggleRefs')
  assert.match($('#tm-source').textContent, /太多会话/)
  click('home')
  const q = $('#tm-q')
  q.focus()
  q.value = '所有操作都要可以撤回'
  q.dispatchEvent(new w.Event('input', { bubbles: true }))
  click('hit:undo:0')
  assert.match($('.quote').textContent, /记得所有操作都要可以撤回/)
  click('home')
  $('#tm-area').dispatchEvent(
    new w.WheelEvent('wheel', {
      deltaY: -100,
      bubbles: true,
      cancelable: true,
      clientX: width / 2,
      clientY: 210,
    }),
  )
  assert.equal(read().v.z, 110)
  click('project')
  click('choose:1')
  click('card:cloud')
  click('trial')
  click('preview')
  assert.match($('#tm-source').textContent, /上传测试/)
  click('adopt')
  click('undo')
  assert.equal(read().data.projects[1].cards.cloud.title, '云端复核照片')
  w.close()
  const flow = init()
  flow.click('project')
  flow.click('createProject')
  flow.$('#new-project').value = '整理验证'
  flow.$('#new-topics').value='设计\n需求\n风险\n进展\n试验'
  flow.click('saveProject')
  flow.click('viewCanvas')
  const pid = flow.read().v.p
  const current = ()=>flow.read().data.projects[pid]
  assert.equal(current().name, '整理验证')
  const raw = Array.from({length:10},(_,i)=>'用户：要求'+i).join('\n')+'\n\n用户：要求0'
  const preview = ()=>{
    flow.click('import')
    flow.$('#tm-text').value = raw
    flow.click('addChat')
  }
  preview()
  assert.equal(flow.w.document.querySelectorAll('.tm-include').length,10)
  flow.$('#tm-dest0').value = '2'
  flow.w.document.querySelectorAll('.tm-include')[1].checked=false
  flow.click('acceptChat')
  assert.equal(Object.keys(current().cards).length,9)
  const [first,card]=Object.entries(current().cards)[0]
  assert.equal(card.c,2)
  assert.equal(current().topics[5],'未分类')
  assert.equal(flow.w.document.querySelectorAll('.node.topic').length,6)
  flow.click('fold:5')
  flow.click('fold:5')
  flow.click('topic:5')
  assert.deepEqual(card.refs,[[0,0],[0,11]])
  flow.click('card:'+first)
  flow.click('trace')
  assert.match(flow.$('#tm-source').textContent,/用户：要求0/)
  preview()
  assert.match(flow.$('#tm-err').textContent,/已导入/)
  flow.click('dismiss')
  flow.click('undo')
  assert.deepEqual(current().chats,[])
  assert.equal(current().topics.length,5)
  flow.click('menu')
  flow.click('topics')
  flow.$('.tm-topic-edit').value='设计调整'
  flow.$('#extra-topics').value='新增主题'
  flow.click('saveTopics')
  assert.equal(current().topics[0],'设计调整')
  assert.equal(current().topics[5],'新增主题')
  preview()
  flow.$('#preview-topic').value='只用一个新主题'
  flow.click('previewTopic')
  flow.w.document.querySelectorAll('#tm-review select').forEach(el=>el.value='7')
  flow.click('acceptChat')
  assert.equal(current().topics.length,7)
  assert.equal(current().topics[6],'只用一个新主题')
  assert.ok(Object.values(current().cards).every(c=>c.c===6))
  flow.w.close()
  console.log(width, height, 'OK')
}

