import { frameOwner, historyIndex, restoreFrame } from './project-history.js'
import {renderHealth} from './memory-health.js'
import { projectPaths,orderBranches,branchRelations,decisionSections,technical } from './project-overview.js'
import { installQuestions } from './project-ask.js'
import { buildTree, arrangeTree } from './tree-layout.js'
import {materials,ensureMaterialCard} from './materials.js'
import {reviewBatch,localReview,applyReview} from './review-cards.js'
import {blankProject,inspectSession,ingest,asMarkdown,AGENT_STATUSES,ensureProjectAgents,getPendingRange,buildHandoffMarkdown} from './agent-import.js'
import {filterRows,mapIdeas} from './local-filter.js'
import { conversations } from './conversations.js'
import { classifyCard, candidates, addIdeas, states, sensitiveLines, normalizeCardState } from './memory.js'
import { assignProjectIds, syncQueue, sessionPages, savePages } from './project-sync.js'
import { recordSync, scanWarning, syncDays, syncReport } from './sync-health.js'
import { defaultSyncConfig, getBoundWorkspaces, runIncrementalSync } from './incremental-sync.js'
import { discoverBranches, applyBranchProposals } from './canvas-branches.js'
import {unassigned,cleanName,topicKey,topicIndex,prepareTopics,resolveTopics} from './topics.js'
import { changes } from './changes.js'
import competition from './yancheng.json'
import shell from './shell.html?raw'
import {stageSummary,renderRail, renderOverviewScreen, renderAgentScreen, renderMcpScreen} from './hub-view.js'

import './canvas.css'
import './web.css'
import './inline.css'
import './hub.css'
document.querySelector('#root').innerHTML = shell
const root = document.getElementById('tm-shop'),
  $ = (s) => root.querySelector(s)
const area = $('#tm-area'),
  stage = $('#tm-stage'),
  zones = $('#tm-zones'),
  nodes = $('#tm-nodes'),
  lines = $('#tm-lines'),
  labels = $('#tm-labels'),
  source = $('#tm-source'),
  q = $('#tm-q'),
  results = $('#tm-results'),
  shade = $('#tm-shade'),
  dlg = $('#tm-dialog')
const esc = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const clone = (o) => JSON.parse(JSON.stringify(o)),
  clamp = (n, a, b) => Math.max(a, Math.min(b, n))
const paths = {
  menu: 'M3 6h18M3 12h18M3 18h18',
  leaf: 'M8 6a3 3 0 1 1-6 0 3 3 0 1 1 6 0m0 0c6 0 1 13 8 13m6 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0M11 14l7-7m-5 5c-1-6 2-9 9-10 0 7-3 10-9 10Z',
  down: 'm6 9 6 6 6-6',
  search: 'M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0m-2 5 5 6',
  undo: 'M9 5 3 11l6 6M3 11h11a7 7 0 0 1 7 7v1',
  redo: 'M15 5 21 11l-6 6M21 11H10a7 7 0 0 0-7 7v1',
  camera:
    'M3 6h4l2-3h6l2 3h4q1 0 1 2v11q0 2-2 2H4q-2 0-2-2V8q0-2 1-2Zm13.3 7a4.3 4.3 0 1 1-8.6 0 4.3 4.3 0 1 1 8.6 0',
  lock: 'M6 10h12q2 0 2 2v8q0 1-2 1H6q-2 0-2-1v-8q0-2 2-2Zm1 0V7a5 5 0 1 1 10 0v3m-5 5v2',
  cloud: 'M6 19a5 5 0 0 1-.5-10A7 7 0 0 1 19 10a4.6 4.6 0 0 1-.5 9Z',
  close: 'M5 5l14 14M19 5 5 19',
  left: 'M20 12H4m7-7-7 7 7 7',
  right: 'M4 12h16m-7-7 7 7-7 7',
  chat: 'M6 3h12q4 0 4 4v7q0 4-4 4h-8l-5 4v-4q-3 0-3-4V7q0-4 4-4Zm1 8h.1m4.9 0h.1m4.9 0h.1',
  edit: 'm4 16 13-13 4 4L8 20l-5 1Zm10-10 4 4',
  expand: 'M6 18 18 6M7 6h11v11',
  home: 'M3 8V5q0-2 2-2h3m8 0h3q2 0 2 2v3m0 8v3q0 2-2 2h-3m-8 0H5q-2 0-2-2v-3m13-4a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  tidy: 'M3 3h7v7H3zM14 14h7v7h-7zM3 14h7v7H3zM17.5 2v9M13 6.5h9',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
}
const ico = (k) =>
  '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="' +
  paths[k] +
  '"/></svg>'
const btn = (a, t, cls = '', attrs = '') =>
  '<button type="button" class="' +
  cls +
  '" data-a="' +
  a +
  '" ' +
  attrs +
  '>' +
  t +
  '</button>'
const ib = (a, k, label) => btn(a, ico(k), '', 'aria-label="' + label + '"')
$('[data-a=menu]').innerHTML = ico('menu') + '<span>历史记录与设置</span>'
$('[data-a=undo]').innerHTML =
  ico('undo') + '<span class="undo-text">撤销</span>'
$('[data-a=redo]').innerHTML =
  ico('redo') + '<span class="undo-text">重做</span>'
$('#tm-mag').innerHTML = ico('search')
for (const name of ['home', 'tidy'])
  $('[data-a=' + name + ']').innerHTML = ico(name)

const originalTopics = ['拍照记账', '隐私保护', '账单同步']
const projectTopics = (p,index) => p.topics || (index === 0 ? ['比赛选题', '用户痛点', '界面决策'] : originalTopics)
let topics = originalTopics
const idea = (c, type, title, summary, refs = []) => ({
  c,
  type,
  title,
  summary,
  refs,
})
const seedData = () => ({
  projects: [
    clone(competition),
    {
      name: '小店记账',
      pos: {},
      cards: {
        cloud: idea(0, '提议', '云端复核照片', '把看不清的小票发到云端核对。', [
          [0, 0],
        ]),
        rule: idea(
          1,
          '规则',
          '原图不得外传',
          '小票照片留在店内，不上传到云端。',
          [
            [1, 0],
            [2, 0],
            [3, 0],
          ],
        ),
        money: idea(2, '决定', '只同步金额', '账单只传数字，不传照片。', [
          [1, 1],
          [3, 1],
        ]),
        test: idea(0, '测试', '上传测试', '检查模糊小票能否上传并返回结果。', [
          [0, 1],
        ]),
        local: idea(1, '方案', '本地保存照片', '原图只保存在店里的设备上。', [
          [2, 1],
        ]),
        day: idea(2, '方案', '每天打烊后同步', '每天关店时，核对当天的总额。', [
          [3, 2],
        ]),
      },
      edges: [
        ['cloud', 'rule', '有冲突'],
        ['rule', 'money', '因此'],
        ['rule', 'local', '落实为'],
        ['cloud', 'test', '需验证'],
        ['money', 'day', '落实为'],
      ],
      chats: [
        [
          '识别方案讨论',
          '小票拍糊了，能不能发到云端再认一遍？',
          '先拿一张模糊的测试小票，看看上传后能否返回结果。',
        ],
        [
          '店主访谈',
          '照片只能留在店里，不能传到网上。',
          '我在家只想看今天收了多少钱。',
        ],
        [
          '隐私方案评审',
          '顾客信息可能出现在小票上，原图不能离开店里。',
          '把原图存在收银机上就行。',
        ],
        [
          '同步需求确认',
          '同步的时候也不许把小票照片传出去。',
          '只需要同步每笔账的金额。',
          '等每天打烊后再同步一次。',
        ],
      ],
    },
    {
      name: '分店试点',
      pos: {},
      cards: {
        a: idea(0, '方案', '补拍模糊票据', '识别失败后提示店员重新拍照。', [
          [0, 0],
        ]),
        b: idea(1, '规则', '遮挡会员号', '拍照前盖住顾客的会员号。', [[0, 1]]),
        c: idea(2, '决定', '按门店汇总', '只同步各分店的日汇总。', [[0, 2]]),
      },
      edges: [['b', 'a', '拍前检查']],
      chats: [
        [
          '试点安排',
          '看不清就请店员再拍一次。',
          '会员号要先遮住。',
          '各店每天给一个总数就好。',
        ],
      ],
    },
  ],
  mode: 'normal',
  theme: 'light',
})
const seed = () => {
  const data = seedData()
  assignProjectIds({data})
  return data
}
const initial = (p = 0, screen) => ({
  p,
  screen: screen ?? (v ? v.screen : 'hub'),
  agentId: '',
  agentTab: 'overview',
  folded: [],
  opened: [],
  treePages: {},
  treeFocus: '',
  detail: '',
  picked: [],
  multi: false,
  box: false,
  memory: false,
  selectedImpact: '',
  original: null,
  proposal: null,
  preview: false,
  topic: -1,
  id: '',
  panel: false,
  showAllRefs: false,
  idx: 0,
  z: 100,
  x: 0,
  y: 0,
  query: '',
  search: false,
  scroll: 0,
})
let data = seed(),
  v = initial(0, 'hub'),
  past = [],
  future = [],
  views = [],
  dialog = '',
  timer = 0,
  layout = [],
  tree,
  hoverId = '',
  stageTx = 0,
  stageTy = 0,
  stageScale = 1,
  W,
  mobile,
  unit,
  base,
  zoomOriginX = 0,
  zoomOriginY = 0,
  shown = [],
  draft = null,
  aiConfig = {
    enabled: false,
    useCustom: false,
    baseUrl: '',
    model: '',
    apiKey: '',
  },
  aiServer = {
    checked: false,
    serverKeyConfigured: false,
    defaultBaseUrl: 'https://opencsg.com/aigateway/v1',
    defaultModel: 'deepseek-v4.1-flash-1017',
  },
  aiStats = { calls: 0, totalTokens: 0 },
  aiBusy = false,
  impactReqSeq = 0,
  impactState = { loading: false, error: '', data: null, mode: 'local' }

const aiStorageKey = 'threadmind:ai-config:v1'
try {
  const savedAi = JSON.parse(localStorage.getItem(aiStorageKey))
  if (savedAi && typeof savedAi === 'object') {
    aiConfig = { ...aiConfig, ...savedAi, apiKey: '' }
  }
} catch {}
const saveAiConfig = () => {
  try {
    localStorage.setItem(aiStorageKey, JSON.stringify({ ...aiConfig, apiKey: "" }))
  } catch {}
}
const isAiReady = () =>
  !project().localOnly && aiConfig.enabled &&
  (aiConfig.useCustom
    ? Boolean(aiConfig.baseUrl && aiConfig.model && (aiConfig.ollama || aiConfig.apiKey || aiConfig.rememberKey))
    : aiConfig.manualOpenCSG ? Boolean(aiConfig.apiKey || aiConfig.rememberKey) : aiServer.serverKeyConfigured)
const activeModelName = () =>
  (aiConfig.useCustom
    ? aiConfig.model
    : aiConfig.model || aiServer.defaultModel) || 'deepseek-v4.1-flash-1017'
const getApiPayload = () => ({
  provider:aiConfig.provider,
  useCustom: !!aiConfig.useCustom,
  manualOpenCSG:!!aiConfig.manualOpenCSG,
  ollama:!!aiConfig.ollama,
  baseUrl: aiConfig.baseUrl,
  model: aiConfig.model,
  apiKey: aiConfig.apiKey,
  rememberKey:!!aiConfig.rememberKey,
})
function updateAiButton() {
  const b = $('[data-a=aiConfig]')
  if (!b) return
  const ready = isAiReady()
  b.innerHTML =
    '<span class="ai-dot ' +
    (ready ? 'on' : 'off') +
    '"></span><span>' +
    (project().localOnly?'仅本地':ready ? 'API 已配置' : 'AI 接入') +
    '</span>'
  b.title = ready
    ? '当前模型：' + activeModelName()
    : '点击配置或测试 AI 模型接入'
}
async function refreshAiStatus() {
  try {
    const resp = await aiRequest('/api/ai/status')
    if (!resp.ok) return
    const info = await resp.json()
    aiServer = { ...aiServer, ...info, checked: true }
    const active=aiConfig
    if(active.rememberKey){
      const result=await desktop?.credential?.('exists',getApiPayload()).catch(()=>null)
      if(active===aiConfig&&!result?.found){
        active.rememberKey=false
        notify('未找到可用的已存密钥，请在 AI 接入中检查或重新输入')
      }
    }
    updateAiButton()
    updateComposer()
  } catch {
    aiServer.checked = true
    updateAiButton()
  }
}
const project = () => data.projects[v.p] || data.projects[0],
  cards = () => project().cards
const refs = (id) =>
  cards()[id].refs.map(([k, i]) => [
    project().chats[k][0] +
      (project().meta?.[k]?.[i] ? ' · ' + project().meta[k][i] : ' · 第 '+(i+1)+' 行'),
    project().chats[k][i + 1],
    k,
  ])
const capture = () => ({ ...v, scroll: source.scrollTop })
function notify(msg) {
  clearTimeout(timer)
  $('#tm-toast').textContent = msg
  timer = setTimeout(() => ($('#tm-toast').textContent = ''), 2100)
}

const desktop = window.threadmindDesktop
if(desktop?.recall) $('[data-a=recall]').hidden=false
if(desktop?.antigravity) $('[data-a=agents]').hidden=false
const storageLabel = desktop ? '本机 SQLite 存储' : '仅保存在当前浏览器'
const sourceIds = new WeakMap()
let persisted = new Set()
let readFailed = false
let milestones=[]

// Committed chat rows are immutable. Only the containing list changes on import.
function snapshot(workspace) {
  const projects = workspace.projects.map(({chats,...rest})=>({
    ...clone(rest),chats:chats.slice()
  }))
  return {...workspace,projects}
}
function mapFrames(state,fn) {
  function mapData(data) {
    return {...data,projects:data.projects.map(p=>({...p,chats:p.chats.map(fn)}))}
  }
  const frame = f => ({...f,data:mapData(f.data)})
  return {...frame(state),past:state.past.map(frame),future:state.future.map(frame),milestones:(state.milestones||[]).map(frame)}
}
function persistDesktop(state) {
  const next = new Set(), sources = []
  const packed = mapFrames(state,chat=>{
    if (!sourceIds.has(chat)) sourceIds.set(chat, crypto.randomUUID())
    const id = sourceIds.get(chat)
    if (!persisted.has(id) && !next.has(id)) sources.push([id,chat])
    next.add(id)
    return id
  })
  const res = desktop.write({state:packed,sources})
  if (res === 'conflict') return 'conflict'
  if (res === 'settings-pending') notify('项目已保存，语义设置或用量记录迁移未完成，请检查记忆健康面板')
  if (!res) throw Error('保存失败')
  persisted = next
  return true
}
function loadDesktop() {
  const result = desktop.read()
  if (result.error) throw Error('读取失败')
  if (!result.value) return null
  const {state,sources} = result.value
  const byId = new Map(sources)
  persisted = new Set(byId.keys())
  return mapFrames(state,id=>{
    const chat = byId.get(id)
    if (!Array.isArray(chat)) throw Error('原话缺失')
    sourceIds.set(chat,id)
    return chat
  })
}
async function aiRequest(route,options) {
  if (project().localOnly && options?.body) throw Error('仅本地项目已阻止 API 请求')
  if (!desktop) return fetch(route,options)
  const result = await desktop.ai(route,options?.body)
  return {ok:result.ok,json:async()=>result}
}

const storageKey = 'threadmind:canvas-radial:v2'
const viewStorageKey = 'threadmind:view-bookmark:v1'
let zoomSaveTimer = 0
function saveViewBookmark() {
  try {
    const p = project()
    localStorage.setItem(viewStorageKey, JSON.stringify({
      projectId: p?.id || '',
      p: v.p,
      v: capture(),
      views: views.slice(-25),
    }))
  } catch {}
}
function loadViewBookmark(s) {
  try {
    const raw = localStorage.getItem(viewStorageKey)
    if (!raw) return null
    const bm = JSON.parse(raw)
    if (!bm?.v || bm.p !== s.v?.p) return null
    const proj = s.data?.projects?.[bm.p]
    if (!proj || (bm.projectId && proj.id && bm.projectId !== proj.id)) return null
    const nextV = { ...initial(bm.p), ...bm.v }
    if (nextV.id && !proj.cards?.[nextV.id]) {
      nextV.id = ''
      nextV.detail = ''
      nextV.panel = false
    }
    if (nextV.topic >= 0 && !proj.topics?.[nextV.topic]) nextV.topic = -1
    if (nextV.era && nextV.era !== 'now') return null
    return { v: nextV, views: Array.isArray(bm.views) ? bm.views : [] }
  } catch {
    return null
  }
}
function save() {
  if (zoomSaveTimer) {
    clearTimeout(zoomSaveTimer)
    zoomSaveTimer = 0
    area.classList.remove('fine-zoom')
  }
  if (readFailed) return false
  try {
    const diskUndoLimit = desktop ? 4 : 20
    const state = {version:2,data,milestones,v:capture(),past:past.slice(-diskUndoLimit),future:future.slice(-diskUndoLimit),views:views.slice(-25)}
    if (desktop) {
      const res = persistDesktop(state)
      if (res === 'conflict') {
        notify('检测到共享仓库有新外部写入，已优先同步最新内容，避免覆盖')
        setTimeout(() => checkExternalSync({ force: true }), 0)
        return 'conflict'
      }
      saveViewBookmark()
    } else localStorage.setItem(storageKey,JSON.stringify(state))
  } catch {
    notify('本地保存失败，数据仅在内存中，请勿关闭页面')
    return false
  }
}
function scheduleViewSave(delay = 600, syncDb = false) {
  if (!desktop) {
    save()
    return
  }
  saveViewBookmark()
  if (syncDb) {
    clearTimeout(zoomSaveTimer)
    zoomSaveTimer = setTimeout(() => {
      if (!drag) save()
    }, delay)
  }
}
window.addEventListener('pagehide', () => {
  if (desktop) saveViewBookmark()
  if (zoomSaveTimer) save()
})
window.addEventListener('beforeunload', () => {
  if (desktop) saveViewBookmark()
  if (zoomSaveTimer) save()
})
function restore() {
  try {
    const existing=desktop || localStorage.getItem(storageKey)
    const s = desktop ? loadDesktop() : JSON.parse(existing||localStorage.getItem('threadmind:workspace:v1'))
    if (!s) return
    if (!s.data?.projects?.[s.v?.p]) throw Error('无效项目')
    const upgraded = assignProjectIds(s)
    data = s.data
    milestones=s.milestones||[]
    if (!s.version && data.theme === 'system') data.theme = 'light'
    const bm = desktop ? loadViewBookmark(s) : null
    if (bm) {
      v = bm.v
      views = bm.views
    } else {
      v = existing ? { ...initial(s.v.p), ...s.v } : initial(s.v.p)
      if (s.v.era && s.v.era !== 'now') v = initial(s.v.p)
      views = existing ? s.views || [] : []
    }
    past = s.past || []
    future = s.future || []
    if(ensureMaterialCard(project()) || upgraded) save()
  } catch {
    readFailed=true
    throw Error('无法读取本地进度，已停止写入')
  }
}
function go(patch, remember = true) {
  const prevP = v.p
  if (remember) {
    views.push(capture())
    if (views.length > 80) views.shift()
  }
  v = { ...v, scroll: 0, ...patch }
  draw()
  save()
}
function back() {
  const prevP = v.p
  if (dialog) {
    closeDialog()
    return
  }
  if (v.detail) return leaveInline()
  v = views.pop() || initial(v.p)
  draw()
  save()
}
const keepCanvas = (p = v.p, screen = v.screen) => initial(p, screen)
function home() {
  go(keepCanvas(v.p, v.screen))
}
function focus(id, idx = 0) {
  hoverId = ''
  go({
    ...v,
    ...(v.search ? {x:0,y:0,treeFocus:''} : {}),
    id,
    idx,
    topic: -1,
    detail: '',
    panel: false,
    showAllRefs: false,
    original: null,
    proposal: null,
    preview: false,
    selectedImpact: '',
    picked: [id],
    folded:(v.folded||[]).filter(i=>i!==cards()[id].c),
    search: false,
    query: v.search ? v.query : '',
  })
}
let editRevision = 0
function commit(label, change, previous = data, previousView = capture(), syncTarget = null) {
  editRevision++
  past.push({ label, time:Date.now(), data: snapshot(previous), v: previousView })
  if (past.length>20) past.shift()
  change()
  const p = syncTarget || project()
  if (syncTarget) past.at(-1).syncProjectId = p.id
  ensureMaterialCard(p)
  const snap = past.at(-1)
  const sameProjects = snap.data.projects.length===data.projects.length &&
    snap.data.projects.every((item,i)=>item.id===data.projects[i].id)
  if (sameProjects && data.theme===snap.data.theme && data.mode===snap.data.mode) {
    snap.projectScope = p.id
    future = future.filter(frame=>frameOwner(frame) && frameOwner(frame)!==p.id)
  } else {
    snap.actor = p.id
    future = []
  }
  const prevProjects = snap.data.projects || [],
    old =
      (p.id
        ? prevProjects.find((x) => x.id === p.id)
        : prevProjects[v.p]?.name === p.name
          ? prevProjects[v.p]
          : null) || { cards: {} }
  const diff = [
    ...new Set([...Object.keys(old.cards), ...Object.keys(p.cards)]),
  ].filter((k) => JSON.stringify(old.cards[k]) !== JSON.stringify(p.cards[k]))
  if (diff.length)
    (p.history ??= []).push({
      time: new Date().toLocaleString('zh-CN'),
      label,
      changes: diff.map((k) => ({
        key: k,
        oldText: old.cards[k]?.summary,
        before: old.cards[k]?.title,
        after: p.cards[k]?.title,
        description: p.cards[k]?.summary,
        state:p.cards[k]?.state, previousState:old.cards[k]?.state,
        locked:!!p.cards[k]?.locked,refs:p.cards[k]?.refs.length,
      })),
    })
  if (!syncTarget) {
    views = []
    closeDialog()
    draw()
  }
  const saved = save()
  if (syncTarget) refreshHistoryButtons()
  if (!syncTarget && saved === undefined) notify(label + ' · 可撤销')
  return saved
}
function historyAction(stack,verb) {
  const snap=stack[historyIndex(stack,project().id)]
  if(!snap&&stack.some(f=>f.externalChange&&(!frameOwner(f)||frameOwner(f)===project().id)))return '其他 Agent 已更新项目，旧快照不能用于'+verb
  return snap ? verb+' · '+(frameOwner(snap)?project().name:'工作区')+' · '+snap.label : '当前项目暂无可'+verb+'的操作'
}
function refreshHistoryButtons() {
  for (const [action,stack,verb] of [['undo',past,'撤销'],['redo',future,'重做']]) {
    const label=historyAction(stack,verb)
    root.querySelectorAll('[data-a="'+action+'"]').forEach(el=>{
      el.disabled=historyIndex(stack,project().id)<0
      el.title=label
      el.setAttribute('aria-label',label)
    })
  }
}
function rewind(redo = false, confirmed = false) {
  const from = redo ? future : past, to = redo ? past : future
  const index=historyIndex(from,project().id)
  if (index<0) return notify(historyAction(from,redo?'重做':'撤销'))
  const snap=from[index]
  if (!confirmed && !frameOwner(snap) && !snap.actor && (data.projects.length>1 || snap.data.projects[snap.v.p]?.id!==project().id)) {
    return modal('legacyUndo','核对旧版工作区记录',
      '<p>「'+esc(snap.label)+'」来自旧版，恢复将影响整个工作区，可能切换项目。</p>'+
      btn('dismiss','取消','outline')+btn(redo?'legacyRedo':'legacyUndo','确认恢复','solid'))
  }
  const oldView=capture()
  const restored=restoreFrame(snap,data,oldView)
  if (!restored) return notify('找不到对应的项目版本')
  editRevision++
  from.splice(index,1)
  to.push({label:snap.label,projectScope:frameOwner(snap),syncProjectId:snap.syncProjectId,
    actor:frameOwner(snap)?undefined:restored.data.projects[restored.v.p]?.id,
    time:Date.now(),data:snapshot(data),v:oldView})
  data=restored.data
  v=restored.v
  views=[]
  closeDialog()
  draw()
  if (save()!==undefined) return
  notify((redo?'已重做':'已撤销')+' · '+snap.label)
}
function highlight(t, word = v.query) {
  const at = t.indexOf(word)
  return at < 0 || !word
    ? esc(t)
    : esc(t.slice(0, at)) +
        '<mark>' +
        esc(word) +
        '</mark>' +
        esc(t.slice(at + word.length))
}
function matches() {
  const term = v.query.trim().toLowerCase(),
    alias =
      /不(能|要|许).*(上传|联网|外传)|禁止外传|隐私要求|照片.*(外发|发出去)/.test(
        term,
      )
  return Object.entries(cards())
    .flatMap(([id, c]) => {
      const r = refs(id),
        i = r.findIndex(([n, t]) => (n + t).toLowerCase().includes(term))
      const hit = (c.title + c.summary + topics[c.c] + (c.branch || '') + c.type + (c.state || ""))
        .toLowerCase()
        .includes(term)
      if (!hit && i < 0 && !(alias && id === 'rule')) return []
      return [
        {
          id,
          i: Math.max(i, 0),
          line: i >= 0 ? r[i][0] + ' · ' + r[i][1] : c.summary,
          rank: term && i >= 0 ? 0 : 1,
        },
      ]
    })
    .sort((a, b) => a.rank - b.rank)
}
function rawResults(){
  const term=v.query.trim().toLowerCase(), found=[]
  if(!term) return found
  for (const [k,chat] of project().chats.entries()){
    for(let i=1;i<chat.length;i++){
      const pos=chat[i].toLowerCase().indexOf(term)
      if(pos<0) continue
      found.push(btn('chat:'+k+':'+(i-1),esc(chat[0])+' · 第 '+i+' 行<span>'+
        highlight(chat[i].slice(Math.max(0,pos-40),pos+term.length+80))+'</span>','entry'))
      if(found.length===80) return found
    }
  }
  return found
}
function searchUI(found) {
  results.hidden = !v.search
  if(v.search){
    if(!v.query.trim()){
      results.textContent='输入关键词查找想法或原话'
      return
    }
    const raw=rawResults()
    results.innerHTML=found.map(({id,i,line})=>btn('hit:'+id+':'+i,
      highlight(cards()[id].title)+'<span>'+highlight(line)+'</span>','entry')).join('')+
      (raw.length?'<h4>原始对话'+(raw.length===80?' · 前 80 条':'')+'</h4>'+raw.join(''):'') ||
      '<div class="block">没有匹配的想法或原话</div>'
  }
  const hits = new Set(v.query.trim() ? found.map(m=>m.id) : [])
  for (const b of nodes.children) {
    b.classList.toggle('match', hits.has(b.dataset.id))
  }
}
function pop() {
  source.hidden = !(v.id || v.topic >= 0)
  source.removeAttribute('style')
  source.className = ''
  source.innerHTML = ''
  if (!v.id && v.topic >= 0 && topics[v.topic]) {
    const tIdx = v.topic
    const tName = topics[tIdx]
    const topic=tree?.all?.get('t'+tIdx)
    if (!topic) { source.hidden = true; return }
    source.className = mobile ? 'detail-drawer sheet topic-drawer' : 'detail-drawer topic-drawer'
    const branches=topic.children.filter(n=>n.kind==='branch')
    const direct=topic.children.filter(n=>n.kind==='card'&&!technical(n.title))
    const rows=branches.map(n=>{
      const children=n.children.filter(c=>c.kind==='branch')
      const brief=children.length?children.slice(0,3).map(c=>c.title).join(' · '):n.children[0]?.title
      return btn('treeFocus:'+n.id,'<span><b>'+esc(n.title)+'</b><br>'+esc((brief||'').slice(0,36))+'</span><small>展开 →</small>','branch-card-btn')
    })
    const cardsHtml=direct.slice(0,5).map(n=>btn('card:'+n.id,esc(n.title),'branch-card-btn')).join('')
    const topicPeers=branchRelations(topic,tree,project()).slice(0,3)
    const peersHtml=topicPeers.length
      ? '<h4>平行关联</h4>'+topicPeers.map(({peer,label,count,direct:isDirect,from,to,outgoing})=>{
          const tip=isDirect
            ? (cards()[from]?.title||'')+' → '+label+' → '+(cards()[to]?.title||'')
            : '同一段对话涉及两个板块，未推断依赖'
          const body=isDirect
            ? '<span>'+esc(label)+(outgoing?' → ':' ← ')+esc(peer.title)+'</span><small>定位</small>'
            : '<span>'+esc(peer.title)+'</span><small>共同对话 '+count+'</small>'
          return btn('treeFocus:'+peer.id,body,'branch-card-btn','title="'+esc(tip)+'"')
        }).join('')
      : ''
    source.innerHTML='<div class="headline"><b>'+esc(tName)+'</b>'+ib('closeSource','close','关闭')+'</div>'+
      '<h4>子分支与独立进度</h4>'+
      (topic.grouped?'<p class="dim">已按内容分组，原始归属保持不变。</p>':'')+
      rows.slice(0,6).join('')+(rows.length>6?'<details><summary>更多分支</summary>'+rows.slice(6).join('')+'</details>':'')+
      cardsHtml+peersHtml+btn('treeFocus:'+topic.id,'展开板块 →','green')
    return
  }
  if (!v.id) return
  if (v.detail) return showInline()
  const r = refs(v.id),
    c = cards()[v.id],
    edges = project().edges.filter(
      ([a, b]) => (cards()[a] || isTopic(a,topics)) && cards()[b],
    ),
    near = edges.filter(([a, b]) => a === v.id || b === v.id)
  v.idx = clamp(v.idx, 0, Math.max(0, r.length - 1))
  const [name, quote, k] = r[v.idx] || ['手动添加', '这条想法还没有对话来源。']
  source.className = mobile ? 'detail-drawer sheet' : 'detail-drawer'
  const top =
    '<div class="headline">' +
    '<span class="tag c' +
    (topics.length===3 ? c.c : 1) +
    '">' +
    esc(c.type) +
    '</span>' +
    '<span class="detail-title">' +
    esc(c.title) +
    '</span>' +
    (c.locked?'':btn('edit', ico('edit') + '编辑', 'green push')) +
    ib('closeSource', 'close', '关闭') +
    '</div>'
  const mark = (t) =>
    highlight(
      t,
      v.query && t.includes(v.query)
        ? v.query
        : v.p === 0
          ? [
              '找很久很久',
              '太多会话',
              '所有操作都要可以撤回',
              '纯2d',
              '还有鼠标滚轮缩放',
              '就确定这个了',
              '3d有必要吗',
            ].find((s) => t.includes(s)) || ''
          : '不能传到网上',
    )
  const summaryHtml =
    '<div class="detail-summary">' +
    esc(c.summary || '暂无补充说明') +
    '</div>'
  let globalImpactHtml = ''
  if (c.globalImpact) {
    const gi = c.globalImpact
    const affectedList = (gi.affectedCards || [])
      .filter((a) => cards()[a.key])
      .map(
        (a) =>
          '<button type="button" class="global-affected-item ' +
          (a.level === 'indirect' ? 'tone1' : 'tone0') +
          '" data-a="card:' +
          esc(a.key) +
          '">' +
          '<div class="row"><b>' +
          (a.level === 'indirect' ? '连带影响' : '直接影响') +
          ' · ' +
          esc(cards()[a.key].title) +
          '</b>' +
          ico('right') +
          '</div>' +
          '<p>' +
          esc(a.reason) +
          '</p>' +
          (a.suggestion
            ? '<p class="ai-suggestion">建议调整：' + esc(a.suggestion) + '</p>'
            : '') +
          '</button>',
      )
      .join('')
    globalImpactHtml =
      '<div class="global-impact-box">' +
      '<div class="ai-meta-pill">AI 全局分析 · ' +
      esc(gi.model) +
      ' · ' +
      (gi.latencyMs / 1000).toFixed(1) +
      's · ' +
      (gi.usage?.total_tokens || 0) +
      ' tokens</div>' +
      '<div class="ai-summary-box"><b>全局影响：</b>' +
      esc(gi.reply) +
      '</div>' +
      (gi.redlineAlerts?.length
        ? '<div class="ai-redline-alert"><b>红线预警：</b>' +
          gi.redlineAlerts.map((a) => '<p>' + esc(a) + '</p>').join('') +
          '</div>'
        : '') +
      (gi.newRedline
        ? '<div class="ai-meta-pill">已新增项目红线：' +
          esc(gi.newRedline) +
          '</div>'
        : '') +
      (affectedList
        ? '<h4>波及的现有线索 · ' +
          gi.affectedCards.filter((a) => cards()[a.key]).length +
          '</h4><div class="global-affected-list">' +
          affectedList +
          '</div>'
        : '') +
      '</div>'
  }
  const actionsHtml =
    '<div class="inline-actions drawer-actions">' +
    (c.origin==='antigravity'&&r.length?btn('organizeSaved:'+k,'提取想法','green'):'')+
    btn('decision', (c.locked?'已锁定 · ':'')+(c.state || '核对状态'),'green') +
    btn('trace', ico('undo') + '回溯过去', '', '') +
    btn('trial', ico('edit') + '推演未来', 'green', 'hidden') +
    '</div>'
  let quotesHtml = ''
  if (r.length) {
    if (v.showAllRefs) {
      quotesHtml =
        '<div class="row detail-sec-head"><h4>原话出处 · ' +
        r.length +
        ' 段</h4>' +
        btn('toggleRefs', '收起', 'green push') +
        '</div>' +
        r
          .map(
            ([n, t, chat], i) =>
              '<div class="block ' +
              (v.idx === i ? 'chosen' : '') +
              '"><b>' +
              esc(n) +
              '</b><p>“' +
              mark(t) +
              '”</p>' +
              btn('chat:' + chat+':'+c.refs[i][1], '查看对话 ' + ico('right'), 'green') +
              '</div>',
          )
          .join('')
    } else {
      quotesHtml =
        '<div class="row detail-sec-head"><h4>原话出处 · ' +
        esc(name) +
        '</h4>' +
        (r.length > 1
          ? btn('toggleRefs', '展开全部 (' + r.length + ')', 'green push')
          : '') +
        '</div>' +
        '<div class="quote quote-card">“' +
        mark(quote) +
        '”</div>' +
        '<div class="row">' +
        (r.length > 1
          ? ib('prev', 'left', '上一条来源') +
            '<span class="dim">' +
            (v.idx + 1) +
            ' / ' +
            r.length +
            '</span>' +
            ib('next', 'right', '下一条来源')
          : '') +
        btn('chat:' + k, '查看原对话 ' + ico('right'), 'push green') +
        '</div>'
    }
  } else {
    quotesHtml =
      '<h4>原话出处</h4><div class="dim">这条想法为手动添加，暂无对话摘录。</div>'
  }
  const neighborsHtml = near.length
    ? '<h4>关联想法 · ' +
      near.length +
      '</h4><div class="related">' +
      near
        .map(([a, b, label]) => {
          const other = v.id === a ? b : a
          const relation = v.id === a ? '→ ' + label : '← ' + label
          const targetCard = cards()[other]
          const cIdx = targetCard?.c ?? +other.slice(1)
          return btn(
            targetCard ? 'card:' + other : 'topic:' + cIdx,
            '<span>' +
              esc(relation) +
              '</span>' +
              esc(targetCard?.title || topics[cIdx]) +
              ico('right'),
            'neighbor c' + (topics.length===3 ? cIdx : 1),
          )
        })
        .join('') +
      '</div>'
    : ''
  let contextHtml = ''
  if (c.context) {
    contextHtml =
      '<details class="local-context"><summary>本地草稿 · 查看分支依据</summary>' +
      c.context.items
        .map((o) => '<p><b>' + esc(o.title) + '</b> ' + esc(o.summary) + '</p>')
        .join('') +
      '<p>红线 · ' +
      esc(c.context.limits.join('、') || '未选择') +
      '</p><p>' +
      esc(
        c.context.conflictNote ||
          (c.context.mode === 'live'
            ? '已通过 ' + c.context.model + ' 生成。'
            : '仅拼接所选内容，尚未检查冲突。'),
      ) +
      '</p></details>'
  }
  source.innerHTML =
    top +
    summaryHtml +
    (c.materialIndex?materialSources():'') +
    globalImpactHtml +
    actionsHtml +
    (c.materialIndex?'':quotesHtml) +
    neighborsHtml +
    contextHtml
  source.scrollTop = v.scroll || 0
}
const visible = new Map()
const at = (id) => visible.get(id)
function isTopic(id,names) {
  return /^t(0|[1-9]\d*)$/.test(id) && Number(id.slice(1))<names.length
}
const horizontalTree = () => data.treeDirection !== 'down'
let readingLayout=false
const posKey = () => (readingLayout?'reading/':'') + (mobile ? 'm/' : 'd/') + (horizontalTree() ? 'right' : 'down')
const branchColors=['#c28832','#34936e','#397fc0','#8557b5','#bb506f','#298996']
const branchColor=i=>branchColors[i%branchColors.length]
const stateColorGroup=state=>{
  if(state==='已确认'||state==='执行中'||state==='已完成')return 'done'
  if(state==='待确认'||state==='探索中')return 'pending'
  if(state==='已锁定')return 'locked'
  if(state==='已否决')return 'rejected'
  return 'neutral'
}
const keyGroups=[
  ['done','已确认'],
  ['pending','待确认'],
  ['locked','已锁定'],
  ['rejected','已否决'],
  ['neutral','未标记 / 其他'],
]
function drawColorKey(){
  const items=$('#key-items')
  if(items.dataset.ready==='1')return
  items.dataset.ready='1'
  items.innerHTML='<div class="key-list">'+
    keyGroups.map(([g,label])=>'<span data-state-group="'+g+'">'+label+'</span>').join('')+
    '</div>'
}
let lastNativeTheme = ''
function viewButtons() {
  return btn('back', ico('left') + '返回', 'paper') + btn('home', '重置视角', 'paper')
}
function updateZoomControls() {
  $('[data-a=minus]').disabled = v.z <= 60
  $('[data-a=plus]').disabled = v.z >= 160
  const label = $('#tm-scale')
  const value = Math.round(v.z) + '%'
  if (label.textContent !== value) label.textContent = value
}
let paintRaf = 0, lastMacro = null
function paintStage() {
  stage.style.transform = 'translate('+stageTx+'px,'+stageTy+'px) scale('+stageScale+')'
  const macro = stageScale < 0.72
  if (macro !== lastMacro) {
    lastMacro = macro
    area.classList.toggle('is-macro', macro)
  }
}
function schedulePaint() {
  paintStage()
}
// The layout has a fixed screen origin until the next full draw.
function zoomAt(z, x = zoomOriginX + v.x, y = zoomOriginY + v.y) {
  const ratio = z / v.z
  v.x += (x - zoomOriginX - v.x) * (1 - ratio)
  v.y += (y - zoomOriginY - v.y) * (1 - ratio)
  stageTx += (x - stageTx) * (1 - ratio)
  stageTy += (y - stageTy) * (1 - ratio)
  stageScale *= ratio
  v.z = z
  paintStage()
  updateZoomControls()
  if (!$('#tm-nav [data-a=back]')) $('#tm-nav').insertAdjacentHTML('afterbegin',viewButtons())
}
function draw() {
  W = root.clientWidth || 736
  topics = projectTopics(project(),v.p)

  const scheme = data.theme === 'system' ? 'light dark' : data.theme
  const themeChanged = root.dataset.theme !== data.theme
  if (themeChanged) root.classList.add('tm-theme-sync')
  root.style.colorScheme = scheme
  document.documentElement.style.colorScheme = scheme
  root.dataset.theme = data.theme
  if (themeChanged) {
    void root.offsetHeight
    root.classList.remove('tm-theme-sync')
  }
  if (desktop?.setTheme && data.theme !== lastNativeTheme) {
    lastNativeTheme = data.theme
    desktop.setTheme(data.theme)
  }
  const sys = parseFloat(getComputedStyle(root).fontSize)
  unit = data.mode === 'large' ? 1.22 : data.mode === 'small' ? 0.9 : 1
  root.style.setProperty('--sz', unit)
  base = clamp((sys > 5 ? sys : 15) * unit, 13, 21)
  $('.bar').classList.toggle('compact', W > 815 && W < base * 54)
  mobile = W < Math.max(695, base * 45)
  if (v.id && !cards()[v.id]) v = keepCanvas(v.p, v.screen)
  if (v.detail === 'impact' && !v.proposal) v = keepCanvas(v.p, v.screen)
  const isCanvas = v.screen === 'canvas'
  const hubEl = $('#tm-hub')
  if (hubEl) hubEl.hidden = isCanvas
  $('.bar').hidden = !isCanvas
  const syncButton = $('.bar [data-a="runIncrementalSync"]')
  if (syncButton) {
    syncButton.hidden = !desktop?.scanBound
    syncButton.disabled = syncingIncremental===project()
    syncButton.textContent = syncingIncremental===project() ? '正在同步对话…' : '同步最近对话'
  }
  const enteringCanvas = isCanvas && area.hidden
  area.hidden = !isCanvas
  $('#tm-nav').hidden = !isCanvas
  $('footer').hidden = !isCanvas
  projectAsk.sync(isCanvas && !v.detail)
  renderRail({ railAgentsEl: $('#tm-rail-agents'), project: project(), view: v })
  const vh = $('[data-a=viewHub]'), vc = $('[data-a=viewCanvas]'), vm = $('[data-a=mcpGuide]')
  if (vh) vh.classList.toggle('is-on', v.screen === 'hub')
  if (vc) vc.classList.toggle('is-on', v.screen === 'canvas')
  for (const [el,screen] of [[vh,'hub'],[vc,'canvas'],[vm,'mcp']]) {
    if (v.screen===screen) el?.setAttribute('aria-current','page')
    else el?.removeAttribute('aria-current')
  }
  if (vm) vm.classList.toggle('is-on', v.screen === 'mcp')
  $('[data-a=project]').innerHTML =
    ico('leaf') +
    '<span>' +
    esc(project().name) +
    '</span>' +
    ico('down')
  refreshHistoryButtons()
  updateAiButton()
  if (!isCanvas) {
    renderHub()
    return
  }
  updateZoomControls()
  // The project rail is outside the drawable viewport.
  W=area.clientWidth||W
  mobile=W<Math.max(695,base*45)
  $('#tm-nav').innerHTML =
    views.length || v.id || v.topic >= 0 || v.z !== 100 || v.x || v.y || v.search
      ? viewButtons()
      : ''
  if (q.value !== v.query) q.value = v.query
  updateComposer()
  nodes.replaceChildren()
  zones.replaceChildren()
  layout = []
  shown = []
  drawColorKey(topics)
  const groups = topics.map((_, i) =>
    Object.keys(cards())
      .filter((k) => cards()[k].c === i)
      .sort((a, b) => {
        const ba = String(cards()[a]?.branch || '')
        const bb = String(cards()[b]?.branch || '')
        if (ba && bb && ba !== bb) return ba.localeCompare(bb, 'zh-CN')
        if (ba && !bb) return -1
        if (!ba && bb) return 1
        return 0
      }),
  )
  const simple = false
  const edges = project().edges.filter(
    ([a, b]) => (cards()[a] || isTopic(a,topics)) && cards()[b],
  )
  const add = (id, x, y, w, sz) => {
    if (id === 'hub') {
      const el = document.createElement('button')
      el.type = 'button'
      el.dataset.id = 'hub'
      el.dataset.a = 'hub'
      el.className = 'node hub-node'
      el.style.width = w + 'px'
      el.style.fontSize = sz + 'px'
      el.innerHTML = '<strong class="hub-title">' + esc(project().name) + '</strong>'
      nodes.append(el)
      const h = el.offsetHeight || Math.ceil(sz * 4.4 + 28)
      const n = { id, el, x, y, w, h }
      layout.push(n)
      return n
    }
    const item = cards()[id],
      c = item ? item.c : Number(id.slice(1))
    const el = document.createElement('button')
    el.type = 'button'
    el.dataset.id = id
    el.dataset.a = (item ? 'card:' : 'topic:') + (item ? id : c)
    el.className =
      'node c' +
      (topics.length===3 ? c : 1) +
      (!item ? ' topic' : '') +
      (item && simple ? ' is-compact' : '') +
      (v.id === id ? ' active' : '')
    el.style.width = w + 'px'
    el.style.fontSize = sz + 'px'
    if (item) {
      el.title = item.title
      const refCount = item.refs?.length || 0
      const state=item.locked?'已锁定':normalizeCardState(item.state)||'未标记'
      el.dataset.state=state
      el.dataset.stateGroup=stateColorGroup(state)
      if (simple) {
        el.innerHTML =
          '<span class="compact-dot" aria-hidden="true"></span>' +
          '<strong class="compact-title">' + esc(item.title) + '</strong>'
      } else {
        el.innerHTML =
          '<div class="card-top"><span class="tag">' +
          esc(item.type)+' · '+esc(state) +
          '</span>' +
          (item.materialIndex?'<span class="card-meta">'+materials(project()).length+' 组</span>':refCount ? '<span class="card-meta">' + refCount + ' 段原话</span>' : '') +
          '</div><strong>' +
          esc(item.title) +
          '</strong>'
      }
    } else {
      const tNode = tree.all.get(id)
      el.title=topics[c]+' · 双击聚焦板块'
      el.innerHTML =
        '<span>' +
        esc(topics[c]) +
        '</span><span class="topic-count">' +
        (tNode?.totalCount != null ? tNode.totalCount : tNode?.grouped ? tNode.children.filter(n=>n.kind==='branch').length+' 支' : groups[c].length) +
        '</span>'
    }
    nodes.append(el)
    const h =
      el.offsetHeight ||
      Math.ceil(item ? (simple ? sz * 1.45 + 16 : sz * 2.9 + 26) : sz * 1.4 + 24)
    const n = { id, el, x, y, w, h }
    layout.push(n)
    return n
  }
  tree = buildTree(topics, groups, cards(), edges, projectPaths(cards(),groups))
  orderBranches(tree)
  pop()
  const horizontal = horizontalTree()
  const viewport = area.clientHeight || 560
  let focused = tree.all.get(v.treeFocus)
  const reveal = new Set()
  const revealPath = id => {
    for (let n = tree.all.get(id); n; n = n.parent) reveal.add(n.id)
  }
  revealPath(v.id)
  for (const id of v.picked) if (cards()[id]) revealPath(id)
  const found = v.search && v.query.trim() ? matches() : []
  if (v.search && v.query.trim()) found.slice(0,8).forEach(m => revealPath(m.id))
  const impact = v.detail === 'impact'
  if (impact) impactRows().forEach(r => revealPath(r.key))
  const folded = new Set((v.folded || []).map(k => typeof k === 'number' ? 't'+k : k))
  const opened = new Set(v.opened || [])
  visible.clear()
  if (impact || v.search || (v.id && !reveal.has(focused?.id))) focused = null
  const populated = tree.root.children.filter(n => n.count)
  const defaultTopic = populated.find(n=>n.grouped) || populated[Math.floor(populated.length/2)]
  const links=$('#branch-links')
  const peers=focused && !v.id && !v.detail ? branchRelations(focused,tree,project()) : []
  links.hidden=!peers.length
  links.innerHTML=peers.length?'<small>平行分支</small>'+peers.slice(0,3).map(({peer,label,count,direct,from,to,outgoing})=>
    btn('treeFocus:'+peer.id,direct?esc(label)+(outgoing?' → ':' ← ')+esc(peer.title):esc(peer.title)+' · 共同对话 '+count,'green',
      'title="'+esc(direct?cards()[from].title+' → '+label+' → '+cards()[to].title:'同一段对话涉及两个分支，未推断依赖')+'"')).join(''):''

  const path = []
  for (let n = tree.all.get(v.id)?.parent || focused || tree.all.get('t'+v.topic); n; n = n.parent) path.unshift(n)
  const nav = $('#tm-nav')
  nav.insertAdjacentHTML('beforeend',
    btn('treeDirection', horizontal ? '左右布局 ⇄' : '上下布局 ⇅', 'paper', 'title="切换上下或左右布局"') +
    (focused && !v.detail ? btn('treeOverview','返回全景','paper') : '') +
    (focused && path.length ? '<span class="tree-path">'+path.map(n=>n.kind==='branch'||n.kind==='topic'?btn('treeFocus:'+n.id,esc(n.title),'green'):esc(project().name)).join('　/　')+'</span>' : ''))
  const sz = base * (mobile ? .95 : 1)
  function mount(item) {
    const {id,kind,topic,title} = item
    let n
    if(kind==='update'){
      const el=document.createElement('button')
      const h=item.h
      el.type='button'
      el.className='node c1'
      el.dataset.a='stages'
      const name=h.taskName||h.agentName||'最新进展'
      el.title=name+' · '+h.currentTask
      const short=(s,max)=>s.length>max?s.slice(0,max)+'…':s
      el.innerHTML='<div class="card-top"><span class="tag">交接 · '+esc(String(h.at||'').slice(0,10))+'</span></div><strong>'+
        esc(short(name,20))+'</strong><span class="summary">'+esc(short(h.currentTask,48))+'</span>'
      const w=Math.round(sz*21)
      el.style.width=w+'px'
      el.style.fontSize=sz+'px'
      nodes.append(el)
      n={id,el,w,h:el.offsetHeight||sz*8}
      layout.push(n)
    }else if (kind === 'branch' || kind === 'page' || kind === 'more') {
      const el = document.createElement('button')
      el.type = 'button'
      el.className = kind === 'more' ? 'node tree-branch tree-more' : 'node tree-branch'
      el.dataset.a = kind === 'more' ? 'treeFocus:t' + topic : kind === 'page' ? 'treePage:' + item.parent.id : 'treeFocus:' + id
      el.textContent = title
      el.title = kind === 'more' ? '展开该主题全部卡片' : kind === 'page' ? '切换到下一组，最后一组后返回开头' : '聚焦分支 · ' + title
      const w = Math.round(clamp(kind === 'more' ? title.length + 2 : title.length + 4, kind === 'more' ? 7 : 8, kind === 'more' ? 11 : 15)*sz)
      el.style.width = w+'px'
      el.style.fontSize = sz+'px'
      nodes.append(el)
      n = {id,el,w,h:el.offsetHeight || (kind === 'more' ? 32 : 44)}
      layout.push(n)
    } else {
      const w = kind === 'root' ? clamp(project().name.length*1.55+2,12,19) : kind === 'topic' ? clamp(title.length+6,11,17) : (!horizontal && simple ? 12.2 : 14)
      n = add(id,0,0,Math.round(w*sz),sz*(kind === 'root' ? 1.28 : 1))
    }
    n.item = item
    n.children = []
    visible.set(id,n)
    if (topic >= 0) n.el.style.setProperty('--branch', branchColor(topic))
    const forced = (reveal.has(id) && !cards()[id]) || item === focused || item.children.some(c => reveal.has(c.id))
    // Leave the central topic open on busy boards, with explicit choices taking priority.
    const dense = !simple && !focused && !v.multi && !v.box && kind === 'topic' && tree.root.count > 6 &&
      item.count > 2 && (item !== defaultTopic || [...opened].some(k => /^t[0-9]+$/.test(k)))

    const compactBranch=!simple && kind==='branch' && (item.inferred || item.count>12) && !v.multi && !v.box
    const closed = !forced && ((simple?(v.readFolds||[]).includes(id):folded.has(id)) || ((dense||compactBranch) && !opened.has(id)))
    if (item.children.length && kind !== 'root' && !v.detail && !v.search) {
      const control = document.createElement('button')
      control.type = 'button'
      control.className = 'fold-toggle'
      control.dataset.a = kind === 'topic' ? 'fold:'+topic : 'treeFold:'+id
      control.setAttribute('aria-expanded',String(!closed))
      control.title = (closed ? '展开' : '收起') + title + '（' + item.count + ' 条）'
      control.setAttribute('aria-label',control.title)
      control.textContent = closed ? '+' : '−'
      nodes.append(control)
      n.control = control
    }
    let children = item.children
    // Keep large sibling lists legible. Search, multi-select and impact review need the full set.
    if (!closed && kind !== 'root' && children.length > 7 && (!v.search || !v.query.trim() || tree.root.count>80) && !v.detail && !v.multi && !v.box && v.picked.length <= 1) {
      const size = 5
      const pages = Math.ceil(children.length/size)
      const selected = children.findIndex(c => reveal.has(c.id))
      const page = selected < 0 ? (v.treePages?.[id] || 0) % pages : Math.floor(selected/size)
      n.page = page
      n.nextPage = (page+1)%pages
      const start = page*size
      children = children.slice(start,start+size)
      children.push({kind:'page',topic,id:id+'//more',parent:item,children:[],
        title:`${start+1}–${start+children.length} / ${item.children.length}　→`})
    }
    // Center the main nested branch without reordering cards or changing topic indexes.
    if (kind !== 'root' && children.length >= 3 && children.every(c => c.kind === 'branch')) {
      children = [...children]
      const largest = children.reduce((a,b) => a.count >= b.count ? a : b)
      children.splice(children.indexOf(largest),1)
      children.splice(Math.floor(item.children.length/2),0,largest)
    }
    if (!closed) for (const child of children) {
      shown.push([id,child.id,'','trunk',child.topic])
      n.children.push(mount(child))
    }
    return n
  }
  const viewRoot = focused || tree.root
  const head = mount(viewRoot)
  arrangeTree(head,horizontal,base*(simple?(horizontal?1.05:1.1):horizontal?2.6:1.8),base*(horizontal ? 3.4 : simple ? 3.4 : 4.2),horizontal&&!simple ? viewport : 0)
  readingLayout=simple
  const offsets = project().pos[posKey()] || {}
  for (const n of layout) {
    const [dx,dy] = offsets[n.id] || [0,0]
    n.x += dx
    n.y += dy
  }
  const minX = Math.min(...layout.map(n=>Math.min(n.x-n.w/2,n.spineX!=null?n.spineX-10:Infinity)))
  const maxX = Math.max(...layout.map(n=>n.x+n.w/2+(n.control?34:0)))
  const minY = Math.min(...layout.map(n=>n.y-n.h/2))
  const maxY = Math.max(...layout.map(n=>n.y+n.h/2))
  const fit = Math.min(1,(W-52)/(maxX-minX),(viewport-132)/(maxY-minY))
  const scale = v.z / 100
  zoomOriginX = W/2
  zoomOriginY = viewport/2
  stageScale = Math.max(.12,fit)*scale
  stageTx = W/2 - (minX+maxX)/2*stageScale + v.x
  stageTy = viewport/2 - (minY+maxY)/2*stageScale + v.y
  const target = visible.get(v.id) || visible.get('t'+v.topic)
  if (target && v.id && fit < .68) {
    zoomOriginX = W*.32
    stageScale = .82*scale
    stageTx = W*.32 - target.x*stageScale + v.x
    stageTy = viewport/2 - target.y*stageScale + v.y
  }
  if (target && !source.hidden) {
    const screenX = stageTx + target.x*stageScale
    source.classList.toggle('dock-left',screenX>W/2)
  }
  // Do not animate from a previous project or an unmeasured hidden stage.
  if (enteringCanvas||simple) stage.style.transition='none'
  paintStage()
  if (enteringCanvas||simple) {
    void stage.offsetWidth
    stage.style.transition=''
  }
  const endpoint = id => {
    let n = tree.all.get(id)
    while (n && !visible.has(n.id)) n = n.parent
    return n?.id
  }
  const linked = new Set()
  for (const [from,to,label] of edges) {
    const a = endpoint(from), b = endpoint(to)
    if (!a || !b || a === b || tree.all.get(b).parent?.id === a) continue
    if (a !== from && b !== to) continue
    const key = JSON.stringify([a,b,label])
    if (linked.has(key)) continue
    linked.add(key)
    shown.push([a,b,label,'edge',-1])
  }

  if (v.detail === 'impact') {
    const rows = impactRows()
    const selected = rows.find((r) => r.key === v.selectedImpact) || rows[0]
    const primary = at(v.id)
    if (primary) {
      primary.el.dataset.a = 'modify'
      primary.el.querySelector('.tag').textContent = '试改中'
      primary.el.querySelector('strong').textContent = v.proposal.title
    }
    for (const { key, level } of rows) {
      const n = at(key)
      if (!n) continue
      n.el.dataset.a = 'impact:' + key
      n.el.classList.add('tone' + level)
      if (selected && selected.key === key) n.el.classList.add('inspected')
      const tag = n.el.querySelector('.tag')
      if (tag) tag.textContent = levels[level]
      if (!shown.some(([a, b]) => (a === v.id && b === key) || (b === v.id && a === key))) {
        shown.push([v.id, key, ['直接', '连带', '保留'][level], 'edge', -1])
      }
    }
  }

  renderPositions()
  showSelection()
  searchUI(found)
  applySpotlight(hoverId,found)
}
function applySpotlight(activeHoverId = '', found) {
  const impactSet =
    v.detail === 'impact' ? new Set([v.id, ...impactRows().map((r) => r.key)]) : null
  const hits = v.search && v.query.trim() ? new Set((found ?? matches()).map((m) => m.id)) : null

  let mode = 'idle'
  const crisp = new Set()
  const neighbors = new Set()
  const activeEdges = new Set()

  if (impactSet) {
    mode = 'impact'
    for (const id of impactSet) crisp.add(id)
    if (cards()[v.id]) crisp.add('t' + cards()[v.id].c)
    shown.forEach(([a, b], idx) => {
      if ((a === v.id && impactSet.has(b)) || (b === v.id && impactSet.has(a))) {
        activeEdges.add(idx)
      }
    })
  } else if (v.id && cards()[v.id]) {
    mode = 'card'
    crisp.add(v.id)
    const ownTopic = 't' + cards()[v.id].c
    neighbors.add(ownTopic)
    neighbors.add('hub')
    shown.forEach(([a, b], idx) => {
      if (a === v.id) {
        neighbors.add(b)
        activeEdges.add(idx)
      } else if (b === v.id) {
        neighbors.add(a)
        activeEdges.add(idx)
      } else if (a === 'hub' && b === ownTopic) {
        activeEdges.add(idx)
      }
    })
  } else if (v.topic >= 0) {
    mode = 'topic'
    const tId = 't' + v.topic
    crisp.add(tId)
    crisp.add('hub')
    const topicSet = new Set([tId,...layout.filter(n=>n.item.topic===v.topic).map(n=>n.id)])
    for (const [id, c] of Object.entries(cards())) {
      if (c.c === v.topic) topicSet.add(id)
    }
    shown.forEach(([a, b], idx) => {
      if (a === 'hub' && b === tId) {
        activeEdges.add(idx)
      } else if (a !== 'hub' && (topicSet.has(a) || topicSet.has(b))) {
        activeEdges.add(idx)
        if (!topicSet.has(a)) neighbors.add(a)
        if (!topicSet.has(b)) neighbors.add(b)
      }
    })
    for (const id of topicSet) if (id !== tId) neighbors.add(id)
  } else if (hits) {
    mode = 'search'
    for (const id of hits) crisp.add(id)
  } else if (activeHoverId && cards()[activeHoverId]) {
    mode = 'hover'
    crisp.add(activeHoverId)
    neighbors.add('t' + cards()[activeHoverId].c)
    shown.forEach(([a, b], idx) => {
      if (a === activeHoverId) {
        neighbors.add(b)
        activeEdges.add(idx)
      } else if (b === activeHoverId) {
        neighbors.add(a)
        activeEdges.add(idx)
      }
    })
  }

  const byId = new Map(layout.map((n) => [n.id, n]))
  const trunkByChild = new Map()
  shown.forEach(([,child,,kind],i) => {
    if (kind === 'trunk') trunkByChild.set(child,i)
  })
  for (const key of crisp) {
    for (let n = tree.all.get(key); n?.parent; n = n.parent) {
      neighbors.add(n.parent.id)
      const edge = trunkByChild.get(n.id)
      if (edge >= 0) activeEdges.add(edge)
    }
  }
  for (const n of layout) {
    const isCrisp = crisp.has(n.id)
    const isNbr = neighbors.has(n.id)
    n.el.classList.toggle('is-neighbor', isNbr && !isCrisp)
    n.el.classList.toggle(
      'is-dimmed',
      (mode === 'card' || mode === 'topic' || mode === 'impact' || mode === 'search') &&
        !isCrisp &&
        !isNbr,
    )
    n.el.classList.toggle('is-hover-dim', mode === 'hover' && !isCrisp && !isNbr)
  }
  void byId

  for (const zEl of zones.children) {
    zEl.classList.toggle('is-zone-dimmed', mode === 'search')
  }

  const edgePaths = lines.querySelectorAll('path.edge-path')
  const edgeLabels = labels.querySelectorAll('.rel')
  edgePaths.forEach((p) => {
    const idx = Number(p.dataset.edgeIdx)
    const isAct = activeEdges.has(idx)&&!(mode==='topic'&&shown[idx][3]==='edge')
    p.classList.toggle('is-edge-active', isAct)
    p.classList.toggle(
      'is-edge-dimmed',
      (mode === 'card' || mode === 'topic' || mode === 'impact' || mode === 'search') &&
        !isAct,
    )
    p.classList.toggle('is-hover-dim', mode === 'hover' && !isAct)
  })
  edgeLabels.forEach((lbl) => {
    const idx = Number(lbl.dataset.edgeIdx)
    const isAct = activeEdges.has(idx)&&mode!=='topic'
    lbl.classList.toggle('is-edge-active', isAct)
    lbl.classList.toggle(
      'is-edge-dimmed',
      (mode === 'card' || mode === 'topic' || mode === 'impact' || mode === 'search') &&
        !isAct,
    )
    lbl.classList.toggle('is-hover-dim', mode === 'hover' && !isAct)
  })
}
function renderPositions() {
  const byId = new Map()
  const membersByTopic = new Map()
  for (const n of layout) {
    byId.set(n.id, n)
    n.el.style.left = n.x + 'px'
    n.el.style.top = n.y + 'px'
    if(n.control){
      n.control.style.left=(n.x+n.w/2+17)+'px'
      n.control.style.top=n.y+'px'
    }
    if (n.el.isConnected && n.item && n.item.kind !== 'topic' && n.item.topic >= 0) {
      let arr = membersByTopic.get(n.item.topic)
      if (!arr) { arr = []; membersByTopic.set(n.item.topic, arr) }
      arr.push(n)
    }
  }
  zones.replaceChildren()
  topics.forEach((_,i)=>{
    const members=membersByTopic.get(i)||[]
    const color=branchColor(i)
    const topic=byId.get('t'+i)
    topic?.el.style.setProperty('--branch',color)
    if(!members.length)return
    const x=Math.min(...members.map(n=>n.x-n.w/2),topic?.spineX!=null?topic.spineX-8:Infinity)-11
    const y=Math.min(...members.map(n=>n.y-n.h/2))-11
    const right=Math.max(...members.map(n=>n.x+n.w/2+(n.control?32:0)))+11
    const bottom=Math.max(...members.map(n=>n.y+n.h/2))+11
    const zone=document.createElement('div')
    zone.className='cluster-zone'
    zone.style.cssText='--branch:'+color+';left:'+x+'px;top:'+y+'px;width:'+(right-x)+'px;height:'+(bottom-y)+'px'
    zones.append(zone)
  })
  let svg =
      '<defs><marker id="tm-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="10" markerHeight="10" orient="auto-start-reverse"><path d="M1 1 9 5 1 9" stroke="var(--link)" stroke-width="1.6" fill="none"/></marker></defs>',
    chips = ''
  const used = []
  shown.forEach(([a, b, label, kind, colorIdx], edgeIdx) => {
    const m = byId.get(a),
      n = byId.get(b)
    if (!m || !n) return
    const isTrunk = kind === 'trunk'
    if (isTrunk) {
      const right = horizontalTree()
      if (!right && m.stacked && m.spineX != null) {
        const sx = m.x, sy = m.y + m.h / 2
        const spineX = m.spineX
        const ex = n.x - n.w / 2, ey = n.y
        const dropY = sy + 10
        const r1 = Math.min(7, Math.max(0, (sx - spineX) / 2), 6)
        const r2 = Math.min(7, Math.max(0, (ex - spineX) / 2), Math.max(0, (ey - dropY) / 2))
        const d = `M${sx} ${sy} L${sx} ${dropY - r1} Q${sx} ${dropY} ${sx - r1} ${dropY} L${spineX + r1} ${dropY} Q${spineX} ${dropY} ${spineX} ${dropY + r1} L${spineX} ${ey - r2} Q${spineX} ${ey} ${spineX + r2} ${ey} L${ex} ${ey}`
        svg += `<path class="edge-path is-trunk-edge" data-edge-idx="${edgeIdx}" data-a="${esc(a)}" data-b="${esc(b)}" d="${d}" fill="none" style="stroke:${branchColor(colorIdx)};stroke-width:2.2px"/>`
        return
      }
      const sx = m.x + (right ? m.w/2 + (m.control ? 30 : 0) : 0)
      const sy = m.y + (right ? 0 : m.h/2)
      const ex = n.x - (right ? n.w/2 : 0)
      const ey = n.y - (right ? 0 : n.h/2)
      const mid = right ? (sx+ex)/2 : (sy+ey)/2
      const curve = right ? [mid,sy,mid,ey] : [sx,mid,ex,mid]
      svg += `<path class="edge-path is-trunk-edge" data-edge-idx="${edgeIdx}" data-a="${esc(a)}" data-b="${esc(b)}" d="M${sx} ${sy} C${curve.join(' ')} ${ex} ${ey}" fill="none" style="stroke:${branchColor(colorIdx)};stroke-width:${a==='hub'?3.5:2.4}px"/>`
      return
    }
    const dx = n.x - m.x,
      dy = n.y - m.y
    const vert =
      Math.abs(dy) - (m.h + n.h) / 2 > 22 &&
      (Math.abs(dx) < (m.w + n.w) / 2 + 24)
    const sx = vert
      ? m.x + clamp(dx * 0.22, -m.w * 0.28, m.w * 0.28)
      : m.x + (Math.sign(dx) * m.w) / 2
    const sy = vert
      ? m.y + (Math.sign(dy) * m.h) / 2
      : m.y + clamp(dy * 0.2, -m.h * 0.28, m.h * 0.28)
    const ex = vert
      ? n.x - clamp(dx * 0.19, -n.w * 0.26, n.w * 0.26)
      : n.x - Math.sign(dx) * (n.w / 2 + 3)
    const ey = vert
      ? n.y - Math.sign(dy) * (n.h / 2 + 3)
      : n.y - clamp(dy * 0.2, -n.h * 0.28, n.h * 0.28)
    const mx = (sx + ex) / 2,
      my = (sy + ey) / 2
    const arc = Math.abs(dy)<5 ? Math.min(86,Math.abs(dx)*.18) : 0
    const cx1 = vert ? sx + 8 : mx,
      cy1 = vert ? my : sy + arc,
      cx2 = vert ? ex - 8 : mx,
      cy2 = vert ? my : ey + arc
    const isConflict = label === '有冲突'
    svg +=
      '<path class="edge-path' +
      (isConflict ? ' is-conflict' : '') +
      '" data-edge-idx="' +
      edgeIdx +
      '" data-a="' +
      esc(a) +
      '" data-b="' +
      esc(b) +
      '" d="M' +
      sx +
      ' ' +
      sy +
      ' C' +
      [cx1, cy1, cx2, cy2, ex, ey].join(' ') +
      '" fill="none" stroke="var(--link)" stroke-width="1.5"' +
      ' marker-end="url(#tm-arrow)"' +
      '/>'
    if (!label) return
    const pad = label.length * base * 0.44 + 10
    let lx = mx,
      ly = my
    const isClear = (x, y) =>
      !layout.some(
        (r) =>
          Math.abs(r.x - x) < r.w / 2 + pad &&
          Math.abs(r.y - y) < r.h / 2 + 13,
      ) &&
      !used.some(
        (p) => Math.abs(p.x - x) < pad + p.pad && Math.abs(p.y - y) < 26,
      )
    let found = false
    for (const f of [0.5, 0.42, 0.58, 0.34, 0.66, 0.25, 0.75, 0.18, 0.82]) {
      const g = 1 - f,
        x =
          g ** 3 * sx + 3 * g * g * f * cx1 + 3 * g * f * f * cx2 + f ** 3 * ex,
        y =
          g ** 3 * sy + 3 * g * g * f * cy1 + 3 * g * f * f * cy2 + f ** 3 * ey
      if (isClear(x, y)) {
        lx = x
        ly = y
        found = true
        break
      }
    }
    if (!found) {
      const len = Math.max(1, Math.hypot(ex - sx, ey - sy))
      const nx = -(ey - sy) / len,
        ny = (ex - sx) / len
      for (const offset of [16, -16, 28, -28]) {
        if (isClear(mx + nx * offset, my + ny * offset)) {
          lx = mx + nx * offset
          found = true
          ly = my + ny * offset
          break
        }
      }
    }
    if(!found)return
    used.push({ x: lx, y: ly, pad })
    chips +=
      '<span class="rel' +
      (isConflict ? ' conflict' : '') +
      '" data-edge-idx="' +
      edgeIdx +
      '" data-a="' +
      esc(a) +
      '" data-b="' +
      esc(b) +
      '" style="left:' +
      lx +
      'px;top:' +
      ly +
      'px">' +
      esc(label) +
      '</span>'
  })
  lines.innerHTML = svg
  labels.innerHTML = chips
}
let dialogReturn = null
function closeDialog() {
  draft = null
  dialog = ''
  shade.hidden = true
  dlg.replaceChildren()
  $('.tm-layout').inert = false
  const opener = dialogReturn
  dialogReturn = null
  if (opener?.isConnected && !opener.disabled && opener!==q) opener.focus({preventScroll:true})
  if (pendingExternalSync) {
    pendingExternalSync = false
    setTimeout(() => checkExternalSync(), 0)
  }
}
function modal(name, title, body, cls = '') {
  v.search = false
  results.hidden = true
  if (!dialog) dialogReturn = document.activeElement?.closest?.('button,summary,a[href]')
  dialog = name
  shade.hidden = false
  shade.className = cls
  $('.tm-layout').inert = true
  dlg.innerHTML =
    '<div class="row"><h3>' +
    esc(title) +
    '</h3>' +
    ib('dismiss', 'close', '关闭窗口') +
    '</div>' +
    body
  dlg.setAttribute('aria-label', title)
  dlg.scrollTop = 0
  ;(dlg.querySelector('input,textarea') || dlg.querySelector('button')).focus({
    preventScroll: true,
  })
}
const field = (label, html) =>
  '<label class="field">' + label + html + '</label>'
const pick = (key, list, val) =>
  '<select id="tm-' +
  key +
  '">' +
  list
    .map(
      ([k, s]) =>
        '<option value="' +
        k +
        '" ' +
        (k == val ? 'selected' : '') +
        '>' +
        esc(s) +
        '</option>',
    )
    .join('') +
  '</select>'
const end = (act, text, first = '') =>
  '<div class="row end">' + first + btn(act, text, 'solid') + '</div>'
let healthRequest=0,healthGroups=[]
async function memoryHealth(enabled){
  const owner=project(),seq=++healthRequest
  modal('memoryHealth','记忆健康与用量','<p role="status">正在读取本机统计…</p>')
  try{
    const report=await desktop.memoryReport(owner.id||owner.name,enabled)
    if(seq!==healthRequest||dialog!=='memoryHealth'||project()!==owner)return
    healthGroups=report.issues
    modal('memoryHealth','记忆健康与用量',renderHealth(report,owner,esc,btn))
  }catch{
    if(seq===healthRequest&&dialog==='memoryHealth')modal('memoryHealth','记忆健康与用量','<p role="alert">无法读取本机统计，请检查项目是否已保存、名称是否唯一。</p>'+btn('menu','返回设置','outline'))
  }
}

function menu() {
  const p = project()
  const pendingCount = decisionSections(p)[0].length
  const topicCount = Array.isArray(p.topics) ? p.topics.length : 0
  const boundCount = (Array.isArray(p.bindings) ? p.bindings.length : 0) + (Array.isArray(p.folders) ? p.folders.length : 0)
  const milestoneCount = Array.isArray(milestones) ? milestones.filter((m) => m?.data?.projects?.[m.v?.p]?.id === p.id || m?.data?.projects?.[m.v?.p]?.name === p.name).length : 0

  const regularChats = []
  const excerptChats = []
  ;(p.chats || []).forEach((chatArr, k) => {
    const title = String(chatArr?.[0] || '对话 ' + (k + 1))
    const msgCount = Math.max(0, (chatArr?.length || 1) - 1)
    const isExcerpt = /(?:提议|交接摘录)\s*·/.test(title)
    const item = { k, title, msgCount }
    if (isExcerpt) excerptChats.push(item)
    else regularChats.push(item)
  })
  const renderChatRow = ({ k, title, msgCount }) =>
    '<button type="button" class="menu-chat-row" data-a="chat:' + k + '" title="' + esc(title) + '">' +
      ico('chat') +
      '<span class="menu-chat-title">' + esc(title) + '</span>' +
      '<span class="menu-chat-count">' + msgCount + '</span>' +
    '</button>'

  const mainChats = regularChats.slice(0, 6)
  const moreChats = regularChats.slice(6)

  const recentChanges = past.filter(f=>!frameOwner(f)||frameOwner(f)===p.id).reverse()
  const mainChanges = recentChanges.slice(0, 5)
  const moreChanges = recentChanges.slice(5)
  const renderChange = (s) =>
    '<div class="menu-timeline-item">' +
      '<i class="menu-tl-dot"></i>' +
      '<div class="menu-tl-body">' +
        '<div class="menu-tl-title">' + esc(s.label) + '</div>' +
        '<div class="menu-tl-sub">' + esc(frameOwner(s)?p.name:'工作区') + '</div>' +
      '</div>' +
    '</div>'

  modal(
    'menu',
    '历史记录与设置',
    '<div class="menu-stack">' +
      '<section class="menu-module">' +
        '<p class="dim history-hint">'+esc(historyAction(past,'撤销'))+'<br>'+esc(historyAction(future,'重做'))+'</p>'+
        '<div class="menu-undo-bar">' +
          btn('undo', ico('undo') + '<span>撤销</span>', 'outline menu-undo-btn', historyIndex(past,p.id)>=0 ? '' : 'disabled') +
          btn('redo', '<span>重做</span>', 'outline menu-undo-btn', historyIndex(future,p.id)>=0 ? '' : 'disabled') +
        '</div>' +
        '<div class="menu-quick-grid">' +
          '<button type="button" class="menu-quick-tile ' + (pendingCount ? 'is-pending' : '') + '" data-a="inbox">' +
            '<span class="menu-tile-title">核对与资料</span>' +
            '<span class="menu-tile-sub">' + (pendingCount ? pendingCount+' 项需要你决定' : '查看项目记录与摘录') + '</span>' +
          '</button>' +
          '<button type="button" class="menu-quick-tile" data-a="versions">' +
            '<span class="menu-kpi">' + milestoneCount + '</span>' +
            '<span class="menu-tile-title">项目版本与恢复</span>' +
            '<span class="menu-tile-sub">查看快照里程碑</span>' +
          '</button>' +
        '</div>' +
      '</section>' +

      '<section class="menu-module">' +
        '<div class="menu-mod-head"><span>当前项目管理</span><span class="menu-mod-badge">' + esc(p.name) + '</span></div>' +
        '<div class="menu-list">' +
          (desktop?.memoryReport?'<button type="button" class="menu-row" data-a="memoryHealth"><span class="menu-row-main">记忆健康与用量</span><span class="menu-row-meta">核对建议与检索设置</span><span class="menu-row-arrow">›</span></button>':'') +
          '<button type="button" class="menu-row" data-a="topics">' +
            '<span class="menu-row-main">管理当前主题</span>' +
            '<span class="menu-row-meta">' + topicCount + ' 个板块</span>' +
            '<span class="menu-row-arrow">›</span>' +
          '</button>' +
          '<button type="button" class="menu-row" data-a="projectPrivacy">' +
            '<span class="menu-row-main">' + (p.localOnly ? '仅本地 · 管理保护' : '设置仅本地保护') + '</span>' +
            '<span class="menu-pill ' + (p.localOnly ? 'is-safe' : '') + '">' + (p.localOnly ? '已开启' : '未开启') + '</span>' +
            '<span class="menu-row-arrow">›</span>' +
          '</button>' +
          (desktop
            ? '<button type="button" class="menu-row" data-a="sources">' +
                '<span class="menu-row-main">绑定文件与增量同步</span>' +
                '<span class="menu-row-meta">' + (boundCount ? boundCount + ' 项绑定' : '未绑定') + '</span>' +
                '<span class="menu-row-arrow">›</span>' +
              '</button>'
            : '') +
        '</div>' +
        '<div class="menu-io-grid">' +
          btn('importProject', '导入项目副本', 'menu-io-btn') +
          btn('exportProject', '导出当前项目（含原文）', 'menu-io-btn') +
          btn('exportNotes', '导出 Markdown 摘要', 'menu-io-btn menu-io-wide') +
        '</div>' +
        btn(
          'askDeleteProject:' + v.p,
          ico('trash') + '<span>删除当前项目</span>',
          'menu-danger-btn',
          data.projects.length <= 1 ? 'disabled title="至少保留一个项目"' : '',
        ) +
      '</section>' +

      '<section class="menu-module">' +
        '<div class="menu-mod-head"><span>显示</span></div>' +
        '<div class="menu-display-grid">' +
          field(
            '外观',
            pick(
              'theme',
              [
                ['system', '跟随系统'],
                ['light', '浅色'],
                ['dark', '暖灰深色'],
              ],
              data.theme,
            ),
          ) +
          field(
            '界面与字号',
            pick(
              'mode',
              [
                ['normal', '跟随系统'],
                ['large', '大字'],
                ['small', '紧凑'],
              ],
              data.mode,
            ),
          ) +
        '</div>' +
      '</section>' +

      '<section class="menu-module">' +
        '<div class="menu-mod-head"><span>项目对话</span><span class="menu-mod-badge">' + (p.chats?.length || 0) + ' 段</span></div>' +
        (mainChats.length
          ? '<div class="menu-chat-list">' + mainChats.map(renderChatRow).join('') + '</div>'
          : '<div class="menu-empty">暂无对话记录</div>') +
        (moreChats.length
          ? '<details class="menu-subfold"><summary>更多对话（' + moreChats.length + '）</summary><div class="menu-chat-list">' + moreChats.map(renderChatRow).join('') + '</div></details>'
          : '') +
        (excerptChats.length
          ? '<details class="menu-subfold"><summary>MCP 提议与交接摘录（' + excerptChats.length + '）</summary><div class="menu-chat-list">' + excerptChats.map(renderChatRow).join('') + '</div></details>'
          : '') +
      '</section>' +

      '<section class="menu-module">' +
        '<div class="menu-mod-head"><span>最近改动</span><span class="menu-mod-badge">' + recentChanges.length + '</span></div>' +
        (mainChanges.length
          ? '<div class="menu-timeline">' + mainChanges.map(renderChange).join('') + '</div>'
          : '<div class="menu-empty">还没有改动</div>') +
        (moreChanges.length
          ? '<details class="menu-subfold"><summary>展开更早改动（' + moreChanges.length + '）</summary><div class="menu-timeline">' + moreChanges.map(renderChange).join('') + '</div></details>'
          : '') +
      '</section>' +

      '<section class="menu-module menu-foot-module">' +
        (desktop?.workspaceBackup ? btn('workspaceBackup','工作区备份与恢复','outline') : '') +
        btn('onboarding', '<span>新手指引（3 分钟上手）</span>' + ico('right'), 'outline menu-guide-btn') +
        btn('guide', '<span>从半句原话找回想法</span>' + ico('right'), 'green menu-guide-btn') +
        btn('resetDemo', '恢复默认示例', 'outline menu-reset-btn') +
      '</section>' +
    '</div>',
    'drawer',
  )
}
function chat(k) {
  const [name, ...texts] = project().chats[k]
  modal(
    'chat',
    name,
    '<div class="chat-scroll-body">' +
      texts
        .map(
          (t, i) =>
            '<div class="block"><div class="dim">' +
            esc(project().meta?.[k]?.[i] || '') +
            '</div><p>' +
            highlight(t) +
            '</p>' +
            Object.entries(cards())
              .map(([id, c]) => {
                const j = c.refs.findIndex(([a, b]) => a === k && b === i)
                return j < 0
                  ? ''
                  : btn(
                      'hit:' + id + ':' + j,
                      esc(c.title) + ico('right'),
                      'green',
                    )
              })
              .join('') +
            '</div>',
        )
        .join('') +
      '</div>' +
      '<div class="chat-sticky-footer">' +
      (texts.length?btn('organizeSaved:'+k,'提取想法','solid'):'')+
      btn('menu', ico('left') + '返回全部对话', 'outline') +
      '</div>',
  )
}
function editor(id = '', prior = null) {
  const c = prior || cards()[id] || idea(Math.max(0, v.topic), '提议', '', '')
  draft = { id }
  modal(
    'edit',
    id ? '编辑想法' : '新想法',
    field(
      '标题',
      '<input id="tm-title" maxlength="40" value="' +
        esc(c.title) +
        '" placeholder="一句话概括想法">',
    ) +
      field(
        '摘要',
        '<textarea id="tm-summary" maxlength="600">' +
          esc(c.summary) +
          '</textarea>',
      ) +
      '<div class="row">' +
      field(
        '主题',
        pick(
          'topic',
          topics.map((s, k) => [k, s]),
          c.c,
        ),
      ) +
      field(
        '类型',
        pick(
          'type',
          [...new Set([c.type, '提议', '规则', '决定', '方案', '测试'])].map(
            (s) => [s, s],
          ),
          c.type,
        ),
      ) +
      '</div>' +
      field(
        '所属子分支（可选）',
        '<input id="tm-branch" maxlength="32" list="tm-branch-list" value="' +
          esc(c.branch || '') +
          '" placeholder="用 / 分层，例如 记忆画布 / 层级布局">' +
          '<datalist id="tm-branch-list">' +
          [...new Set(Object.values(cards()).map((x) => x.branch).filter(Boolean))]
            .map((b) => '<option value="' + esc(b) + '"></option>')
            .join('') +
          '</datalist>',
      ) +
      (id === 'cloud' && cards().rule
        ? btn('staff', '试改为店员核对', 'green')
        : '') +
      '<div role="alert" class="red" id="tm-err"></div>' +
      end(
        'review',
        id ? '查看影响' : '添加想法',
        id ? btn('delete', '删除想法', 'red') : '',
      ),
  )
}
function review(del = false) {
  const id = draft.id,
    old = cards()[id],
    title = $('#tm-title').value.trim()
  if (!del && !title) {
    $('#tm-err').textContent = '请先填写标题'
    return
  }
  const c = idea(
    +$('#tm-topic').value,
    $('#tm-type').value,
    title,
    $('#tm-summary').value.trim(),
    old?.refs || [],
  )
  const branchVal = $('#tm-branch')?.value.trim() || ''
  if (branchVal) c.branch = branchVal
  else if (old && 'branch' in old) delete c.branch
  if (!id) {
    c.state='待确认'
    const key = 'n' + Date.now()
    commit('添加想法', () => {
      cards()[key] = c
      v = { ...keepCanvas(v.p, 'canvas'), id: key, picked: [key] }
    })
    return
  }
  if (!del) {
    if (JSON.stringify({ ...old, ...c }) === JSON.stringify(old)) {
      $('#tm-err').textContent = '请先调整想法内容'
      return
    }
    closeDialog()
    openInline('impact', { ...old, ...c })
    return
  }
  const adjacent = new Set()
  for (const [a, b] of project().edges) {
    if (a === id) adjacent.add(b)
    if (b === id) adjacent.add(a)
  }
  draft = { id, c }
  const list = [...adjacent]
    .map((key) => cards()[key]?.title || topics[+key.slice(1)])
    .join('、')
  modal(
    'review',
    '确认删除',
    '<p>删除「' +
      esc(old.title) +
      '」，原始对话仍可查阅。</p>' +
      (list
        ? '<h4>将解除关联</h4><div class="block">' + esc(list) + '</div>'
        : '') +
      end('apply', '确认删除', btn('revise', '返回编辑')),
  )
}
function applyEdit() {
  const { id } = draft
  commit('删除想法', () => {
    const p = project()
    if(p.cards[id].materialIndex)p.dismissedMaterials=true
    delete p.cards[id]
    p.edges = p.edges.filter(([a, b]) => a !== id && b !== id)
    for (const positions of Object.values(p.pos)) delete positions[id]
    v = keepCanvas(v.p, v.screen)
  })
}
function exportProject(){
  const {name,chats,meta,cards,edges,limits}=project()
  const safeAgents = {}
  for (const [k, a] of Object.entries(project().agents || {})) {
    safeAgents[k] = { ...a, workspacePath: '' }
  }
  const safeHandoffs = (Array.isArray(project().handoffs) ? project().handoffs : []).map((h) => ({ ...h, workspacePath: '' }))
  const p = {name,chats,meta,cards,edges,topics,antigravity:project().antigravity,codex:project().codex,workbuddy:project().workbuddy,customSessions:project().customSessions,organized:project().organized,agents:safeAgents,handoffs:safeHandoffs,localOnly:!!project().localOnly,limits:limits || defaultLimits[v.p] || []}
  downloadText(JSON.stringify({format:'threadmind-project-v1',project:p}),'.threadmind.json','application/json')
}
function downloadText(text,extension,type,base=project().name) {
  const url=URL.createObjectURL(new Blob([text],{type}))
  const a=document.createElement('a')
  a.href=url
  a.download=base.replace(/[\\/:*?"<>|]/g,'_')+extension
  a.click()
  setTimeout(()=>URL.revokeObjectURL(url),30000)
}
function exportNotes(){
  const clean=s=>String(s).replace(/[\r\n]+/g,' ').replace(/[<>&]/g,x=>({'<':'&lt;','>':'&gt;','&':'&amp;'})[x])
  const p=project()
  const text=['# '+clean(p.name),'','项目摘要 · '+new Date().toLocaleString('zh-CN'),'']
  for(const [index,name] of topics.entries()){
    text.push('## '+clean(name),'')
    for(const [id,c] of Object.entries(cards())){
      if(c.c!==index)continue
      text.push('### '+clean(c.title),'',clean(c.type)+' · '+(c.state||'未核对')+(c.locked?' · 已锁定':''),'',clean(c.summary),'')
      if(c.refs.length) text.push('出处 · '+refs(id).map(([name])=>clean(name)).join('、'),'')
    }
  }
  downloadText(text.join('\n'),'.md','text/markdown;charset=utf-8')
}
let inboxExpanded=false,inboxGroup=0,inboxPage=0,inboxFilter='',inboxProject=''
function reviewInbox(group,page=0){
  if(inboxProject!==project().id) {
    inboxExpanded=false
    inboxProject=project().id
    inboxFilter=''
  }
  const groups=decisionSections(project())
  if(group==null)group=groups[0].length||!groups[1].length?0:1
  const labels=['需要你决定','项目记录','自动摘录']
  inboxGroup=group
  const qText=inboxFilter.trim().toLowerCase()
  const rawItems=groups[group]
  const reduced=rawItems
  const items=qText?rawItems.filter(({card:c})=>`${c.title||''} ${c.summary||''} ${topics[c.c]||''} ${c.origin||''}`.toLowerCase().includes(qText)):inboxExpanded?rawItems:reduced
  const pages=Math.max(1,Math.ceil(items.length/5))
  inboxPage=page=Math.min(pages-1,Math.max(0,page))
  const pageItems=items.slice(page*5,page*5+5)
  const titleKey=c=>String(c.title||'').trim().toLowerCase()
  const lockedTitles=new Set(Object.values(cards()).filter(c=>c.locked).map(titleKey))
  const canBatch=e=>group!==2&&(!e.card.speaker||e.card.speaker==='用户')&&!e.other&&!e.card.locked&&!lockedTitles.has(titleKey(e.card))&&e.card.type!=='问题'&&e.bucket!=='review'&&e.state!=='探索中'
  const batchIds=group!==2?pageItems.filter(canBatch).map(e=>e.id):[]
  const renderRow=({id,card:c,state,bucket,reason,other})=>{
    const tag=group===2?'自动摘录':group===1?(state==='探索中'?'探索中':'项目记录'):(state||'待核对')
    const originLabel=[c.speaker,c.origin].filter(Boolean).map(x=>' · '+esc(x)).join('')
    const refText=Array.isArray(c.refs)&&c.refs.length?`${c.refs.length} 段出处`:'依据待补'
    const needsReview=!!other||(!c.locked && lockedTitles.has(titleKey(c)))
    const lockTag=reason?' · '+reason:needsReview?' · 与锁定卡同名':''
    const counterpart=other?btn('hit:'+esc(other.id)+':0','对照 · '+esc(other.card.title)+' · '+esc((other.card.summary||'').slice(0,150)),'entry'):''
    const quick=group===2||other||c.type==='问题'||bucket==='review'||state==='探索中'?'':(!c.locked)
      ? `<div class="inbox-row-actions">${needsReview?btn('hit:'+esc(id)+':0','查看','outline'):btn('quickState:'+esc(id)+':已确认','确认','green')}${btn('quickState:'+esc(id)+':已否决','驳回','outline')}</div>`
      : '<div class="inbox-row-actions"><span class="dim">请先解锁</span></div>'
    return `<div class="inbox-row">${btn('hit:'+esc(id)+':0',esc((topics[c.c]||'未分类')+' · '+c.title)+
      `<span class="dim"> · [${esc(tag)}${lockTag}]${originLabel} · ${refText}</span>`,'entry')}${group===0?'<p>'+esc((c.summary||'').slice(0,180))+'</p>':''}${counterpart}${group===1&&quick?'<details><summary>调整状态</summary>'+quick+'</details>':quick}</div>`
  }
  const tabs=labels.map((name,i)=>btn('inbox:'+i,name+' ('+groups[i].length+')',i===group?'solid':'outline','aria-pressed="'+(i===group)+'"')).join('')
  const note=[items.length?'请先核对冲突或原话，再作决定。':'目前没有需要你决定的事项。','进展、提议与探索记录均保留，按需查阅。','同步时保留的原始摘录，无需逐条确认。'][group]
  const filterBar=`<div class="inbox-filter"><input id="inbox-filter-input" type="search" value="${esc(inboxFilter)}" placeholder="按关键词筛选本组记录" aria-label="按关键词筛选本组记录" autocomplete="off">${inboxFilter?btn('inboxClearFilter','清空','outline'):''}</div>`
  const batchBar=batchIds.length>1
    ? `<div class="inbox-batch" data-batch-ids="${esc(batchIds.join(','))}"><span class="dim">本页可批量处理 ${batchIds.length} 项：</span>${btn('inboxBatchConfirm','全部确认','green')}${btn('inboxBatchReject','全部驳回','outline')}</div>`
    : ''
  modal('inbox','核对与资料','<div class="row" style="flex-wrap:wrap">'+tabs+'</div>'+filterBar+
    (!qText&&reduced.length<rawItems.length?btn('inboxExpand',inboxExpanded?'只看常规记录':'显示另 '+(rawItems.length-reduced.length)+' 条已移出、重复或系统记录','outline'):'')+batchBar+'<p class="dim">'+note+'</p>'+
    (pageItems.map(renderRow).join('')||(qText?'<p>没有匹配的记录。</p>':group?'<p>本组暂无内容。</p>':''))+
    (pages>1?'<div class="row">'+(page?btn('inbox:'+group+':'+(page-1),'上一页','green'):'')+
      '<small>'+(page+1)+' / '+pages+'</small>'+(page+1<pages?btn('inbox:'+group+':'+(page+1),'下一页','green push'):'')+'</div>':''))
  const filterEl=$('#inbox-filter-input')
  if(filterEl){
    filterEl.addEventListener('compositionend',()=>filterEl.oninput())
    filterEl.oninput=(event)=>{
      if (event?.isComposing || !filterEl.isConnected) return
      const pos=filterEl.selectionStart
      inboxFilter=filterEl.value
      reviewInbox(group,0)
      const next=$('#inbox-filter-input')
      if(next){next.focus();try{next.setSelectionRange(pos,pos)}catch{}}
    }
  }
}
function checkProject(raw){
  const {format,project:p} = JSON.parse(raw)
  const strings = a => Array.isArray(a) && a.every(t=>typeof t==='string')
  if (format!=='threadmind-project-v1' || typeof p.name!=='string' || !p.name.trim() ||
      !strings(p.topics) || !p.topics.length || !p.topics.every(t=>t.trim()) ||
      !Array.isArray(p.chats) || !p.chats.every(c=>strings(c)&&c.length) ||
      !Array.isArray(p.edges) || !p.cards || Array.isArray(p.cards) || typeof p.cards!=='object' ||
      !strings(p.limits || [])) throw Error('项目格式不受支持')
  const cards = {}
  for (const [id,c] of Object.entries(p.cards)) {
    if (!/^[a-zA-Z0-9_-]+$/.test(id) || id in cards || /^(hub|t\d+)$/.test(id) ||
        !Number.isInteger(c.c) || !p.topics[c.c] || !strings([c.title,c.summary,c.type]) ||
        !Array.isArray(c.refs) || !c.refs.every(([k,i])=>Number.isInteger(k)&&Number.isInteger(i)&&i>=0&&typeof p.chats[k]?.[i+1]==='string'))
      throw Error('想法或原话引用无效')
    const normState = normalizeCardState(c.state) || undefined
    cards[id]={...idea(c.c,c.type,c.title,c.summary,c.refs),...(typeof c.branch==='string' && c.branch.trim()?{branch:c.branch.trim()}:{}),...(c.materialIndex===true?{materialIndex:true}:{}),origin:typeof c.origin==='string'&&c.origin.trim()?c.origin:'import',locked:c.locked===true,state:normState}
  }
  const valid = id=>Object.hasOwn(cards,id) || isTopic(id,p.topics)
  if (!p.edges.every(e=>strings(e)&&e.length===3&&valid(e[0])&&valid(e[1]))) throw Error('关系引用无效')
  const meta = p.meta && Object.values(p.meta).every(strings) ? p.meta : {}
  const antigravity={}
  for(const [id,item] of Object.entries(p.antigravity||{})){
    if(/^[a-f0-9-]{36}$/i.test(id)&&Number.isInteger(item?.chat)&&p.chats[item.chat]&&Array.isArray(meta[item.chat])) antigravity[id]={chat:item.chat}
  }
  const agents = p.agents && typeof p.agents === 'object' ? p.agents : {}
  for(const a of Object.values(agents)){
    if(a.tasks!==undefined&&(!Array.isArray(a.tasks)||a.tasks.some(t=>!t||typeof t.taskName!=='string'||!t.taskName||t.taskName.length>64||typeof t.currentTask!=='string'||(t.nextSteps!==undefined&&!strings(t.nextSteps)))))throw Error('任务分支格式无效')
  }
  const handoffs = Array.isArray(p.handoffs) ? p.handoffs : []
  const organized = p.organized && typeof p.organized === 'object' ? p.organized : {}
  const syncConfig = { ...defaultSyncConfig(p), enabled: false }
  return {id:crypto.randomUUID(),name:p.name,antigravity,codex:p.codex||{},workbuddy:p.workbuddy||{},customSessions:p.customSessions||{},agents,handoffs,organized,syncConfig,localOnly:p.localOnly===true,topics:p.topics,chats:p.chats,meta,cards,edges:p.edges,limits:p.limits||[],history:[],pos:{}}
}
function importProject(){
  modal('importProject','从项目文件新建副本',
    field('选择 .threadmind.json 文件','<input id="tm-project-file" type="file" accept=".json">')+
    '<p class="dim">迁移原文、卡片、主题、关系与红线。布局重新排列，不迁移历史版本或密钥。</p><div id="project-preview"></div>')
  const el=$('#tm-project-file'), preview=$('#project-preview')
  el.onchange=async()=>{
    const file=el.files[0]
    preview.replaceChildren()
    if (!file) return
    try {
      const p=checkProject(await file.text())
      if (!el.isConnected || el.files[0]!==file) return
      const base=p.name
      let i=1
      while (data.projects.some(q=>q.name===p.name)) p.name=base+'（副本 '+i+++'）'
      preview.innerHTML='<p>'+esc(p.name)+' · '+p.chats.length+' 个对话 · '+Object.keys(p.cards).length+' 个想法</p><button type="button" class="solid">导入为新项目</button>'
      preview.querySelector('button').onclick=()=>commit('导入项目',()=>{
        data.projects.push(p)
        v=initial(data.projects.length-1)
      })
    } catch { preview.textContent='无法导入，请检查文件格式和原话引用。现有项目未变动。' }
  }
}

async function agentSessions(defaultProvider = 'codex'){
  if (desktop?.customAgents && !customAgentsLoaded) {
    try {
      const caRes = await desktop.customAgents('list')
      customAgentsLoaded = true
      if (caRes?.agents) cachedCustomAgents = caRes.agents
      if (caRes?.presets) cachedAgentPresets = caRes.presets
    } catch {}
  }
  const hasCodex = Boolean(desktop?.codex)
  const hasWorkbuddy = Boolean(desktop?.workbuddy)
  const customWithSessions = (cachedCustomAgents || []).filter((a) => a.sessionsDir && desktop?.customSessions)
  const matchedCustom = customWithSessions.find((a) => a.id === defaultProvider)
  const provider = matchedCustom
    ? matchedCustom.id
    : defaultProvider === 'workbuddy' && hasWorkbuddy
      ? 'workbuddy'
      : defaultProvider === 'codex' && hasCodex
        ? 'codex'
        : 'antigravity'
  const displayName = matchedCustom
    ? matchedCustom.name
    : provider === 'codex'
      ? 'Codex'
      : provider === 'workbuddy'
        ? 'WorkBuddy'
        : 'Antigravity'
  const label = provider === 'antigravity' ? 'Antigravity · 反重力' : displayName
  modal('agents','Agent 会话 · 同步到共享仓库',
    '<div class="row">'+
      (hasCodex ? btn('agents:codex','Codex',provider==='codex'?'solid':'outline') : '')+
      btn('agents:antigravity','Antigravity',provider==='antigravity'?'solid':'outline')+
      (hasWorkbuddy ? btn('agents:workbuddy','WorkBuddy',provider==='workbuddy'?'solid':'outline') : '')+
      customWithSessions.map((a) => btn('agents:'+esc(a.id), esc(a.name), provider===a.id?'solid':'outline')).join('')+
      btn('agents:'+esc(provider),'刷新','green push')+
    '</div>'+
    '<p class="dim">只读本机 '+esc(label)+' 记录。选择项目和会话后预览正文，导入后自动登记到本项目的 Agent 列表。</p>'+
    '<section id="ag-body">正在读取 '+esc(label)+' 项目列表…</section>','agent-panel')
  const body=$('#ag-body')
  const response = matchedCustom
    ? await desktop.customSessions(matchedCustom.id)
    : provider==='codex'
      ? await desktop.codex()
      : provider==='workbuddy'
        ? await desktop.workbuddy()
        : await desktop.antigravity()
  if(!body.isConnected)return
  if(!response.items?.length){
    body.textContent=response.error||'当前用户下没有找到可读取的会话。'
    return
  }
  const groups=response.items
  const first=groups.findIndex(g=>g.label.toLowerCase()===project().name.toLowerCase())
  body.innerHTML=field(label+' 项目',pick('ag-group',groups.map((g,i)=>[i,g.label+' · '+g.sessions.length+' 个会话']),Math.max(first,0)))+
    '<div id="ag-location" class="dim"></div>'+
    '<div class="row"><b id="ag-count"></b><button type="button" id="ag-all" class="green push">全选</button></div>'+
    '<div id="ag-list"></div><div id="ag-actions"></div>'
  const group=$('#tm-ag-group'),list=$('#ag-list'),actions=$('#ag-actions')
  let revision=0
  const update=()=>{
    const seq=++revision
    const g=groups[group.value]
    const ids=[...list.querySelectorAll('input:checked')].map(el=>el.value)
    $('#ag-count').textContent='已选 '+ids.length+' / '+g.sessions.length
    $('#ag-all').textContent=ids.length===g.sessions.length?'取消全选':'全选'
    actions.innerHTML='<button type="button" class="solid" id="ag-preview" '+(ids.length?'':'disabled')+'>预览所选会话</button>'
    $('#ag-preview').onclick=async()=>{
      actions.textContent='正在提取用户消息和助手正文…'
      const approved = g.sessions.filter(t=>ids.includes(t.id)&&t.bytes>64*1024*1024).map(t=>t.id)
      const result = matchedCustom
        ? await desktop.customSessions(matchedCustom.id, g.location, ids, approved)
        : provider==='codex'
          ? await desktop.codex(g.location,ids,approved)
          : provider==='workbuddy'
            ? await desktop.workbuddy(g.location,ids,approved)
            : await desktop.antigravity(g.location,ids,approved)
      if(!body.isConnected || seq!==revision)return
      if(result.error){actions.textContent=result.error;return}
      const valid=result.items.filter(t=>!t.error)
      actions.innerHTML=result.items.filter(t=>t.error).map(t=>'<p class="red">'+esc(t.title)+' · '+esc(t.error)+'</p>').join('')
      if(!valid.length)return
      const overlap=p=>{
        const map=['codex','antigravity','workbuddy'].includes(provider)?p[provider]:p.customSessions?.[provider]
        return valid.some(t=>map?.[t.id])
      }
      let matched=overlap(project())?v.p:data.projects.findIndex(overlap)
      if(matched<0 && provider==='antigravity') matched=data.projects.findIndex(p=>p.agWorkspace===g.location)
      if(matched<0) matched=data.projects.findIndex(p=>p.agents?.[provider]?.workspacePath===g.location)
      const proposed='新建项目 · '+g.label
      const targets=[[-1,proposed],...data.projects.map((p,i)=>[i,p.name+(v.p===i?'（当前）':'')])]
      const preview=document.createElement('section')
      actions.append(preview)
      preview.innerHTML=field('导入到思绪',pick('ag-target',targets,matched))+
        '<div id="ag-diff"></div><p class="dim">只导入可见文字和附件占位。导出包含所选会话的正文，不会写回源应用。</p>'+
        '<div class="row"><button type="button" class="outline" id="ag-md">导出 Markdown</button>'+
        '<button type="button" class="outline" id="ag-json">导出 JSON</button>'+
        '<button type="button" class="solid push" id="ag-import">确认导入</button></div>'
      const dest=$('#tm-ag-target'),submit=$('#ag-import')
      dest.onchange=()=>{
        let added=0
        $('#ag-diff').innerHTML=valid.map(t=>{
          const plan=inspectSession(data.projects[dest.value],t,provider,displayName)
          added+=plan.added
          const count=t.messages.length
          const sensitive=sensitiveLines(t.messages.map(m=>m.content)).length
          return '<details class="ag-detail"><summary>'+esc(t.title)+' · '+count+' 条 · '+plan.kind+
            (plan.added?' '+plan.added+' 条':'')+(t.reduced?' · 精简日志':'')+
            (sensitive?' · 请检查敏感信息':'')+'</summary><div class="ag-preview-text">'+
            t.messages.map(m=>'<div><small>'+m.role+' · '+esc(m.at)+' · 步骤 '+m.step+'</small><p>'+esc(m.content)+'</p></div>').join('')+'</div></details>'
        }).join('')
        submit.disabled=!added
        submit.textContent=added?'导入 '+added+' 条消息':'没有新消息'
      }
      dest.onchange()
      $('#ag-md').onclick=()=>downloadText(asMarkdown(valid),'.md','text/markdown;charset=utf-8',g.label+'-'+provider)
      $('#ag-json').onclick=()=>{
        const p=blankProject(g.label,crypto.randomUUID())
        ingest(p,valid,undefined,provider,g.location,displayName)
        downloadText(JSON.stringify({format:'threadmind-project-v1',project:p}),'.threadmind.json','application/json',g.label+'-'+provider)
      }
      submit.onclick=()=>{
        let index=Number(dest.value)
        const imported=[]
        commit('导入 '+label+' 会话',()=>{
          if(index<0){
            let name=g.label,n=1
            while(data.projects.some(p=>p.name===name))name=g.label+'（'+n+++'）'
            const p=blankProject(name,crypto.randomUUID())
            if(provider==='antigravity') p.agWorkspace=g.location
            index=data.projects.push(p)-1
          }
          v={...initial(index),screen:v.screen,agentId:provider}
          const p=project()
          p.topics??=index===0?['比赛选题','用户痛点','界面决策']:[...originalTopics]
          imported.push(...ingest(p,valid,undefined,provider,g.location,displayName))
        })
        modal('agDone','已导入 · '+project().name,
          '<p>已同步到共享仓库，并更新了 '+label+' 的项目位置与状态。选择下方会话继续提取想法。</p>'+
          imported.map(k=>btn('organizeSaved:'+k,esc(project().chats[k][0])+' · 整理','entry')).join('')+
          end('dismiss','完成'))
      }
      dlg.scrollTop=dlg.scrollHeight
    }
  }
  group.onchange=()=>{
    const g=groups[group.value]
    $('#ag-location').textContent=g.location
    list.innerHTML=g.sessions.map(t=>'<label><input type="checkbox" value="'+esc(t.id)+'"><span>'+esc(t.title)+(t.bytes>64*1024*1024?' · '+(t.bytes/1048576).toFixed(1)+' MiB，勾选预览将分段读取':'')+'</span><small>'+esc(String(t.modified||'').slice(0,10))+'</small></label>').join('')
    update()
  }
  list.onchange=update
  $('#ag-all').onclick=()=>{
    const all=[...list.querySelectorAll('input')],value=all.some(el=>!el.checked)
    all.forEach(el=>el.checked=value)
    update()
  }
  group.onchange()
}
function organizeSaved(k){
  const p = project()
  const [name,...rows]=p.chats[k]
  const { done, pending } = getPendingRange(p, k)
  const batches=[]
  const pushSlice = (start, end, labelPrefix) => {
    let size=0
    for(let i=start;i<end;i++){
      const s=rows[i]
      if(batches.length===0 || batches.at(-1).group!==labelPrefix || size+s.length+1>24000 || batches.at(-1).indices.length>=1000){
        batches.push({ group: labelPrefix, indices: [] })
        size=0
      }
      batches.at(-1).indices.push(i)
      size+=s.length+1
    }
  }
  if (pending > 0 && done > 0) {
    pushSlice(done, rows.length, '仅新增')
  }
  pushSlice(0, rows.length, '全量')
  modal('organizeSaved','整理 · '+name,
    field('消息范围',pick('saved-range',batches.map((b,i)=>[i,(b.group==='仅新增'?'仅整理新增：':'')+'第 '+(b.indices[0]+1)+' 至 '+(b.indices.at(-1)+1)+' 条消息']),0))+
    '<textarea readonly id="tm-text" rows="7"></textarea><p class="dim">预览本地过滤后的正文，原话仍保留。选择 API 时只发送预览内容和主题名。</p>'+
    '<div id="tm-err" class="red" role="alert"></div>'+btn('addChat','离线预览','outline')+
    (isAiReady()?btn('organize','发送本批给 API 整理','solid'):'')+
    '<section id="tm-review"></section>')
  const range=$('#tm-saved-range'),input=$('#tm-text')
  range.onchange=()=>{
    draft=null
    $('#tm-review').replaceChildren()
    const indices=batches[range.value].indices
    const batch=indices.map(i=>rows[i])
    input.value=filterRows(batch).lines.join('\n\n')
    input.syncPlan={saved:k,owner:project(),plan:{start:0,indices,batch}}
    $('#tm-err').textContent=sensitiveLines(batch).length?'疑似含敏感信息，请核对。':''
  }
  range.onchange()
}

function sourcesPanel(message='') {
  const list=project().bindings || []
  modal('sources','绑定本地文件',
    (desktop?.antigravity?btn('agents','从 Antigravity 导入或导出','entry'):'')+
    '<p class="dim">仅在手动检查时读取文件。解除绑定保留已导入的原话与卡片。</p>'+
    btn('bindFiles','＋ 选择对话文件','solid')+btn('bindFolder','＋ 绑定目录','outline')+
    (project().folders||[]).map((folder,i)=>'<div class="block"><b>'+esc(folder.name)+'</b>'+
      '<p class="dim">'+esc(folder.path)+'</p>'+btn('listFolder:'+i,'选择文件','green')+
      btn('unbindFolder:'+i,'解除目录绑定','outline')+'</div>').join('')+
    '<p id="binding-status" role="status">'+esc(message)+'</p>'+
    list.map((b,i)=>'<div class="block"><b>'+esc(b.name)+'</b>'+
      '<p class="dim" style="overflow-wrap:anywhere">'+esc(b.path)+'</p>'+
      '<p>'+esc(b.updated?'最近同步 '+b.updated:'未同步')+'</p>'+
      btn('syncFile:'+i,'检查变化','green')+btn('unbindFile:'+i,'解除绑定','outline')+'</div>').join('')+
    btn('import','粘贴或单次导入','outline'))
}
async function bindFolder(){
  const owner=project(),status=$('#binding-status')
  try {
    const folder=await desktop.folder()
    if(!folder || !status.isConnected || owner!==project()) return
    if(owner.folders?.some(f=>f.id===folder.id)) return sourcesPanel('目录已绑定')
    commit('绑定资料目录',()=>{(owner.folders??=[]).push(folder)})
    sourcesPanel('目录已绑定，请选择需要整理的文件。')
  } catch {status.textContent='无法选择目录'}
}
async function listFolder(i){
  const owner=project(),folder=owner.folders[i],status=$('#binding-status')
  try {
    const entries=await desktop.folder(folder.id)
    if(!status.isConnected || owner!==project()) return
    const bound=new Set((owner.bindings||[]).map(b=>b.path))
    const available=entries.filter(e=>!bound.has(e.path))
    modal('folder',folder.name,
      '<p class="dim">只列出本层未绑定的 TXT、MD、JSON、JSONL 文件。勾选后再逐个检查变化。</p>'+
      available.map((e,j)=>'<label class="block"><input type="checkbox" class="folder-choice" value="'+j+'"> '+esc(e.name)+'</label>').join('')+
      (available.length?'<button type="button" id="choose-files" class="solid">绑定所选文件</button>':'<p>没有新的可选文件</p>')+
      btn('sources','返回','outline'))
    const button=$('#choose-files')
    if(!button)return
    button.onclick=async()=>{
      const names=[...dlg.querySelectorAll('.folder-choice:checked')].map(el=>available[el.value].name)
      if(!names.length) return notify('请先勾选文件')
      try {
        const files=await desktop.folder(folder.id,names)
        if(!button.isConnected || owner!==project()) return
        if(files.length!==names.length) return sourcesPanel('目录已变化，请重新选择')
        commit('绑定目录内文件',()=>{(owner.bindings??=[]).push(...files.map(f=>({...f,chunks:[]})))})
        sourcesPanel('已添加 '+files.length+' 个文件')
      } catch {sourcesPanel('无法读取目录，请检查路径')}
    }
  } catch {status.textContent='目录不可用，请检查路径'}
}
function versionList(){
  const owner=project()
  const entries=[]
  const key=p=>p.id || '示例/'+p.name
  for(const frame of [...milestones,...past].sort((a,b)=>(b.time||0)-(a.time||0))){
    const p=frame.data.projects.find(p=>key(p)===key(owner))
    if(!p || (!frame.named && (frame.syncProjectId ? frame.syncProjectId!==p.id : frame.data.projects[frame.v.p]!==p))) continue
    entries.push({p,label:(frame.named?'★ ':'变更前 · ')+frame.label+' · '+(frame.time?new Date(frame.time).toLocaleString('zh-CN'):'旧记录')})
  }
  return entries
}
function markVersion(label){
  const p=snapshot({projects:[project()]}).projects[0]
  delete p.bindings
  delete p.folders
  milestones.push({named:true,label,time:Date.now(),data:{projects:[p]}})
}
function versions(){
  const entries=versionList()
  modal('versions','项目版本 · '+project().name,
    field('命名当前版本','<input id="version-name" maxlength="50" placeholder="例如：第一次整理完成">')+
    btn('markVersion','保存里程碑','solid')+
    '<p class="dim">显示手动里程碑和最近操作前的快照。恢复前会保存当前状态，只改变本项目，不改动源文件。</p>'+
    (entries.map((e,i)=>btn('compareVersion:'+i,esc(e.label)+' · '+Object.keys(e.p.cards).length+' 张卡片','entry')).join('')||'<p>还没有版本</p>'))
}
function compareVersion(index){
  const entry=versionList()[index], old=project(), next=entry.p
  const list=[]
  const describe=(card,p)=>card? [card.title,card.type,p.topics?.[card.c]||topics[card.c],card.state,
    card.locked?'已锁定':'',card.refs.length+' 段来源',card.summary].filter(Boolean).join(' · '):'无'
  for(const id of new Set([...Object.keys(old.cards),...Object.keys(next.cards)])){
    const a=old.cards[id],b=next.cards[id]
    if(JSON.stringify(a)!==JSON.stringify(b))
      list.push('<div class="block">'+esc(describe(a,old))+'<br>→ '+esc(describe(b,next))+'</div>')
  }
  modal('compare','当前 → '+entry.label,
    '<p>对话 '+old.chats.length+' → '+next.chats.length+' · 关系 '+old.edges.length+' → '+next.edges.length+
    ' · 卡片变化 '+list.length+'</p><p>目标主题：'+esc((next.topics||topics).join('、'))+'</p>'+
    '<p class="dim">恢复卡片、主题、原话、关系和布局。保留当前绑定，重置文件同步位置，下次检查需核对重复项。</p>'+
    end('restoreVersion:'+index,'保存当前并恢复',btn('versions','返回','outline'))+list.join(''))
}
function restoreVersion(index){
  const target=versionList()[index]
  const next=snapshot({projects:[target.p]}).projects[0]
  next.localOnly=!!(next.localOnly || project().localOnly)
  next.folders=project().folders||[]
  next.bindings=(project().bindings||[]).map(({id,name,path})=>({id,name,path,chunks:[]}))
  markVersion('恢复前 · '+project().name)
  commit('恢复项目版本',()=>{data.projects[v.p]=next;v=initial(v.p)})
}

async function bindFiles(){
  const owner=project(), status=$('#binding-status')
  try {
    const files=await desktop.pickFiles()
    if (!status.isConnected || owner!==project() || !files.length) return
    const ids=new Set((owner.bindings || []).map(b=>b.id))
    const fresh=files.filter(f=>!ids.has(f.id) && ids.add(f.id))
    if (!fresh.length) {status.textContent='文件已绑定到当前项目';return}
    commit('绑定来源',()=>{
      owner.bindings=[...(owner.bindings||[]),...fresh.map(f=>({...f,chunks:[]}))]
    })
    sourcesPanel('已绑定 '+fresh.length+' 个文件。点击检查变化预览原文。')
  } catch { status.textContent='选择失败，请选择本机 TXT、MD、JSON 或 JSONL 文件。' }
}
async function syncFile(index,choice) {
  const owner=project(), binding=owner.bindings[index],status=$('#binding-status')
  status.textContent='正在本机检查 '+binding.name
  try {
    const result=await desktop.readFile(binding.id)
    if (!status.isConnected || owner!==project()) return
    if (result.error) throw Error(result.error)
    const threads=conversations(binding.name,result.text)
    if(threads.length>1 && choice===undefined) {
      modal('selectSource','选择会话',
        '<p class="dim">每次只整理所选会话，分别记录同步位置。仅提取当前分支用户和助手的文字。</p>'+
        threads.map((t,i)=>btn('thread:'+index+':'+i,esc(t.name)+' · '+t.text.split('\n').length+' 行','entry')).join(''))
      dlg.querySelectorAll('[data-a^="thread:"]').forEach((el,i)=>{
        el.onclick=event=>{
          event.stopPropagation()
          sourcesPanel()
          syncFile(index,threads[i].id || threads[i].name)
        }
      })
      return
    }
    const found=choice===undefined?threads:threads.filter(t=>(t.id||t.name)===choice)
    if(found.length!==1) throw Error('无法唯一定位会话，请使用单会话文件')
    const thread=found[0]
    const threadKey=thread.id || (threads.length>1 || binding.sessions?.length?thread.name:'')
    const saved=threadKey?binding.sessions?.find(t=>t.key===threadKey):binding
    const plan=changes(owner.chats,saved || {chunks:[]},thread.text)
    if (plan.kind==='same') {
      status.textContent=thread.name+(saved?.updated?' · 无变化':' · 文件为空')
      return
    }
    const rewrite=plan.kind==='rewrite'
    const label={initial:'首次导入',append:'追加',rewrite:'改写'}[plan.kind]
    const rows=plan.batch
    draft=null
    modal('syncFile',label+' · '+thread.name,
      '<p>'+rows.length+' 行待处理'+(plan.remaining?'，本批后还有 '+plan.remaining+' 行，请再次检查变化':'')+'</p>'+
      (rewrite?'<p>原文件有改动。确认后保留旧版原话与已有卡片，按新版本继续同步。请核对已失效的决定。</p>'+
        '<details><summary>旧版减少 '+plan.removed.length+' 行</summary><pre style="white-space:pre-wrap">'+
        esc(plan.removed.slice(0,100).map(r=>r.line+' · '+r.text).join('\n'))+'</pre>'+
        (plan.removed.length>100?'仅显示前 100 行':'')+'</details>':'')+
      field('本批原文（只读）','<textarea readonly rows="6" id="tm-text"></textarea>')+
      '<p class="dim">仅保存原文也会更新同步位置。已导入的行不会再次推荐。</p>'+
      '<div id="tm-err" role="alert" class="red"></div>'+
      (rows.join('').trim()?btn('addChat','离线预览','outline')+
        (isAiReady()?btn('organize','发送本批原文和主题名给 API','solid'):''):'')+
      '<div class="row">'+btn('sources','取消','outline')+
      btn('sourceOnly',rewrite?'仅保存新版本':'仅保存原文','green')+'</div><section id="tm-review"></section>')
    const input=$('#tm-text')
    input.value=rows.join('\n')
    input.syncPlan={binding,plan,owner,label,threadKey,threadName:thread.name}
    if(sensitiveLines(plan.stored).length) $('#tm-err').textContent='可能包含联系方式或密钥，请先检查源文件。'
  } catch(error){status.textContent=error.message}
}
function acceptSync(sync,selected,ai,names) {
  const {binding,plan,owner,label,threadKey,threadName}=sync
  if (owner!==project() || !owner.bindings.includes(binding)) return
  const name=threadName+' · '+label+' · '+(plan.start+1)+' 行起 · '+new Date().toLocaleString('zh-CN')
  commit(label+'对话',()=>{
    if(names) owner.topics=names
    const k=owner.chats.push([name,...plan.stored])-1
    let target=binding
    if(threadKey){
      binding.sessions??=[]
      target=binding.sessions.find(t=>t.key===threadKey)
      if(!target) {
        target={key:threadKey,chunks:[]}
        binding.sessions.push(target)
      }
    }
    target.chunks=plan.kind==='rewrite'?[k]:[...target.chunks,k]
    binding.updated=target.updated=new Date().toLocaleString('zh-CN')
    addIdeas(owner,selected,k,ai,plan.indices)
    if(selected.length) v={...keepCanvas(v.p, 'canvas'),topic:selected[0].topic}
    draft=null
  })
}

function importChat() {
  const ai = isAiReady()
  modal('import','导入并整理对话',
    (desktop?.antigravity?btn('agents','从 Antigravity 导入或导出','entry'):'')+
    (desktop ? btn('sources','绑定文件与增量同步','green') : '')+
    field('来源名称','<input id="tm-name" maxlength="80" placeholder="例如：产品讨论">') +
    field('对话文件（TXT、MD、JSON、JSONL）','<input type="file" id="tm-file" accept=".md,.txt,.json,.jsonl">') +
    '<div id="tm-threads"></div>'+
    field('对话原文 · 建议保留发言人','<textarea id="tm-text" rows="6" placeholder="粘贴对话，每行一条"></textarea>') +
    '<p class="dim">'+storageLabel+'。每次最多 1000 行、24000 字。请先移除敏感信息。</p>' +
    btn('example','填入示例','green') +
    '<p id="tm-count" class="dim"></p><div id="tm-err" class="red" role="alert"></div>' +
    '<div class="row">' + btn('addChat','离线预览','outline') +
    (ai ? btn('organize','发送全文与主题名给 API 整理','solid') : '<span class="dim">可在 AI 接入中启用整理</span>') +
    '</div><section id="tm-review"></section>')
  const input = $('#tm-text')
  input.oninput = () => {
    draft = null
    $('#tm-review').replaceChildren()
    $('#tm-err').textContent = ''
    const flagged=sensitiveLines(input.value.split('\n'))
    if(flagged.length) $('#tm-err').textContent='疑似敏感内容，建议脱敏。行号 '+flagged.slice(0,12).join('、')
    $('#tm-count').textContent = input.value.split('\n').filter(s=>s.trim()).length + ' 行非空文字 · ' + input.value.length + ' 字'
  }
  $('#tm-file').onchange = async e => {
    const file = e.target.files[0]
    if (!file) return
    try {
      $('#tm-threads').replaceChildren()
      input.value=''
      input.oninput()
      if (file.size > 8*1024*1024) throw Error('文件超过 8 MiB，请分段导入')
      const threads=conversations(file.name,await file.text())
      if (!input.isConnected || e.target.files[0]!==file) return
      const choose=i=>{
        input.value=threads[i].text
        $('#tm-name').value=threads[i].name
        input.oninput()
      }
      if(threads.length>1) {
        $('#tm-threads').innerHTML=field('选择会话（仅当前分支的用户和助手文字）',pick('thread',threads.map((t,i)=>[i,t.name]),0))
        $('#tm-thread').onchange=ev=>choose(+ev.target.value)
      }
      choose(0)
    } catch (err) {
      if (input.isConnected) $('#tm-err').textContent = err.message
    }
  }
}
function matchOptions(item,i) {
  if(!item.matches.length) return ''
  const choices=[['new','新建独立卡片']]
  const details=item.matches.map(({id,exact})=>{
    const card=cards()[id]
    const label=topics[card.c]+' · '+card.title
    if (!card.locked) choices.push(['append:'+id,'仅补充出处 → '+label])
    choices.push(['link:'+id,'新建并关联 → '+label])
    return '<p><b>'+esc(label)+'</b> · '+(exact?'原话相同':'文字相近')+
      (card.locked?' · 已锁定':'')+'<br>'+esc(card.summary)+'</p>'
  }).join('')
  return '<div class="block"><b>'+ (item.auto?'重复内容，建议补充出处':'发现相似记录，请核对')+
    '</b>'+details+pick('match'+i,choices,item.auto?'append:'+item.matches[0].id:'new')+
    '<p class="dim">补充出处保留原卡标题、状态和主题。</p></div>'
}
async function previewChat(ai) {
  const input = $('#tm-text'), err = $('#tm-err'), review = $('#tm-review')
  const raw=input.value, rows=input.syncPlan?.plan.batch || raw.split('\n')
  if (input.syncPlan) {
    err.textContent=''
    review.replaceChildren()
  } else input.oninput()
  if (!raw.trim() || rows.length > 1000 || rows.join('\n').length > 24000) {
    err.textContent = '请输入有效对话，每批最多 1000 行、24000 字'
    return
  }
  const sourceName=$('#tm-name')?.value.trim()
  if (!input.syncPlan && project().chats.some(ch=>(!sourceName||ch[0]===sourceName)&&ch.slice(1).join('\n')===raw)) {
    err.textContent = '这段原文已导入当前项目。若来自其他会话，请填写不同来源名称。'
    return
  }
  const filtered=filterRows(rows)
  if(!filtered.lines.length){err.textContent='本批仅含日志、附件或无效信息，没有候选。';return}
  if(ai && sensitiveLines([...filtered.lines,...topics]).length){
    err.textContent='检测到可能的联系方式或密钥，请先脱敏或使用离线预览。未调用 API。'
    return
  }
  const pending = draft = {rows,ai,sync:input.syncPlan}
  try {
    let items
    if (ai) {
      if (!isAiReady()) throw Error('请先启用 API')
      review.textContent = '正在整理，请稍候…'
      const response = await aiRequest('/api/ai/organize', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({rows:filtered.lines,topics,apiConfig:getApiPayload()})
      })
      const result = await response.json()
      if (!response.ok || !result.ok) throw Error(result.error || '整理失败')
      items = result.ideas
    } else {
      const distinct = new Map()
      filtered.lines.forEach((line,i)=>{
        const s = line.trim()
        if (!s) return
        if (!distinct.has(s)) distinct.set(s,{type:'想法',title:s.slice(0,24),summary:s.slice(0,180),topic:null,lines:[]})
        distinct.get(s).lines.push(i+1)
      })
      items = [...distinct.values()]
    }
    if (draft !== pending || !input.isConnected) return
    if (!items.length) throw Error('没有识别出有效想法，请检查原文或改用离线预览')
    items=mapIdeas(items,filtered.groups)
    pending.choices = prepareTopics(topics,items)
    const options = pending.choices.map((name,i)=>[i,i<topics.length?name:'＋ '+name])
    candidates(project(),rows,items)
    pending.items = items
    review.innerHTML = '<h4>核对来源 · ' + items.length + ' 条候选</h4><p class="dim">勾选要放上画布的内容，最多 24 条。原文完整保留，不覆盖已有决定。</p>' +
      '<p class="dim">＋ 表示新主题，仅在勾选的想法使用时创建。</p>'+
      '<div class="row"><input id="preview-topic" maxlength="24" placeholder="自定义主题名">'+btn('previewTopic','加入选项','outline')+'</div>'+
      items.map((item,i)=>'<article><label><input type="checkbox" class="tm-include" '+(i<24?'checked':'')+'> '+
        esc(item.type+' · '+item.title)+'</label>'+pick('dest'+i,options,item.topic)+
        '<p>'+esc(item.summary)+'</p>'+
        (item.suggestion?'<label><input class="accept-state" id="state-'+i+'" type="checkbox"> 核对后采纳「'+esc(item.suggestion)+'」（新卡片）</label>':'')+
        matchOptions(item,i)+'<details><summary>查看原话 · 第 '+item.lines.map(n=>pending.sync ? pending.sync.plan.start+pending.sync.plan.indices[n-1]+1 : n).join('、')+(pending.sync?.saved!==undefined?' 条消息':' 行')+'</summary>'+
        item.lines.map(n=>'<p>'+esc(rows[n-1])+'</p>').join('')+'</details></article>').join('') +
      end('acceptChat','确认导入')
  } catch (error) {
    if (draft !== pending || !input.isConnected) return
    review.replaceChildren()
    err.textContent = error.message
  }
}
let cachedMcpInfo = null
let cachedMcpStatus = null
let cachedMcpTest = null
let cachedCustomAgents = []
let cachedAgentPresets = []
let customAgentsLoaded = false
let mcpBusy = false
let projectRuleStatus = null
let projectRuleFor = ''

async function loadSyncAgents() {
  if (!desktop?.customAgents) return
  try {
    const res = await desktop.customAgents('list')
    if (res?.agents) {
      cachedCustomAgents = res.agents
      customAgentsLoaded = true
    }
    if (res?.presets) cachedAgentPresets = res.presets
    if (res?.status) cachedMcpStatus = res.status
  } catch { /* Retry on the next scan. Built-in agents remain available. */ }
}
let syncAgentsReady = loadSyncAgents()

async function refreshProjectRule(agentId) {
  if (!desktop?.projectRule || !agentId) {
    projectRuleStatus = null
    projectRuleFor = ''
    return
  }
  const p = project()
  const a = ensureProjectAgents(p)[agentId]
  if (!a || !a.workspacePath) {
    projectRuleStatus = null
    projectRuleFor = agentId
    if (v.screen === 'agent' && v.agentId === agentId) draw()
    return
  }
  try {
    const res = await desktop.projectRule('status', {
      workspacePath: a.workspacePath,
      projectName: p.name,
      projectId: p.id || '',
    })
    if (v.screen === 'agent' && v.agentId === agentId) {
      projectRuleStatus = res
      projectRuleFor = agentId
      draw()
    }
  } catch {}
}

function renderHub() {
  const hub = $('#tm-hub')
  if (!hub) return
  const pageKey=JSON.stringify([project().id,v.screen,v.screen==='agent'?v.agentId:null])
  if (hub.dataset.pageKey!==pageKey) {
    hub.scrollTop=0
    hub.dataset.pageKey=pageKey
  }
  if (v.screen === 'agent') {
    hub.innerHTML = renderAgentScreen({
      project: project(),
      agentId: v.agentId,
      agentTab: v.agentTab || 'overview',
      desktop,
      projectRuleStatus: projectRuleFor === v.agentId ? projectRuleStatus : null,
      customAgents: cachedCustomAgents,
    })
  } else if (v.screen === 'mcp') {
    hub.innerHTML = renderMcpScreen({
      project: project(),
      mcpInfo: cachedMcpInfo,
      mcpStatus: cachedMcpStatus,
      mcpTestResult: cachedMcpTest,
      desktop,
    })
  } else {
    const same=hub.querySelector('.hub-overview')?.dataset.project===String(project().id||project().name)
    const open=same&&hub.querySelector('.hub-tools')?.open
    const focus=same&&hub.contains(document.activeElement)?document.activeElement:null
    const action=focus?.dataset.a
    const summary=focus?.matches('.hub-tools>summary')
    hub.innerHTML = renderOverviewScreen({ project: project(), desktop, syncingIncremental:syncingIncremental===project(), scanError:syncProblems.get(project()), customAgents: cachedCustomAgents })
    if(open)hub.querySelector('.hub-tools').open=true
    const target=summary?hub.querySelector('.hub-tools>summary'):action&&
      [...hub.querySelectorAll('button[data-a]')].find(btn=>btn.dataset.a===action&&btn.getClientRects().length)
    if(target) (target.disabled?hub.querySelector('.hub-sync-link'):target)?.focus({preventScroll:true})
  }
}

async function openMcpScreen() {
  if (desktop?.info) {
    try { cachedMcpInfo = await desktop.info() } catch {}
  }
  if (desktop?.customAgents) {
    try {
      const ca = await desktop.customAgents('list')
      customAgentsLoaded = true
      if (ca?.agents) cachedCustomAgents = ca.agents
      if (ca?.presets) cachedAgentPresets = ca.presets
      if (ca?.status) cachedMcpStatus = ca.status
    } catch {}
  } else if (desktop?.mcp) {
    try {
      const res = await desktop.mcp('status')
      if (res?.status) cachedMcpStatus = res.status
    } catch {}
  }
  go({ screen: 'mcp' }, false)
}

async function openCustomAgentModal(editId = '') {
  if (!desktop?.customAgents) return notify('请打开桌面版思绪后再添加自定义 Agent')
  if (!cachedAgentPresets.length) {
    try {
      const res = await desktop.customAgents('list')
      if (res?.agents) cachedCustomAgents = res.agents
      if (res?.presets) cachedAgentPresets = res.presets
    } catch {}
  }
  const existing = editId ? cachedCustomAgents.find((a) => a.id === editId) : null
  const isEdit = Boolean(existing)
  let selectedPresetId = existing?.id || ''

  const presetHtml = isEdit
    ? ''
    : '<div class="custom-agent-section">' +
      '<div class="custom-agent-label">常用工具一键填入</div>' +
      '<div class="preset-chips">' +
      cachedAgentPresets
        .map((p) => '<button type="button" class="preset-chip" data-preset="' + esc(p.id) + '" title="' + esc(p.hint || '') + '">' + esc(p.name) + '</button>')
        .join('') +
      '<button type="button" class="preset-chip is-on" data-preset="">其他自定义</button>' +
      '</div></div>'

  modal(
    'customAgent',
    isEdit ? '编辑自定义 Agent · ' + existing.name : '添加其他 Agent',
    '<p class="dim">把新工具的配置文件告诉思绪，以后就能直接在「MCP 仓库」里一键接通，不用改代码。</p>' +
      presetHtml +
      field('工具名称', '<input id="ca-name" maxlength="36" placeholder="比如：Claude Code、Cursor 或新工具名字" value="' + esc(existing?.name || '') + '">') +
      '<div class="field"><label for="ca-config">配置文件位置</label>' +
      '<div class="custom-path-row">' +
      '<input id="ca-config" placeholder="比如：~/.cursor/mcp.json（~ 表示你的电脑用户目录）" value="' + esc(existing?.configPath || '') + '">' +
      (desktop?.pickConfigFile ? '<button type="button" class="outline" id="ca-pick-file">选择文件</button>' : '') +
      '</div></div>' +
      field(
        '配置文件类型',
        '<select id="ca-format">' +
          '<option value="json"' + ((existing?.format || 'json') === 'json' ? ' selected' : '') + '>JSON 格式（最常见，如 .json 文件）</option>' +
          '<option value="toml"' + (existing?.format === 'toml' ? ' selected' : '') + '>TOML 格式（如 .toml 文件）</option>' +
        '</select>',
      ) +
      '<details class="custom-agent-fold"' + (existing?.sessionsDir ? ' open' : '') + '>' +
        '<summary>可选：自动读取它的历史聊天记录</summary>' +
        '<p class="dim">不填也能正常用 MCP 实时共享记忆；填了以后还能「导入历史对话」和开启「自动增量同步」。</p>' +
        '<div class="field"><label for="ca-sessions">聊天记录文件夹</label>' +
        '<div class="custom-path-row">' +
        '<input id="ca-sessions" placeholder="比如：~/.claude/projects" value="' + esc(existing?.sessionsDir || '') + '">' +
        (desktop?.pickDirectory ? '<button type="button" class="outline" id="ca-pick-dir">选择文件夹</button>' : '') +
        '</div></div>' +
        field(
          '记录解析方式',
          '<select id="ca-session-fmt">' +
            '<option value="auto"' + ((existing?.sessionFormat || 'auto') === 'auto' ? ' selected' : '') + '>自动识别（推荐 · 支持常见 JSONL 对话日志）</option>' +
            '<option value="workbuddy"' + (existing?.sessionFormat === 'workbuddy' ? ' selected' : '') + '>WorkBuddy / CodeBuddy 格式</option>' +
            '<option value="codex"' + (existing?.sessionFormat === 'codex' ? ' selected' : '') + '>Codex 格式</option>' +
          '</select>',
        ) +
      '</details>' +
      '<div class="row end">' +
        btn('dismiss', '取消', 'outline') +
        '<button type="button" class="solid" id="ca-save">' + (isEdit ? '保存修改' : '保存并加入仓库') + '</button>' +
      '</div>',
  )

  const nameEl = $('#ca-name')
  const cfgEl = $('#ca-config')
  const fmtEl = $('#ca-format')
  const sessEl = $('#ca-sessions')
  const sessFmtEl = $('#ca-session-fmt')

  dlg.querySelectorAll('.preset-chip').forEach((chip) => {
    chip.onclick = () => {
      dlg.querySelectorAll('.preset-chip').forEach((c) => c.classList.remove('is-on'))
      chip.classList.add('is-on')
      const pid = chip.dataset.preset || ''
      selectedPresetId = pid
      const preset = cachedAgentPresets.find((p) => p.id === pid)
      if (!preset) {
        if (!isEdit) {
          nameEl.value = ''
          cfgEl.value = ''
          fmtEl.value = 'json'
          sessEl.value = ''
          sessFmtEl.value = 'auto'
        }
        return
      }
      nameEl.value = preset.name
      cfgEl.value = preset.configPath
      fmtEl.value = preset.format || 'json'
      sessEl.value = preset.sessionsDir || ''
      sessFmtEl.value = preset.sessionFormat || 'auto'
    }
  })

  const pickFileBtn = $('#ca-pick-file')
  if (pickFileBtn && desktop?.pickConfigFile) {
    pickFileBtn.onclick = async () => {
      const res = await desktop.pickConfigFile()
      if (!res?.canceled && res?.path) {
        cfgEl.value = res.path
        if (/\.toml$/i.test(res.path)) fmtEl.value = 'toml'
        else if (/\.json$/i.test(res.path)) fmtEl.value = 'json'
      }
    }
  }
  const pickDirBtn = $('#ca-pick-dir')
  if (pickDirBtn && desktop?.pickDirectory) {
    pickDirBtn.onclick = async () => {
      const res = await desktop.pickDirectory()
      if (!res?.canceled && res?.path) sessEl.value = res.path
    }
  }

  $('#ca-save').onclick = async () => {
    const payload = {
      editId: isEdit ? existing.id : '',
      id: isEdit ? existing.id : selectedPresetId,
      name: nameEl.value.trim(),
      configPath: cfgEl.value.trim(),
      format: fmtEl.value,
      sessionsDir: sessEl.value.trim(),
      sessionFormat: sessFmtEl.value,
    }
    const res = await desktop.customAgents('save', payload)
    if (!res?.ok) return notify(res?.error || '保存失败，请检查填写内容')
    if (res.agents) cachedCustomAgents = res.agents
    if (res.status) cachedMcpStatus = res.status
    closeDialog()
    draw()
    notify(isEdit ? `已更新「${res.agent.name}」` : `已添加「${res.agent.name}」到 MCP 仓库，点卡片上的「一键接入」即可连通`)
  }
}

async function runMcpAction(actionName, target) {
  if (!desktop?.mcp || mcpBusy) return
  mcpBusy = true
  try {
    const res = await desktop.mcp(actionName, target)
    if (res?.status) cachedMcpStatus = res.status
    if (actionName === 'test') {
      cachedMcpTest = res
      notify(res?.ok ? `MCP 自检通过（${res.latencyMs}ms · ${res.toolCount} 工具）` : res?.error || 'MCP 自检失败')
    } else if (res?.ok) {
      notify(res.message || '操作已完成')
    } else {
      notify(res?.error || '操作失败')
    }
    draw()
  } catch (err) {
    notify(err?.message || 'MCP 操作失败')
  } finally {
    mcpBusy = false
  }
}

let checkingSync = false
let pendingExternalSync = false
async function checkExternalSync({ force = false } = {}) {
  if (!desktop?.checkSync || checkingSync) return
  if (!force) {
    if (dialog || draft || drag || ['impact','trial'].includes(v.detail)) {
      pendingExternalSync = true
      return
    }
    const tag = document.activeElement?.tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      pendingExternalSync = true
      return
    }
  }
  checkingSync = true
  try {
    const res = force ? { changed: true } : await desktop.checkSync()
    if (res?.changed) {
      pendingExternalSync = false
      const prevProjectId = project()?.id || ''
      const prevView = {
        screen: v.screen,
        agentId: v.agentId,
        agentTab: v.agentTab,
        z: v.z,
        x: v.x,
        y: v.y,
        showAllCards:v.showAllCards,readPage:v.readPage,
        opened: v.opened || [], treePages: v.treePages || {}, treeFocus: v.treeFocus || '',
        folded: Array.isArray(v.folded) ? v.folded.slice() : [],
        id: v.id,
        topic: v.topic,
        query: v.query,
        search: v.search,
        panel: v.panel,
        detail: v.detail,
      }
      restore()
      let nextP = v.p
      if (prevProjectId) {
        const foundIdx = data.projects.findIndex((p) => p.id === prevProjectId)
        if (foundIdx >= 0) nextP = foundIdx
      }
      const nextProj = data.projects[nextP] || data.projects[0]
      const keepId = prevView.id && nextProj?.cards?.[prevView.id] ? prevView.id : ''
      const keepTopic = Number.isInteger(prevView.topic) && prevView.topic >= 0 && nextProj?.topics?.[prevView.topic] ? prevView.topic : -1
      v = {
        ...v,
        ...prevView,
        p: nextP,
        id: keepId,
        topic: keepTopic,
        detail: keepId ? prevView.detail : '',
        panel: keepId || keepTopic >= 0 ? prevView.panel : false,
      }
      draw()
      // Routine external updates are reflected in the overview without a toast.
    }
  } catch {}
  finally { checkingSync = false }
}
if (desktop?.checkSync) {
  desktop.onExternalChange?.((payload) => {
    Promise.resolve(checkExternalSync()).then(() => {
      if (payload?.resumed) syncAllProjects(true)
    })
  })
  window.addEventListener('focus', () => checkExternalSync())
  document.addEventListener('focusout', () => {
    if (pendingExternalSync) setTimeout(() => checkExternalSync(), 50)
  })
  setInterval(() => checkExternalSync(), 3500)
}

let syncingIncremental = null
const syncProblems=new WeakMap()
const syncAllProjects = syncQueue(()=>data.projects, target=>runProjectIncrementalSync({silent:true,target}))
function projectSyncLabel(p) {
  if (!desktop?.scanBound) return ''
  const cfg = defaultSyncConfig(p)
  if (!cfg.enabled) return '自动同步已关闭'
  if (syncProblems.has(p) || cfg.lastError) return '上次同步未完成'
  const latest = syncDays(p.id).find(day=>day.lastAuto)
  if (!latest) return '自动同步已开启 · 暂无自动记录'
  const stamp = new Date(latest.lastAuto).toLocaleString('zh-CN',{
    month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false,
  })
  return '上次自动检查 '+stamp+' · 当日匹配 '+latest.matchedAuto+' 次'
}
function syncPaused() {
  return readFailed || dialog || draft || drag || ['impact','trial'].includes(v.detail) || document.activeElement?.isContentEditable ||
    ['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName)
}
async function runProjectIncrementalSync({ silent = false, target = project(), priorityId } = {}) {
  if (!desktop?.scanBound || readFailed) return false
  if (desktop.customAgents && !customAgentsLoaded) {
    await syncAgentsReady
    if (!customAgentsLoaded) await (syncAgentsReady = loadSyncAgents())
    if (!data.projects.includes(target) || (!silent && project()!==target)) return false
  }
  if (syncingIncremental) {
    if (!silent) notify('另一个同步任务正在运行，请稍后重试')
    return false
  }
  const pRef = target
  const revision = editRevision
  const eligible = () => revision===editRevision && data.projects.includes(pRef) && !dialog && !draft &&
    (silent ? !syncPaused() && defaultSyncConfig(pRef).enabled : project()===pRef)
  if (silent && !eligible()) return false

  const cxBound = getBoundWorkspaces(pRef, 'codex')
  const agBound = getBoundWorkspaces(pRef, 'antigravity')
  const wbBound = getBoundWorkspaces(pRef, 'workbuddy')
  const customWithSessions = (cachedCustomAgents || []).filter((a) => a.sessionsDir)
  const customWorkspaces = {}
  const customSessionIds = {}
  let hasCustomBound = false
  for (const a of customWithSessions) {
    const b = getBoundWorkspaces(pRef, a.id)
    customWorkspaces[a.id] = b.workspacePaths
    customSessionIds[a.id] = b.sessionIds
    if (b.workspacePaths.length || b.sessionIds.length) hasCustomBound = true
  }
  if (!cxBound.workspacePaths.length && !cxBound.sessionIds.length && !agBound.workspacePaths.length && !agBound.sessionIds.length && !wbBound.workspacePaths.length && !wbBound.sessionIds.length && !hasCustomBound) {
    if (!silent) notify('请先导入历史对话，或在协作总览中添加监控目录')
    return false
  }

  syncingIncremental = pRef
  let outcome = {failed:true}
  if (!silent) draw()
  try {
    const cursors = Object.fromEntries(Object.entries(sessionPages(pRef.id)).map(([k,page])=>[k,page?.next||'']))
    const scanRes = await desktop.scanBound({
      cursors,
      provider: 'all',
      codexWorkspaces: cxBound.workspacePaths,
      codexSessionIds: cxBound.sessionIds,
      agWorkspaces: agBound.workspacePaths,
      agSessionIds: agBound.sessionIds,
      wbWorkspaces: wbBound.workspacePaths,
      wbSessionIds: wbBound.sessionIds,
      customWorkspaces,
      customSessionIds,
      limit: 20,
    })
    if (!eligible()) { outcome = null; return false }
    if (!scanRes?.ok) {
      syncProblems.set(pRef,scanRes?.error||'增量扫描失败')
      if (!silent) notify(scanRes?.error || '增量扫描失败')
      return
    }
    outcome = null // Deferred scans do not count as completed attempts.
    // Automatic capture is always local, even when the project has a model configured.
    if((await desktop.checkSync()).changed){await checkExternalSync();if(!silent)notify('已从共享仓库同步最新更新并刷新画布');return false}
    if (!eligible()) return false
    outcome = {failed:true}
    syncProblems.delete(pRef)
    const prevErr = defaultSyncConfig(pRef).lastError
    const prevMatched = defaultSyncConfig(pRef).lastMatchedCount
    const customSessions = {}
    let customMatched = 0
    for (const a of customWithSessions) {
      const list = scanRes.custom?.[a.id] || []
      customSessions[a.id] = { name: a.name, sessions: list }
      customMatched += list.length
    }
    const matchedTotal = (scanRes.codex?.length || 0) + (scanRes.antigravity?.length || 0) + (scanRes.workbuddy?.length || 0) + customMatched
    const working = snapshot({ projects: [pRef] }).projects[0]
    working.topics ??= [...projectTopics(pRef,data.projects.indexOf(pRef))]
    const result = await runIncrementalSync(working, {
      codexSessions: scanRes.codex || [],
      antigravitySessions: scanRes.antigravity || [],
      workbuddySessions: scanRes.workbuddy || [],
      customSessions,
      aiEnabled: false,
    })
    if (!eligible()) {
      outcome = null
      return false
    }
    const warning = scanWarning(scanRes)
    if (warning) {
      result.ok = false
      working.syncConfig.lastError = [warning, working.syncConfig.lastError].filter(Boolean).join(' ')
      working.syncConfig.lastSummary = result.newMessages || result.processedMessages
        ? result.summary + ' · 部分来源未读取' : '部分来源未读取'
    }
    working.syncConfig.lastMatchedCount = matchedTotal
    if (result.ok && matchedTotal === 0 && result.newMessages === 0) {
      working.syncConfig.lastSummary = '未匹配到绑定目录会话（请核对工作区路径）'
    }

    const hasDataChange = result.newMessages > 0 || result.processedMessages > 0 || result.createdCards > 0
    let saved
    if (hasDataChange) {
      saved = commit(silent ? '自动同步 · '+pRef.name : '增量同步绑定来源', () => {
        const cur = pRef
        cur.topics = working.topics
        cur.chats = working.chats
        cur.meta = working.meta
        cur.codex = working.codex
        cur.antigravity = working.antigravity
        cur.workbuddy = working.workbuddy
        cur.customSessions = working.customSessions
        cur.agents = working.agents
        cur.cards = working.cards
        cur.organized = working.organized
        cur.syncConfig = working.syncConfig
      }, data, capture(), silent ? pRef : null)
    } else {
      pRef.syncConfig = working.syncConfig
      const metaChanged = !silent || working.syncConfig.lastError !== prevErr || matchedTotal !== prevMatched
      if (metaChanged) saved = save()
    }
    if (saved !== undefined) {
      if (saved === false) syncProblems.set(pRef,'本地保存失败，请勿关闭窗口')
      return
    }
    if (!savePages(pRef.id,scanRes.pages)) syncProblems.set(pRef,'本机历史轮询进度保存失败，请检查可用空间')
    outcome = {failed:!result.ok, matched:matchedTotal, added:result.newMessages}
    if (!silent || (project()===pRef && !result.ok && working.syncConfig.lastError!==prevErr)) {
      notify(`同步最近对话：${working.syncConfig.lastSummary}`)
    }
  } catch (err) {
    outcome = {failed:true}
    syncProblems.set(pRef,err?.message||'增量同步失败')
    if (!silent) notify(err?.message || '增量同步失败')
  } finally {
    if (outcome && !recordSync(pRef.id, {...outcome, manual:!silent})) {
      syncProblems.set(pRef,'本机同步统计写入失败，请检查可用空间')
    }
    syncingIncremental = null
    if ((!silent || project()===pRef) && !syncPaused()) draw()
    else {
      for (const button of root.querySelectorAll('[data-a="runIncrementalSync"]:disabled')) {
        button.disabled = false
        if (button.textContent==='正在同步对话…') button.textContent = '同步最近对话'
      }
    }
  }
}
if (desktop?.scanBound) setInterval(()=>syncAllProjects(),10000)

function acceptChat() {
  if (!draft?.items) return
  const {rows,items,ai} = draft
  const selected = [...dlg.querySelectorAll('.tm-include')].flatMap((box,i)=>
    box.checked ? [{...items[i],topic:Number($('#tm-dest'+i).value),action:$('#tm-match'+i)?.value,accepted:$('#state-'+i)?.checked}] : [])
  if (!selected.length || selected.length>24) {
    $('#tm-err').textContent = '请勾选 1 到 24 条想法'
    return
  }
  for(const item of selected){
    const [mode,id]=(item.action || '').split(':')
    if(mode==='append' && cards()[id] && !cards()[id].locked) item.target=id
    if(mode==='link') item.related=id
  }
  const names=resolveTopics(topics,draft.choices,selected.filter(item=>!item.target))
  if(draft.sync?.saved!==undefined){
    const {saved,plan,owner}=draft.sync
    if(owner!==project())return
    return commit('从原对话提取想法',()=>{
      owner.topics=names
      addIdeas(owner,selected,saved,ai,plan.indices)
      owner.organized = { ...(owner.organized || {}), [saved]: Math.max(owner.organized?.[saved] || 0, (plan.indices.at(-1) ?? -1) + 1) }
      v={...keepCanvas(v.p, v.screen),agentId:v.agentId,topic:selected[0].topic}
      draft=null
    })
  }
  if (draft.sync) return acceptSync(draft.sync,selected,ai,names)
  const name = $('#tm-name').value.trim() || '新增对话 '+(project().chats.length+1)
  commit('导入对话',()=>{
    project().topics=names
    const k = project().chats.push([name,...rows])-1
    addIdeas(project(),selected,k,ai)
    v = {...keepCanvas(v.p, 'canvas'),topic:selected[0].topic}
    draft = null
  })
}
function act(action) {
  const [a, b, i] = action.split(':')
  switch (a) {
    case 'trace':
      return openInline('trace')
    case 'trial':
      return openInline('trial', { ...cards()[v.id], ...preset(v.id) })
    case 'preview':
      return previewChange()
    case 'modify':
      return go({ detail: 'trial', preview: false, selectedImpact: '' }, false)
    case 'adopt':
      return adoptChange()
    case 'discard':
      return leaveInline()
    case 'impact':
      return inspectImpact(b)
    case 'memory':
      return go({ memory: !v.memory })
    case 'multi':
      return go({ multi: !v.multi, box: false })
    case 'box':
      return go({ box: !v.box, multi: false })
    case 'clearPick':
      return go({ picked: [], multi: false, box: false, memory: false })
    case 'unpick':
      return togglePick(b)
    case 'branch':
      return grow(false)
    case 'merge':
      return grow(true)
    case 'workspaceBackup':
      return modal('workspaceBackup','工作区备份与恢复',
        '<p>备份全部已保存项目、原始对话、操作历史和里程碑。文件未加密，可能包含私人信息和本机路径，请妥善保管。</p>'+
        btn('backupWorkspace','另存备份','solid')+
        '<p>恢复将替换整个工作区。确认前可查看备份时间和项目数量。恢复后自动同步暂停，跨电脑使用需重新绑定文件。</p>'+
        btn('restoreWorkspace','选择备份并预览','outline')+
        '<p role="status" id="backup-status"></p>')
    case 'backupWorkspace':
    case 'restoreWorkspace': {
      if (syncingIncremental) return notify('请等当前同步完成后再试')
      const status=$('#backup-status')
      if (!status) return
      status.textContent='正在检查工作区…'
      return desktop.workspaceBackup(action==='backupWorkspace'?'save':'restore')
        .then(message=>{status.textContent=message})
        .catch(()=>{status.textContent='操作中断，请检查工作区和备份文件。'})
    }
    case 'memoryHealth':return memoryHealth()
    case 'healthToggle':return memoryHealth(b==='on')
    case 'clearSemanticCache':{
      if(!desktop?.clearSemanticCache)return notify('桌面版才支持清理向量缓存')
      return desktop.clearSemanticCache().then(res=>{
        const kb=((Number(res?.freedBytes)||0)/1024).toFixed(1)
        notify(`已清理 ${res?.removedCount||0} 个向量缓存文件（释放 ${kb} KB），项目记忆完好`)
        return memoryHealth()
      }).catch(()=>notify('清理缓存失败，请稍后重试'))
    }
    case 'healthMergeDup':{
      const group=healthGroups[+b]
      if(!group||group.kind!=='重复'||group.ids.length<2)return notify('该分组已变化，请刷新')
      const liveIds=group.ids.filter(id=>Object.hasOwn(cards(),id))
      if(liveIds.length<2)return notify('重复副本已处理，请刷新')
      const rank=id=>{
        const c=cards()[id]
        if(c.locked)return 3
        if(/^(已确认|执行中|已完成)$/.test(c.state||''))return 2
        return 1
      }
      const sorted=[...liveIds].sort((x,y)=>rank(y)-rank(x))
      const keepId=sorted[0]
      const dropIds=sorted.slice(1).filter(id=>!cards()[id].locked)
      if(!dropIds.length)return notify('其余副本已锁定，请先回画布解锁')
      commit('合并重复副本',()=>{
        const keep=cards()[keepId]
        const refs=[...(keep.refs||[])]
        for(const did of dropIds){
          const d=cards()[did]
          for(const r of d.refs||[])if(!refs.some(x=>x[0]===r[0]&&x[1]===r[1]))refs.push(r)
          d.state='已替代'
          d.reviewReason='已在记忆健康面板合并至「'+(keep.title||keepId)+'」，保留全部原话出处。'
        }
        keep.refs=refs
      })
      notify(`已合并 ${dropIds.length} 张重复副本并保留全部出处（可撤销）`)
      return memoryHealth()
    }
    case 'onboarding':
      return modal('onboarding','新手指引 · 3 分钟上手思绪',
        '<div class="onboard-modal">'+
          '<p class="dim">不需要任何技术背景。按这 4 步，你可以快速看清任意项目的脉络、红线和最新进度。</p>'+
          '<div class="onboard-modal-list">'+
            '<div class="onboard-modal-card"><b>① 先看项目进展与红线</b><p>打开首页即可看到当前停点、下一步和「需要你决定」的事项；点「项目历程」可查看锁定红线与决策演变。</p>'+btn('stages','查看项目历程','outline')+'</div>'+
            '<div class="onboard-modal-card"><b>② 用半句原话定位依据</b><p>记不清某个决定是怎么定下来的？在画布顶部搜索框输入半句原话，就能直接跳到对应的想法和聊天记录。</p>'+btn('guide','试一试原话找回','outline')+'</div>'+
            '<div class="onboard-modal-card"><b>③ 认识画布与颜色</b><p>画布左侧是项目主题，向右逐层展开分支；右下角图例标明了 5 组状态色（已确认 / 待确认 / 已锁定 / 已否决 / 未标记）。常用快捷键：<code>Ctrl+F</code> 搜索、<code>0</code> 居中、<code>+ / -</code> 缩放。</p>'+btn('viewCanvas','打开记忆画布','outline')+'</div>'+
            '<div class="onboard-modal-card"><b>④ 一键接入本机 AI</b><p>在「MCP 仓库」把本机 Codex、Antigravity 或 WorkBuddy 接上后，新对话会自动读取同一份红线与进度，换窗口不丢记忆。</p>'+btn('mcpGuide','前往 MCP 仓库','outline')+'</div>'+
          '</div>'+
          '<div class="row end">'+btn('dismiss','开始使用','solid')+'</div>'+
        '</div>')
    case 'inboxExpand':
      inboxExpanded=!inboxExpanded
      return reviewInbox(inboxGroup,0)
    case 'inboxClearFilter':{
      inboxFilter=''
      return reviewInbox(inboxGroup,0)
    }
    case 'inboxBatchConfirm':
    case 'inboxBatchReject':{
      const box=dlg.querySelector('[data-batch-ids]')
      const ids=(box?.dataset.batchIds||'').split(',').filter(id=>Object.hasOwn(cards(),id)&&!cards()[id].locked)
      if(!ids.length)return notify('本页没有可批量处理的记录')
      const nextState=a==='inboxBatchConfirm'?'已确认':'已否决'
      commit(`批量标记为${nextState}（${ids.length} 项）`,()=>{
        for(const id of ids)cards()[id].state=nextState
      })
      notify(`已批量标记 ${ids.length} 项为${nextState}（可撤销）`)
      return reviewInbox(inboxGroup,inboxPage)
    }
    case 'healthCard':{
      const id=healthGroups[+b]?.ids[+i]
      if(!id||!Object.hasOwn(cards(),id))return notify('这张卡片已变更，请刷新')
      closeDialog()
      v.screen='canvas'
      return focus(id,0)
    }
    case 'menu':
      return menu()
    case 'project': {
      const canDelete = data.projects.length > 1
      return modal(
        'project',
        '切换项目',
        '<div class="project-list">' +
          data.projects
            .map(
              (p, k) =>
                '<div class="project-row">' +
                btn('choose:' + k, '<span>'+esc(p.name)+(k===v.p?' ✓':'')+
                  (desktop?.scanBound?'<small class="project-sync-note">'+esc(projectSyncLabel(p))+'</small>':'')+'</span>', 'entry project-pick', k===v.p?'aria-current="true"':'') +
                btn(
                  'askDeleteProject:' + k,
                  ico('trash'),
                  'project-del-btn',
                  (canDelete ? 'title="删除项目"' : 'disabled title="至少保留一个项目"') +
                    ' aria-label="删除项目 ' + esc(p.name) + '"',
                ) +
                '</div>',
            )
            .join('') +
          '</div>' +
          btn('createProject', '＋ 新建项目', 'green') +
          '<p class="dim">' + storageLabel + '</p>',
        'drawer project',
      )
    }
    case 'stages': return modal('stages','项目历程',stageSummary(project(),true))
    case 'inbox': return reviewInbox(b==null?undefined:+b,+i||0)
    case 'exportNotes': return exportNotes()
    case 'exportProject': return exportProject()
    case 'importProject': return importProject()
    case 'previewTopic': {
      const input=$('#preview-topic')
      const name=cleanName(input.value)
      if(!name || topicIndex(draft.choices,name)>=0) return notify('请填写新的主题名称')
      const index=draft.choices.push(name)-1
      dlg.querySelectorAll('#tm-review select').forEach(select=>select.add(new Option('＋ '+name,index)))
      input.value=''
      return notify('已加入选项，请为相关想法选择新主题')
    }
    case 'projectPrivacy':
      return modal('privacy','项目数据范围',
        '<p>仅本地模式阻止本项目的模型调用，所有原文、摘要和主题均受保护。手动导出仍包含原文。</p>'+
        '<label class="rule-check"><input type="checkbox" id="project-local" '+(project().localOnly?'checked':'')+'>仅本地处理</label>'+
        end('savePrivacy','保存'))
    case 'savePrivacy': {
      const local=$('#project-local').checked
      project().localOnly=local
      for(const frame of [...past,...future]){
        const p=frame.data.projects[v.p]
        if(p && (project().id?p.id===project().id:p.name===project().name)) p.localOnly=local
      }
      closeDialog()
      draw()
      if(save()!==false) notify(local?'本项目仅在本地处理':'可在发送时手动选择 API')
      return
    }
    case 'topics':
      return modal('topics','管理当前主题',
        topics.map((t,i)=>field('主题 '+(i+1),'<input class="tm-topic-edit" maxlength="24" value="'+esc(t)+'">')).join('')+
        field('追加主题（每行一个）','<textarea id="extra-topics" rows="3"></textarea>')+
        end('saveTopics','保存主题'))
    case 'saveTopics': {
      const names=[...dlg.querySelectorAll('.tm-topic-edit')].map(el=>cleanName(el.value))
      names.push(...$('#extra-topics').value.split('\n').map(cleanName).filter(Boolean))
      if (names.some(n=>!n || n.length>24) || new Set(names.map(topicKey)).size!==names.length)
        return notify('主题不能为空或重复，每个最多 24 字')
      return commit('更新主题',()=>{project().topics=names})
    }
    case 'createProject':
      return modal('createProject','新建项目',
        field('项目名称','<input id="new-project" maxlength="36">')+
        field('初始主题（选填，每行一个）','<textarea rows="4" id="new-topics" placeholder="留空从未分类开始"></textarea>')+
        '<p class="dim">导入对话时可以增加主题。'+storageLabel+'。</p>'+
        end('saveProject','创建项目'))
    case 'saveProject': {
      const name = $('#new-project').value.trim()
      const topics = $('#new-topics').value.split('\n').map(cleanName).filter(Boolean)
      if (!topics.length) topics.push(unassigned)
      if (!name || topics.some(t=>t.length>24) || new Set(topics.map(topicKey)).size !== topics.length)
        return notify('请填写项目名，主题不可重复且每个最多 24 字')
      if (data.projects.some(p=>p.name===name)) return notify('项目名已存在')
      return commit('新建项目',()=>{
        data.projects.push({id:crypto.randomUUID(),name,topics,limits:[],chats:[],cards:{},edges:[],pos:{},history:[]})
        v=initial(data.projects.length-1)
      })
    }
    case 'askDeleteProject': {
      const idx = Number(b)
      if (!Number.isInteger(idx) || idx < 0 || idx >= data.projects.length) return
      if (data.projects.length <= 1) return notify('至少保留一个项目，无法删除')
      const target = data.projects[idx]
      const cardCount = Object.keys(target.cards || {}).length
      const chatCount = (target.chats || []).length
      const agentCount = Object.keys(target.agents || {}).length
      return modal(
        'deleteProject',
        '删除项目',
        '<div class="delete-project-card">' +
          '<div class="delete-project-name">' + esc(target.name) + '</div>' +
          '<div class="delete-project-meta">' +
            cardCount + ' 张记忆卡片 · ' + chatCount + ' 段对话 · ' + agentCount + ' 个 Agent 连接' +
          '</div>' +
          (idx === v.p ? '<div class="delete-project-note">这是当前打开的项目，删除后将自动切换到其他项目。</div>' : '') +
        '</div>' +
        '<p class="dim">删除后仍可通过左上角「撤销」一键恢复，不会影响本机代码文件或其他项目。</p>' +
        '<div class="row end">' +
          btn('dismiss', '取消', 'outline') +
          btn('confirmDeleteProject:' + idx, '确认删除', 'danger-solid') +
        '</div>',
      )
    }
    case 'confirmDeleteProject': {
      const idx = Number(b)
      if (!Number.isInteger(idx) || idx < 0 || idx >= data.projects.length) return
      if (data.projects.length <= 1) return notify('至少保留一个项目，无法删除')
      const removedName = data.projects[idx].name
      return commit('删除项目：' + removedName, () => {
        data.projects.splice(idx, 1)
        if (idx < v.p) {
          v = { ...v, p: v.p - 1 }
        } else if (idx === v.p) {
          const nextP = Math.min(idx, data.projects.length - 1)
          v = initial(nextP, v.screen === 'agent' ? 'hub' : v.screen)
        }
      })
    }
    case 'choose':
      closeDialog()
      return go(initial(+b))
    case 'dismiss':
      return closeDialog()
    case 'legacyUndo':return rewind(false,true)
    case 'legacyRedo':return rewind(true,true)
    case 'undo':
      return rewind()
    case 'redo':
      return rewind(true)
    case 'treePage': {
      const node = at(b)
      if (node?.nextPage == null) return
      // Keep the path revealed by a search result when paging clears the selection.
      const treePages = {...v.treePages,[b]:node.nextPage}
      const opened = new Set(v.opened || [])
      const folded = new Set((v.folded || []).map(k=>typeof k==='number'?'t'+k:k))
      for (let item=node.item; item; item=item.parent) {
        folded.delete(item.id)
        if (item.kind === 'topic') opened.add(item.id)
        const parent = item.parent && at(item.parent.id)
        if (parent?.page != null) treePages[parent.id] = parent.page
      }
      return go({treePages,opened:[...opened],folded:[...folded],id:'',picked:[],topic:-1,x:0,y:0})
    }
    case 'treeDirection':
      data.treeDirection = horizontalTree() ? 'down' : 'right'
      return go({x:0,y:0,z:100},false)
    case 'treeOverview':
      if (v.detail) return
      return go({treeFocus:'',showAllCards:false,id:'',topic:-1,picked:[],x:0,y:0,z:100})
    case 'treeFocus':
      if (v.detail) return
      return go({treeFocus:b,showAllCards:true,id:'',topic:-1,picked:[],x:0,y:0,z:100,search:false})
    case 'treeFold':
    case 'fold': {
      const id = a === 'fold' ? 't'+b : b
      if(readingLayout){
        const folds=new Set(v.readFolds||[])
        if(folds.has(id))folds.delete(id)
        else folds.add(id)
        return go({readFolds:[...folds],id:'',picked:[],panel:false,x:0,y:0})
      }
      const node = at(id)
      if (!node?.control) return
      const opening = node.control.getAttribute('aria-expanded') === 'false'
      const folded = new Set((v.folded||[]).map(k=>typeof k==='number'?'t'+k:k))
      const opened = new Set(v.opened||[])
      if (opening) { folded.delete(id); opened.add(id) }
      else { folded.add(id); opened.delete(id) }
      const removed = new Set()
      function hide(n) { removed.add(n.id); n.children.forEach(hide) }
      if (!opening) node.item.children.forEach(hide)
      hoverId = ''
      return go({folded:[...folded],opened:[...opened],x:0,y:0,picked:v.picked.filter(k=>!removed.has(k)),
        treeFocus:!opening && v.treeFocus===id ? '' : v.treeFocus,
        ...(removed.has(v.id)||v.id===id?{id:'',panel:false,topic:-1,detail:''}:{})})
    }
    case 'topic':
      if (v.multi || v.box) return togglePick('t' + b)
      hoverId = ''
      return go({
        ...v,
        id: '',
        detail: '',
        panel: false,
        showAllRefs: false,
        topic: v.topic === +b && !v.id ? -1 : +b,
        picked: v.topic === +b && !v.id ? [] : ['t' + b],
      })
    case 'toggleRefs':
      return go({ showAllRefs: !v.showAllRefs }, false)
    case 'resetDemo':
      return commit('恢复默认示例', () => {
        const examples = seed().projects
        data.projects.splice(0, examples.length, ...examples)
        v = initial(0)
      })
    case 'addLimit': {
      const inp = $('#new-limit-input')
      const val = inp?.value.trim()
      if (!val) return
      return commit('添加项目红线', () => {
        const limits = (project().limits ??= [...(defaultLimits[v.p] || [])])
        if (!limits.includes(val)) limits.push(val)
      })
    }
    case 'aiConfig':
      if(project().localOnly) return act('projectPrivacy')
      return openAiConfig()
    case 'saveAiConfig':
      return applyAiConfig(true)
    case 'testAi':
      return testAiConnection()
    case 'retryImpact':
      return runAiImpact()
    case 'useLocalImpact':
      impactReqSeq++
      impactState = { loading: false, error: '', data: null, mode: 'local' }
      return draw()
    case 'hit':
      closeDialog()
      v.screen='canvas'
      return focus(b, +i)
    case 'card':
      if (v.multi || v.box) return togglePick(b)
      return focus(b)
    case 'guide':
      closeDialog()
      go({
        ...keepCanvas(v.p, 'canvas'),
        search: true,
        query: ['所有操作都要可以撤回', '不能传到网上', '会员号'][v.p],
      })
      q.focus({ preventScroll: true })
      return
    case 'next':
    case 'prev': {
      const len = refs(v.id).length
      return go({ idx: (v.idx + (a === 'next' ? 1 : len - 1)) % len })
    }
    case 'collapse':
      return go({ panel: false })
    case 'expand':
      return go({ panel: true })
    case 'chat': {
      chat(+b)
      const ref=cards()[v.id]?.refs?.[v.idx]
      const line=i!==undefined?Number(i):ref?.[0]===+b?ref[1]:undefined
      const row=dlg.querySelectorAll('.chat-scroll-body .block')[line]
      if(row){
        row.classList.add('chosen')
        row.scrollIntoView?.({block:'center'})
      }
      return
    }
    case 'closeSource':
      hoverId = ''
      return go({
        ...v,
        id: '',
        topic: -1,
        detail: '',
        panel: false,
        showAllRefs: false,
        picked: [],
      })
    case 'back':
      return back()
    case 'home':
      return home()
    case 'hub':
      hoverId = ''
      return go(initial(v.p))
    case 'minus':
    case 'plus':
      views.push(capture())
      if (views.length > 80) views.shift()
      zoomAt(clamp(v.z + (a === 'plus' ? 20 : -20), 60, 160))
      return save()
    case 'tidy':
      return commit('整理画布', () => {
        project().pos = {}
        v = { ...v, x: 0, y: 0 }
      })
    case 'quickState': {
      const targetId = b, nextState = i
      const card = cards()[targetId]
      if (!card || !states.includes(nextState)) return
      if (card.locked) return notify('该卡片已锁定，请先回画布解锁')
      commit(`标记为${nextState}`, () => {
        card.state = nextState
      })
      notify(`已标记「${card.title}」为 ${nextState}（可撤销）`)
      return reviewInbox(inboxGroup,inboxPage)
    }
    case 'decision': {
      const card=cards()[v.id]
      const currentState=normalizeCardState(card.state)||states[0]
      const refList=refs(v.id)
      const originInfo=[card.origin?`来源：${esc(card.origin)}`:'',card.sourceSession?`会话：${esc(card.sourceSession)}`:'',Number.isInteger(card.sourceLine)?`消息 #${card.sourceLine}`:''].filter(Boolean).join(' · ')
      return modal('decision','核对想法与出处',
        '<h4>'+esc(card.title)+'</h4>'+
        (originInfo?`<p class="dim">${originInfo}</p>`:'')+
        field('状态',pick('decision',states.map(s=>[s,s]),currentState))+
        '<label class="rule-check"><input type="checkbox" id="tm-locked" '+(card.locked?'checked':'')+'>锁定内容与出处</label>'+
        '<p class="dim">取消勾选错误的出处，原始对话仍会保留。已锁定时请先单独解锁。</p>'+
        (refList.length
          ? refList.map(([name,text],j)=>'<label class="block"><input class="keep-ref" type="checkbox" checked '+(card.locked?'disabled':'')+'> '+esc(name)+' · '+esc(text)+'</label>').join('')
          : '<p class="dim">当前暂无原话出处（依据待补）。</p>')+
        end('saveDecision','保存核对结果'))
    }
    case 'saveDecision': {
      const card=cards()[v.id]
      const locked=$('#tm-locked').checked
      if (card.locked && locked) return notify('请先取消锁定并保存')
      return commit(card.locked?'解除锁定':'核对状态与出处',()=>{
        if(!card.locked){
          card.state=$('#tm-decision').value
          const keep=dlg.querySelectorAll('.keep-ref')
          if(keep.length) card.refs=card.refs.filter((_,i)=>keep[i].checked)
          v.idx=0
        }
        card.locked=locked
      })
    }
    case 'edit':
      if (cards()[v.id]?.locked) return notify('请先解除锁定')
      return editor(v.id)
    case 'new':
      return editor()
    case 'staff':
      $('#tm-title').value = '店员核对照片'
      $('#tm-summary').value = '小票看不清时，由店员在店内核对。'
      return
    case 'review':
      return review()
    case 'delete':
      return review(true)
    case 'revise':
      return editor(draft.id, draft.c)
    case 'apply':
      return applyEdit()
    case 'deepReview': return openDeepReview()
    case 'canvasReview': return openDeepReview(true)
    case 'discoverBranches': return openDiscoverBranches()
    case 'recall': return openRecall()
    case 'viewHub':
      return go({ screen: 'hub' }, false)
    case 'viewCanvas':
      if (dialog) closeDialog()
      return go({ screen: 'canvas' }, false)
    case 'mcpGuide':
      if (dialog) closeDialog()
      return openMcpScreen()
    case 'mcpInstall':
      return runMcpAction('install', b || 'all')
    case 'mcpUninstall':
      return runMcpAction('uninstall', b || 'all')
    case 'mcpTest':
      return runMcpAction('test')
    case 'openAddCustomAgent':
      return openCustomAgentModal('')
    case 'editCustomAgent':
      return openCustomAgentModal(b)
    case 'deleteCustomAgent': {
      const target = cachedCustomAgents.find((a) => a.id === b)
      if (!target) return
      return modal(
        'deleteCustomAgent',
        '移除自定义 Agent',
        '<div class="delete-project-card">' +
          '<div class="delete-project-name">' + esc(target.name) + '</div>' +
          '<div class="delete-project-meta">' + esc(target.configPath) + '</div>' +
        '</div>' +
        '<p class="dim">只会从思绪的 MCP 仓库移除这张卡片，不会卸载你的软件，也不会删掉它的配置文件或聊天记录。</p>' +
        '<div class="row end">' +
          btn('dismiss', '取消', 'outline') +
          btn('confirmDeleteCustomAgent:' + esc(target.id), '确认移除', 'danger-solid') +
        '</div>',
      )
    }
    case 'confirmDeleteCustomAgent': {
      if (!desktop?.customAgents) return
      return desktop.customAgents('delete', { id: b }).then((res) => {
        if (!res?.ok) return notify(res?.error || '移除失败')
        if (res.agents) cachedCustomAgents = res.agents
        if (res.status) cachedMcpStatus = res.status
        closeDialog()
        draw()
        notify('已从 MCP 仓库移除该自定义 Agent')
      })
    }
    case 'copyMcpJson': {
      const txt = $('#mcp-json-box')?.value || ''
      if (txt) navigator.clipboard?.writeText(txt)
      return notify('已复制 MCP 配置 JSON')
    }
    case 'copyMcpPrompt': {
      const txt = `请调用 threadmind_get_handoff 读取「${project().name}」的最新进度、锁定红线与已否决的坑，并接着往下做。`
      navigator.clipboard?.writeText(txt)
      return notify('已复制接手口令')
    }
    case 'pickAgent':
      projectRuleStatus = null
      projectRuleFor = b
      go({ screen: 'agent', agentId: b, agentTab: 'overview' }, false)
      return refreshProjectRule(b)
    case 'agentTab':
      go({ screen: 'agent', agentTab: b }, false)
      if (b === 'overview' && v.agentId) refreshProjectRule(v.agentId)
      return
    case 'jumpCard':
      return go({ screen: 'canvas', id: b, topic: -1, detail: '', picked: [b] })
    case 'setAgentStatus':
      return commit('切换 Agent 状态', () => {
        const p = project()
        p.agents = { ...ensureProjectAgents(p) }
        if (p.agents[b]) {
          p.agents[b] = { ...p.agents[b], status: i, updatedAt: new Date().toISOString() }
        }
      })
    case 'copyAgentPath': {
      const val = $('#agent-path-input')?.value || project().agents?.[b]?.workspacePath || ''
      if (!val) return notify('暂无可复制的路径')
      navigator.clipboard?.writeText(val)
      return notify('已复制项目路径')
    }
    case 'openAgentFolder': {
      const val = $('#agent-path-input')?.value || project().agents?.[b]?.workspacePath || ''
      if (!val || !desktop?.openFolder) return notify('请先填写有效目录')
      return desktop.openFolder(val).then((r) => notify(r?.ok ? '已打开目录' : '目录不存在或无法打开'))
    }
    case 'saveAgentDetail': {
      const nextPath = $('#agent-path-input')?.value.trim() || ''
      const nextTask = $('#agent-task-input')?.value.trim() || ''
      const pRef = project()
      const owner=ensureProjectAgents(pRef)[b]
      const now=new Date().toISOString()
      const tasks=(owner.tasks||[]).map((t,i)=>{
        const currentTask=$('[data-task-index="'+i+'"]')?.value.trim()??t.currentTask
        return currentTask===t.currentTask?t:{...t,currentTask,updatedAt:now}
      })
      const name=$('#branch-name').value.trim(),progress=$('#branch-progress').value.trim()
      if(name||progress){
        const taskName=[$('#branch-parent').value,name].filter(Boolean).join('/')
        if(!name||name.includes('/')||taskName.length>64)return notify('请填写分支名，不含 /，完整路径最多 64 字')
        if(taskName===(owner.primaryTask||'主任务')||tasks.some(t=>t.taskName===taskName))return notify('该位置已有同名分支')
        tasks.push({taskName,currentTask:progress||'待开始',updatedAt:now,status:'standby'})
      }
      const shouldAutoRule = pRef.agents?.[b]?.autoRule !== false
      commit('更新 Agent 状态与位置', () => {
        const p = project()
        p.agents = { ...ensureProjectAgents(p) }
        if (p.agents[b]) {
          p.agents[b] = {
            ...p.agents[b],
            workspacePath: nextPath,
            currentTask: nextTask,tasks,
            updatedAt: owner.currentTask===nextTask?owner.updatedAt:now,
          }
        }
      })
      if (desktop?.projectRule && nextPath && shouldAutoRule) {
        const pNow = project()
        return desktop.projectRule('sync', {
          workspacePath: nextPath,
          projectName: pNow.name,
          projectId: pNow.id || '',
        }).then((res) => {
          projectRuleStatus = res?.status || null
          projectRuleFor = b
          draw()
          notify(res?.ok ? '已保存，并自动同步项目级 AGENTS.md' : `已保存，但规则未写入：${res?.error || '目录不可用'}`)
        })
      }
      return refreshProjectRule(b)
    }
    case 'syncProjectRule': {
      const pNow = project()
      const aNow = ensureProjectAgents(pNow)[b]
      const targetPath = ($('#agent-path-input')?.value.trim()) || aNow?.workspacePath || ''
      if (!desktop?.projectRule) return notify('桌面版才支持自动写入项目规则')
      if (!targetPath) return notify('请先填写有效的本地项目路径')
      return desktop.projectRule('sync', {
        workspacePath: targetPath,
        projectName: pNow.name,
        projectId: pNow.id || '',
      }).then((res) => {
        if (res?.ok && pNow.agents?.[b]) {
          commit('开启项目级接力规则', () => {
            const p = project()
            p.agents = { ...ensureProjectAgents(p) }
            if (p.agents[b]) {
              p.agents[b] = { ...p.agents[b], workspacePath: targetPath, autoRule: true, updatedAt: new Date().toISOString() }
            }
          })
        }
        projectRuleStatus = res?.status || null
        projectRuleFor = b
        draw()
        notify(res?.ok ? (res.message || '已写入项目级 AGENTS.md') : (res?.error || '写入失败'))
      })
    }
    case 'removeProjectRule': {
      const pNow = project()
      const aNow = ensureProjectAgents(pNow)[b]
      const targetPath = ($('#agent-path-input')?.value.trim()) || aNow?.workspacePath || ''
      if (!desktop?.projectRule || !targetPath) return notify('未找到项目路径')
      return desktop.projectRule('remove', {
        workspacePath: targetPath,
        projectName: pNow.name,
        projectId: pNow.id || '',
      }).then((res) => {
        if (res?.ok && pNow.agents?.[b]) {
          commit('关闭项目级接力规则', () => {
            const p = project()
            p.agents = { ...ensureProjectAgents(p) }
            if (p.agents[b]) {
              p.agents[b] = { ...p.agents[b], autoRule: false, updatedAt: new Date().toISOString() }
            }
          })
        }
        projectRuleStatus = res?.status || null
        projectRuleFor = b
        draw()
        notify(res?.ok ? (res.message || '已移除项目级规则') : (res?.error || '移除失败'))
      })
    }
    case 'removeAgent':
      return commit('移除 Agent 连接', () => {
        const p = project()
        p.agents = { ...ensureProjectAgents(p) }
        delete p.agents[b]
        v = { ...v, agentId: '' }
      })
    case 'addAgentForm':
      return modal('addAgentForm', '连接新 Agent 到当前项目',
        field('Agent 名称', '<input id="new-agent-name" placeholder="例如：WorkBuddy / Codex / Antigravity / Claude Code">') +
        field('状态颜色', pick('new-agent-status', Object.entries(AGENT_STATUSES).map(([k, info]) => [k, info.label]), 'active')) +
        field('本地项目路径', '<input id="new-agent-path" placeholder="例如：D:/Projects/my-app">') +
        field('当前在做什么', '<input id="new-agent-task" placeholder="例如：负责前端页面开发">') +
        '<label class="rule-check"><input type="checkbox" id="new-agent-autorule" checked> 自动写入项目级接力规则（AGENTS.md，仅对当前目录生效，换对话自动读思绪）</label>' +
        end('saveNewAgent', '确认连接'))
    case 'saveNewAgent': {
      const name = $('#new-agent-name')?.value.trim()
      if (!name) return notify('请填写 Agent 名称')
      const workspacePath = $('#new-agent-path')?.value.trim() || ''
      const currentTask = $('#new-agent-task')?.value.trim() || '已连接共享仓库'
      const statusVal = $('#tm-new-agent-status')?.value || 'active'
      const autoRule = $('#new-agent-autorule') ? $('#new-agent-autorule').checked : true
      const key = name.toLowerCase().replace(/[^a-z0-9_-]+/g, '-') || 'agent-' + Date.now()
      commit('连接新 Agent', () => {
        const p = project()
        p.agents = { ...ensureProjectAgents(p) }
        p.agents[key] = {
          id: key,
          name,
          platform: key,
          status: statusVal,
          workspacePath,
          currentTask,
          autoRule,
          completed: [],
          nextSteps: [],
          updatedAt: new Date().toISOString(),
        }
        v = { ...v, screen: 'agent', agentId: key, agentTab: 'overview' }
      })
      if (desktop?.projectRule && workspacePath && autoRule) {
        const pNow = project()
        return desktop.projectRule('sync', {
          workspacePath,
          projectName: pNow.name,
          projectId: pNow.id || '',
        }).then((res) => {
          projectRuleStatus = res?.status || null
          projectRuleFor = key
          draw()
          notify(res?.ok ? '已连接 Agent，并自动写入项目级 AGENTS.md' : `已连接 Agent，但规则未写入：${res?.error || '目录不可用'}`)
        })
      }
      return refreshProjectRule(key)
    }
    case 'copyHandoff': {
      const text = buildHandoffMarkdown(project())
      navigator.clipboard?.writeText(text)
      return notify('已复制无缝接手包（可直接贴给任何 AI）')
    }
    case 'showSyncSettings': {
      const panel=$('#hub-sync-settings')
      if(!panel)return
      panel.closest('details').open=true
      const target=panel.querySelector('[data-setup]')||panel.querySelector('[data-a="toggleAutoSync"]')
      target.focus({preventScroll:true})
      panel.scrollIntoView({block:'nearest'})
      return
    }
    case 'toggleAutoSync': {
      let enabledNow = false
      commit('切换项目增量自动同步', () => {
        const p = project()
        const cur = defaultSyncConfig(p)
        enabledNow = !cur.enabled
        p.syncConfig = { ...cur, enabled: enabledNow }
      })
      if (enabledNow) runProjectIncrementalSync({ silent: false })
      return
    }
    case 'exportSyncReport':
      return downloadText(syncReport(syncDays(project().id)),'.csv','text/csv;charset=utf-8','思绪-同步记录')
    case 'runIncrementalSync':
      return runProjectIncrementalSync({ silent: false })
    case 'manageSyncWorkspaces':
      return openSyncWorkspacesModal()
    case 'reloadWarehouse':
      if (!desktop) return
      try {
        restore()
        draw()
        return notify('已从共享仓库刷新最新状态')
      } catch {
        return notify('刷新失败')
      }
    case 'agents': return agentSessions(b || 'codex')
    case 'organizeSaved': return organizeSaved(+b)
    case 'sources': return sourcesPanel()
    case 'versions': return versions()
    case 'markVersion': {
      const label=$('#version-name').value.trim()
      if(!label)return notify('请填写里程碑名称')
      markVersion(label)
      if(save()===false){milestones.pop();return}
      return versions()
    }
    case 'compareVersion': return compareVersion(+b)
    case 'restoreVersion': return restoreVersion(+b)
    case 'bindFolder': return bindFolder()
    case 'listFolder': return listFolder(+b)
    case 'unbindFolder':
      commit('解除目录绑定',()=>project().folders.splice(+b,1))
      return sourcesPanel('目录已解除，单独选取的文件仍保持绑定。')
    case 'bindFiles': return bindFiles()
    case 'syncFile': return syncFile(+b)
    case 'sourceOnly': return acceptSync($('#tm-text').syncPlan,[],false)
    case 'unbindFile':
      commit('解除文件绑定',()=>project().bindings.splice(+b,1))
      return sourcesPanel('已解除绑定，原话与想法仍然保留。')
    case 'import':
      draft = null
      return importChat()
    case 'example':
      $('#tm-name').value = v.p === 0 ? '演示排练（模拟）' : '店员访谈'
      $('#tm-text').value =
        v.p === 0
          ? '先搜索一句原话，再在画布中展开来源。'
          : '模糊小票提醒重拍。' +
            String.fromCharCode(10) +
            '打烊后同步当天的汇总金额。'
      $('#tm-text').oninput()
      return
    case 'addChat':
      return previewChat(false)
    case 'organize':
      return previewChat(true)
    case 'acceptChat':
      return acceptChat()

  }
}
root.addEventListener('change', (e) => {
  if (!['tm-mode', 'tm-theme'].includes(e.target.id)) return
  const k = e.target.id.slice(3),
    val = e.target.value
  commit(k === 'mode' ? '调节字号' : '切换外观', () => (data[k] = val))
  menu()
})
q.addEventListener('focus', () => {
  if (!v.search)
    go({ ...v, id: '', topic: -1, detail: '', query: q.value, search: true })
})
q.addEventListener('input', () => {
  v.query = q.value
  v.search = true
  draw()
  save()
})
q.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.isComposing && v.search) {
    results.querySelector('button')?.click()
    q.blur()
  }
})
root.addEventListener('keydown', (e) => {
  if (dlg.inert || e.isComposing) return
  if (!dialog && e.target.matches?.('.sub-tabs [role=tab]') && ['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) {
    e.preventDefault()
    const tabs=[...e.target.parentElement.querySelectorAll('[role=tab]')]
    const next=e.key==='Home'?0:e.key==='End'?tabs.length-1:
      (tabs.indexOf(e.target)+(e.key==='ArrowLeft'?-1:1)+tabs.length)%tabs.length
    tabs[next].click()
    $('.sub-tabs [aria-selected=true]')?.focus({preventScroll:true})
    return
  }
  if (dialog && e.key==='Tab') {
    const tab=[...dlg.querySelectorAll('button,input,textarea,select,a[href],[tabindex]')]
      .filter(el=>el.tabIndex>=0 && !el.disabled && el.getClientRects().length)
    const edge=e.shiftKey?tab[0]:tab.at(-1)
    if (tab.length && (document.activeElement===edge || !tab.includes(document.activeElement))) {
      e.preventDefault()
      ;(e.shiftKey?tab.at(-1):tab[0]).focus()
    }
    return
  }
  if (e.key === 'Escape') {
    e.preventDefault()
    if (v.memory && !dialog) go({ memory: false }, false)
    else back()
    q.blur()
  }
  const typing = e.target?.matches?.('input,textarea,select,[contenteditable="true"]')
  if (
    (e.ctrlKey || e.metaKey) &&
    e.key.toLowerCase() === 'z' &&
    !dialog &&
    !typing
  ) {
    e.preventDefault()
    rewind(e.shiftKey)
  } else if (
    (e.ctrlKey || e.metaKey) &&
    e.key.toLowerCase() === 'y' &&
    !dialog &&
    !typing
  ) {
    e.preventDefault()
    rewind(true)
  } else if (
    (e.ctrlKey || e.metaKey) &&
    e.key.toLowerCase() === 'f' &&
    !dialog &&
    v.screen === 'canvas'
  ) {
    e.preventDefault()
    q.focus()
    q.select?.()
  } else if (!e.ctrlKey && !e.metaKey && !e.altKey && !dialog && !typing && v.screen === 'canvas') {
    if (e.key === '0') { e.preventDefault(); home() }
    else if (e.key === '+' || e.key === '=') { e.preventDefault(); act('plus') }
    else if (e.key === '-') { e.preventDefault(); act('minus') }
  }
})
let suppress = 0, lastTopicTap = null
root.addEventListener('click', (e) => {
  if (e.target === shade) return closeDialog()
  if (v.memory && !dialog && !e.target.closest('#composer')) {
    v.memory = false
    updateComposer()
  }
  const el = e.target.closest('button[data-a]')
  if (el?.dataset.a.startsWith('topic:') && !v.detail && !v.multi && !v.box && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.detail && Date.now()>suppress) {
    const id=el.dataset.a.split(':')[1]
    const now=performance.now()
    if(lastTopicTap?.id===id && now-lastTopicTap.time<380){
      lastTopicTap=null
      return act('treeFocus:t'+id)
    }
    lastTopicTap={id,time:now}
  }else lastTopicTap=null
  if (
    el?.dataset.id &&
    el.dataset.id !== 'hub' &&
    (e.ctrlKey || e.metaKey || e.shiftKey) &&
    !v.detail &&
    (!e.detail || Date.now() > suppress)
  ) {
    togglePick(el.dataset.id)
    return
  }
  if (el && (!e.detail || !el.closest('#tm-area') || Date.now() > suppress))
    act(el.dataset.a)
  else if (!el && v.search && !e.target.closest('.finder')) back()
  else if (
    !el &&
    e.target.closest('#tm-area') &&
    !e.target.closest('#tm-source') &&
    (!e.detail || Date.now() > suppress) &&
    (v.id || v.topic >= 0) &&
    !v.detail
  ) {
    hoverId = ''
    go({
      ...v,
      id: '',
      topic: -1,
      panel: false,
      showAllRefs: false,
      picked: [],
    })
  }
})
area.addEventListener('pointerover', (e) => {
  if (v.id || v.topic >= 0 || v.search || v.detail || drag) return
  const card = e.target.closest?.('button.node:not(.topic):not(.hub-node)')
  const nextHover = card?.dataset.id || ''
  if (nextHover !== hoverId) {
    hoverId = nextHover
    applySpotlight(hoverId)
  }
})
area.addEventListener('pointerleave', () => {
  if (hoverId) {
    hoverId = ''
    applySpotlight('')
  }
})
let wheelTime = -Infinity, wheelRect, wheelIdleTimer = 0
area.addEventListener(
  'wheel',
  (e) => {
    if (
      dialog ||
      drag ||
      v.search ||
      e.target.closest('#tm-source') ||
      !e.deltaY
    )
      return
    e.preventDefault()
    const now = performance.now()
    const delta = e.deltaY * (e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 120 : 1)
    const z = clamp(Math.round((v.z - clamp(delta / 10, -12, 12)) * 100) / 100, 60, 160)
    if (z === v.z) return
    if (!zoomSaveTimer || now - wheelTime > 330) {
      views.push(capture())
      if (views.length > 80) views.shift()
      wheelRect = area.getBoundingClientRect()
    }
    wheelTime = now
    area.classList.add('fine-zoom')
    clearTimeout(wheelIdleTimer)
    wheelIdleTimer = setTimeout(() => area.classList.remove('fine-zoom'), 140)
    zoomAt(z, e.clientX - wheelRect.left, e.clientY - wheelRect.top)
    clearTimeout(zoomSaveTimer)
    zoomSaveTimer = setTimeout(() => { if (!drag) save() }, 350)
  },
  { passive: false },
)
const points = new Map()
let drag = null, nodeDragRaf = 0
const gap = (a, b) => [
  Math.abs(a.x - b.x) - (a.w + b.w) / 2,
  Math.abs(a.y - b.y) - (a.h + b.h) / 2,
]
function settle(moving) {
  const fixed = [moving]
  for (const n of layout) {
    if (n === moving) continue
    const free = (p) =>
      fixed.every((other) => {
        const [dx, dy] = gap(other, p)
        return dx >= 22 || dy >= 22
      })
    if (!free(n)) {
      const choices = fixed.flatMap((o) =>
        [-1, 1].flatMap((sign) => [
          { ...n, x: o.x + sign * ((n.w + o.w) / 2 + 23) },
          { ...n, y: o.y + sign * ((n.h + o.h) / 2 + 23) },
        ]),
      )
      const minWX = (16 - stageTx) / stageScale,
        maxWX = (W - 16 - stageTx) / stageScale,
        minWY = (16 - stageTy) / stageScale,
        maxWY = ((area.clientHeight || 560) - 16 - stageTy) / stageScale
      const cost = (p) =>
        Math.hypot(n.x - p.x, n.y - p.y) +
        (p.x < minWX + p.w / 2 ||
        p.x > maxWX - p.w / 2 ||
        p.y < minWY + p.h / 2 ||
        p.y > maxWY - p.h / 2
          ? W
          : 0)
      const best = choices.filter(free).sort((a, b) => cost(a) - cost(b))[0]
      if (best) {
        n.x = best.x
        n.y = best.y
      }
    }
    fixed.push(n)
  }
}
const span = () => {
  const [a, b] = Array.from(points.values())
  return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))
}
area.addEventListener('pointerdown', (e) => {
  if (
    e.target.closest('#tm-source,.fold-toggle,#branch-links') ||
    e.button !== 0 ||
    (v.detail && e.target.closest('.node'))
  )
    return
  const pos = { x: e.clientX, y: e.clientY },
    el = e.target.closest('.node')
  points.set(e.pointerId, pos)
  ;(el || area).setPointerCapture?.(e.pointerId)
  if (points.size === 2) {
    $('#selection-box').hidden = true
    for (const key of points.keys()) area.setPointerCapture?.(key)
    clearTimeout(drag?.timer)
    area.classList.add('dragging')
    drag = { span: span(), old: capture(), moved: true, rect: area.getBoundingClientRect() }
    return
  }
  if (points.size > 1) return
  if (zoomSaveTimer) {
    clearTimeout(zoomSaveTimer)
    zoomSaveTimer = 0
  }
  drag = {
    ...pos,
    id: el?.dataset.id,
    old: capture(),
    startTx: stageTx,
    startTy: stageTy,
    ready: e.pointerType !== 'touch',
    coords: el ? layout.map((n) => [n.x, n.y]) : null,
  }
  if (!el && (v.box || e.shiftKey) && !v.detail) {
    drag.select = true
    moveBox(pos.x, pos.y)
  }
  if (drag.id && !drag.ready)
    drag.timer = setTimeout(() => {
      if (drag) {
        drag.ready = true
        el.style.borderStyle = 'dashed'
      }
    }, 390)
})
area.addEventListener('pointermove', (e) => {
  if (!drag || !points.has(e.pointerId)) return
  points.set(e.pointerId, { x: e.clientX, y: e.clientY })
  if (drag.span) {
    if (points.size === 2) {
      const [a,b] = points.values()
      zoomAt(clamp(drag.old.z * span() / drag.span, 60, 160),
        (a.x+b.x)/2-drag.rect.left, (a.y+b.y)/2-drag.rect.top)
    }
    return
  }
  const dx = e.clientX - drag.x,
    dy = e.clientY - drag.y
  if (!drag.moved && Math.hypot(dx, dy) < 5) return
  drag.moved = true
  clearTimeout(drag.timer)
  if (drag.select) {
    moveBox(e.clientX, e.clientY)
    return
  }
  if (drag.id && !drag.ready) drag.id = ''
  area.classList.add('dragging')
  if (drag.id) {
    drag.pendingDx = dx
    drag.pendingDy = dy
    if (!nodeDragRaf) {
      nodeDragRaf = requestAnimationFrame(() => {
        nodeDragRaf = 0
        if (!drag || !drag.id) return
        const pdx = drag.pendingDx, pdy = drag.pendingDy
        layout.forEach((n, i) => {
          const moving = n.id === drag.id
          n.x = drag.coords[i][0] + (moving ? pdx / stageScale : 0)
          n.y = drag.coords[i][1] + (moving ? pdy / stageScale : 0)
        })
        settle(at(drag.id))
        renderPositions()
      })
    }
  } else {
    v.x = drag.old.x + dx
    v.y = drag.old.y + dy
    stageTx = drag.startTx + dx
    stageTy = drag.startTy + dy
    schedulePaint()
  }
})
function finish(e) {
  if (!points.has(e.pointerId)) return
  points.delete(e.pointerId)
  if (!drag || points.size) return
  const d = drag
  drag = null
  area.classList.remove('dragging')
  clearTimeout(d.timer)
  if (d.id && at(d.id)) at(d.id).el.style.borderStyle = ''
  if (d.select) {
    $('#selection-box').hidden = true
    if (d.moved && e.type !== 'pointercancel') {
      suppress = Date.now() + 230
      go({ picked: d.selected, box: false, multi: false })
    } else showSelection()
    return
  }
  if (!d.moved) return
  suppress = Date.now() + 270
  if (e.type === 'pointercancel') {
    v = d.old
    draw(false)
    return
  }
  if (nodeDragRaf) {
    cancelAnimationFrame(nodeDragRaf)
    nodeDragRaf = 0
    if (d.id && d.coords) {
      const pdx = d.pendingDx || 0, pdy = d.pendingDy || 0
      layout.forEach((n, i) => {
        const moving = n.id === d.id
        n.x = d.coords[i][0] + (moving ? pdx / stageScale : 0)
        n.y = d.coords[i][1] + (moving ? pdy / stageScale : 0)
      })
      settle(at(d.id))
      renderPositions()
    }
  }
  if (paintRaf) {
    cancelAnimationFrame(paintRaf)
    paintRaf = 0
    paintStage()
  }
  if (!d.id) {
    views.push(d.old)
    if (views.length > 80) views.shift()
    if (!$('#tm-nav [data-a=back]')) $('#tm-nav').insertAdjacentHTML('afterbegin', viewButtons())
    clearTimeout(zoomSaveTimer)
    zoomSaveTimer = setTimeout(() => { if (!drag) save() }, 350)
    return
  }
  commit('移动卡片', () => {
    const map = (project().pos[posKey()] ??= {})
    layout.forEach((n, i) => {
      const [x, y] = d.coords[i],
        prev = map[n.id] || [0, 0]
      map[n.id] = [prev[0] + (n.x - x), prev[1] + (n.y - y)]
    })
  })
}
area.addEventListener('pointerup', finish)
area.addEventListener('pointercancel', finish)

const questions = [
  [
    'flat',
    '为什么从 3D 改成 2D？',
    '先体验空间布局，随后明确采用纯 2D 和局部聚焦。',
    [
      [6, 5],
      [6, 7],
      [6, 8],
      [7, 0],
    ],
  ],
  [
    'choose',
    '为什么选定思绪？',
    '从多个候选方向转向自己查找 AI 对话的困难。',
    [
      [1, 1],
      [2, 3],
      [3, 0],
      [3, 5],
      [3, 6],
    ],
  ],
  [
    'simple',
    '为什么简化工作台？',
    '六屏方案收到复杂度反馈，重点重新放到对话关系。',
    [
      [3, 4],
      [5, 1],
      [5, 4],
      [6, 1],
    ],
  ],
  [
    'undo',
    '哪些操作应该能撤回？',
    '从顶部增加撤销入口，到要求全部操作都能返回。',
    [
      [7, 7],
      [7, 9],
      [7, 10],
    ],
  ],
  [
    'zoom',
    '缩放方式怎么定的？',
    '先讨论手机手势，后来增加鼠标滚轮。',
    [
      [7, 10],
      [7, 11],
      [8, 3],
    ],
  ],
]
function preset(id) {
  const original = cards()[id]
  if (id === 'flat')
    return /3D/i.test(original.title)
      ? {
          title: '纯 2D 画布',
          summary: '保留分层缩放与局部聚焦，恢复平面布局。',
        }
      : {
          title: '改用 3D 空间',
          summary: '用空间深度表现想法的层次，允许旋转视角。',
        }
  if (id === 'cloud')
    return { title: '店员核对照片', summary: '由店员在店内核对模糊照片。' }
  return { title: original.title, summary: original.summary }
}
function assess(id, c) {
  const p = project(),
    direct = [],
    indirect = [],
    stable = []
  const names = new Set([id])
  const push = (arr, key, reason) => {
    if (!p.cards[key] || names.has(key)) return
    arr.push({ key, reason })
    names.add(key)
  }
  if (id === 'flat' && /3D|三维/i.test(c.title)) {
    push(direct, 'zoom', '滚轮、双指和拖动都需要明确区分缩放、平移与旋转。')
    push(direct, 'source', '卡片远近变化时，重新检查浮窗位置和原话的可读性。')
    push(
      direct,
      'simple',
      '此前已反馈操作复杂。需要再次验证新用户能否独立找到原话。',
    )
    push(indirect, 'undo', '返回视图时还需恢复相机角度和距离。')
    push(stable, 'choose', '本次只调整展示方式，参赛选题保持不变。')
    push(stable, 'real', '对话文本和来源引用无需改写。')
  } else if (
    id === 'cloud' &&
    /店员|人工/.test(c.title) &&
    !/上传|云端/.test(c.title)
  ) {
    push(direct, 'rule', '若照片始终留在店内，原先的上传冲突可解除。')
    push(direct, 'test', '上传测试要改为检查店员核对流程。')
    push(stable, 'money', '复核方式不改变账单同步的字段。')
  }
  const neighbors = (key) =>
    p.edges
      .filter(([a, b]) => a === key || b === key)
      .map(([a, b, l]) => [a === key ? b : a, l])
  for (const [key, label] of neighbors(id))
    push(direct, key, '当前关系为「' + label + '」，建议核对改动后是否仍成立。')
  for (const item of direct)
    for (const [key] of neighbors(item.key))
      push(
        indirect,
        key,
        '通过「' + p.cards[item.key].title + '」关联，需进一步确认。',
      )
  return [direct, indirect, stable]
}
function adoptChange() {
  if (v.detail !== 'impact' || !v.preview || !v.proposal || cards()[v.id]?.locked) return
  const id = v.id
  impactReqSeq++
  impactState = { loading: false, error: '', data: null, mode: 'local' }
  commit(
    '确认修改',
    () => {
      cards()[id] = v.proposal
      for (const edge of project().edges) {
        if (!edge.slice(0, 2).includes(id)) continue
        if (
          id === 'cloud' &&
          /店员|人工/.test(v.proposal.title) &&
          !/上传|云端/.test(v.proposal.title)
        )
          edge[2] = edge[1] === 'rule' ? '符合' : '待调整'
        else edge[2] = '待复核'
      }
      v = { ...keepCanvas(v.p, 'canvas'), id, picked: [id], z: v.z,x:v.x,y:v.y,folded:(v.folded||[]).filter(i=>i!==cards()[id].c) }
    },
    data,
    v.original || capture(),
  )
}
function openInline(detail, proposal = null) {
  const original = v.original || capture()
  go(
    {
      detail,
      original,
      panel: false,
      proposal,
      preview: detail === 'impact',
      selectedImpact: '',
      memory: false,
      box: false,
      multi: false,
    },
    false,
  )
}
function leaveInline() {
  impactReqSeq++
  impactState = { loading: false, error: '', data: null, mode: 'local' }
  const prev = v.original
  while (views.length && views.at(-1).detail && views.at(-1).id === v.id)
    views.pop()
  v = prev || initial(v.p)
  draw()
  save()
}
function traceCard() {
  const c = cards()[v.id],
    story = v.p === 0 && questions.find(([key]) => key === v.id)
  const links = [...c.refs].filter(([a,i],j,all)=>
      all.findIndex(([b,k])=>a===b && i===k)===j).sort(([a,i],[b,j])=>a-b || i-j)
  const p = project()
  const history = (p.history || []).flatMap((e) =>
    e.changes
      .filter((change) => change.key === v.id)
      .map((change) => {
        const title = change.before
          ? esc(change.before) + ' → ' + esc(change.after)
          : '新增 ' + esc(change.after)
        return (
          '<li><small>' +
            esc(e.time)+' · '+esc(e.label)+
            (change.state?' · '+esc(change.previousState && change.previousState!==change.state?change.previousState+' → ':'')+esc(change.state):'')+
            (change.locked?' · 锁定':'')+(change.refs!=null?' · '+change.refs+' 段出处':'')+
            '</small><b>' +
          title +
          '</b><p>' +
          esc(change.description) +
          '</p></li>'
        )
      }),
  )
  const quotes = links.map(([k, i]) => {
    const msg = p.chats[k][i + 1]
    return (
      '<li><small>' +
      esc(p.meta?.[k]?.[i] || '对话摘录') +
      '</small><p>' +
      esc(msg) +
      '</p>' +
      btn('chat:' + k+':'+i, esc(p.chats[k][0]) + ico('right'), 'green') +
      '</li>'
    )
  })
  const rows = [...quotes, ...history]
  return (
    '<b>' +
    esc(story ? story[1] : c.title) +
    '</b>' +
    (story ? '<p>' + esc(story[2]) + '</p>' : '') +
    (rows.length
      ? '<ol class="trail">' + rows.join('') + '</ol>'
      : '<p>尚无来源和修改记录。</p>')
  )
}
const levels = ['直接影响', '连带影响', '预计不受影响']
const providers = {
  deepseek: {name:'DeepSeek',url:'https://api.deepseek.com',model:'deepseek-flash'},
  qwen: {name:'通义千问（阿里云百炼 · 北京）',url:'https://dashscope.aliyuncs.com/compatible-mode/v1',model:'qwen-plus'},
  openai: {name:'OpenAI',url:'https://api.openai.com/v1',model:'gpt-4o-mini'},
}
function openAiConfig() {
  const initial=aiConfig.ollama?'local':!aiConfig.useCustom?'default':
    Object.hasOwn(providers,aiConfig.provider)?aiConfig.provider:'custom'
  const serverBadge = aiServer.serverKeyConfigured
    ? '环境变量（已检测到密钥）'
    : '环境变量（未设置 OPENCSG_API_KEY）'
  modal(
    'aiConfig',
    'AI 模型接入设置',
    '<label class="rule-check"><input type="checkbox" id="ai-enabled" ' +
      (aiConfig.enabled ? 'checked' : '') +
      '>启用 API 整理（发送前手动选择）</label>' +
      field(
        '模型服务商',
        pick(
          'ai-mode',
          [
            ...Object.entries(providers).map(([id,p])=>[id,p.name]),
            ['default', 'OpenCSG'],
            ['custom', '其他服务商（自定义兼容接口）'],
            ['local','本机 Ollama（需先启动服务）'],
          ],
          initial,
        ),
      ) +
      '<div id="ai-default-fields" ' +
      (aiConfig.useCustom ? 'hidden' : '') +
      '>' +
      '<div class="block dim">' +
      '接口：' +
      esc(aiServer.defaultBaseUrl) +
      '</div>' +
      field('密钥来源',pick('csg-source',[['env',serverBadge],['manual','手动输入']],aiConfig.manualOpenCSG?'manual':'env')) +
      field('OpenCSG 网关 API Key','<input id="csg-key" type="password" autocomplete="off" placeholder="gw-sk-…">') +
      field(
        '模型名称（可选覆盖）',
        '<input id="ai-model" value="' +
          esc(initial==='default'?aiConfig.model:'') +
          '" placeholder="' +
          esc(aiServer.defaultModel) +
          '">',
      ) +
      '</div>' +
      '<div id="ai-custom-fields" ' +
      (aiConfig.useCustom ? '' : 'hidden') +
      '>' +
      field(
        '接口地址（Base URL）',
        '<input id="ai-base-url" value="' +
          esc(aiConfig.baseUrl) +
          '" placeholder="https://api.openai.com/v1">',
      ) +
      field(
        '模型名称（可自定义）',
        '<input id="ai-custom-model" value="' +
          esc(aiConfig.model) +
          '" placeholder="deepseek-chat / gpt-4o-mini">',
      ) +
      field(
        'API Key',
        '<input id="ai-api-key" type="password" autocomplete="off" value="' +
          esc(aiConfig.useCustom?aiConfig.apiKey:'') +
          '" placeholder="sk-...">',
      ) +
      '</div>' +
      '<div id="vault-field" hidden><label class="rule-check"><input type="checkbox" id="remember-key">在此电脑记住密钥</label><div class="dim" id="vault-hint"></div></div>'+
      '<div id="ai-test-status" class="dim">本次会话已调用 ' +
      aiStats.calls +
      ' 次 · 共 ' +
      aiStats.totalTokens +
      ' tokens</div>' +
      '<div class="row end">' +
      btn('testAi', '测试连接', 'outline') +
      btn('saveAiConfig', '保存设置', 'solid') +
      '</div>',
  )
  const mode=$('#tm-ai-mode'),url=$('#ai-base-url'),key=$('#ai-api-key'),model=$('#ai-custom-model')
  const status=$('#ai-test-status')
  const source=$('#tm-csg-source'),csgKey=$('#csg-key')
  if(initial==='default'&&aiConfig.manualOpenCSG)csgKey.value=aiConfig.apiKey
  csgKey.parentElement.hidden=source.value!=='manual'
  source.addEventListener('change',()=>{
    csgKey.value=''
    csgKey.parentElement.hidden=source.value!=='manual'
    status.textContent=''
    if(source.value==='manual')csgKey.focus()
  })
  const remember=$('#remember-key'),hint=$('#vault-hint')
  let lookup=0,timer
  async function checkVault(){
    const request=++lookup
    clearTimeout(timer)
    remember.checked=false
    remember.dataset.saved=''
    const config=readAiForm()
    const manual=config.manualOpenCSG || (config.useCustom&&!config.ollama)
    $('#vault-field').hidden=!manual
    if(!manual)return
    const input=config.useCustom?key:csgKey
    input.placeholder=config.useCustom?'sk-…':'gw-sk-…'
    remember.disabled=true
    hint.textContent='密钥仅本次有效。Windows 桌面版可为 HTTPS 接口保存密钥。'
    if(!desktop?.credential||!/^https:\/\//i.test(config.useCustom?config.baseUrl:aiServer.defaultBaseUrl))return
    hint.textContent='正在检查 Windows 凭据管理器…'
    const result=await desktop.credential('exists',{...config,apiKey:''}).catch(()=>null)
    if(request!==lookup||!remember.isConnected)return
    if(!result?.ok){
      hint.textContent='无法访问 Windows 凭据管理器，手填密钥仅本次有效。'
      return
    }
    remember.disabled=false
    remember.checked=result.found
    remember.dataset.saved=result.found?'yes':''
    if(result.found)input.placeholder='已保存 · 留空继续使用，输入新密钥可替换'
    hint.textContent=result.found?'已保存在 Windows 凭据管理器。取消勾选并保存设置即可删除。':'勾选后保存到 Windows 凭据管理器，否则仅本次有效。'
  }
  source.addEventListener('change',checkVault)
  const names={...aiConfig.providerModels}
  let previous=initial
  function selectProvider(reset){
    const id=mode.value,preset=providers[id],local=id==='local'
    $('#ai-default-fields').hidden=id!=='default'
    $('#ai-custom-fields').hidden=id==='default'
    key.parentElement.hidden=local
    url.readOnly=!!preset
    if(reset){
      key.value=''
      csgKey.value=''
      if(previous==='default')names.default=$('#ai-model').value.trim()
      if(providers[previous])names[previous]=model.value.trim()
      previous=id
      model.value=preset?(names[id]||preset.model):(local?'qwen3.5:4b-q4_K_M':'')
      url.value=local?'http://127.0.0.1:11434':''
      $('#ai-model').value=names.default||''
      status.textContent=''
    }
    if(preset){
      url.value=preset.url
      if(!model.value)model.value=preset.model
    }
  }
  selectProvider(false)
  checkVault()
  mode.addEventListener('change',()=>{selectProvider(true);checkVault()})
  url.addEventListener('input',()=>{
    key.value=''
    lookup++
    remember.checked=false
    remember.disabled=true
    remember.dataset.saved=''
    clearTimeout(timer)
    timer=setTimeout(()=>{if(remember.isConnected)checkVault()},350)
  })
  for(const input of dlg.querySelectorAll('input'))input.addEventListener('input',()=>{status.textContent=''})
}
function readAiForm(){
  const provider=$('#tm-ai-mode').value
  const ollama=provider==='local',custom=provider!=='default'
  const manualOpenCSG=!custom&&$('#tm-csg-source').value==='manual'
  return {
    rememberKey:$('#remember-key').checked && !!$('#remember-key').dataset.saved,
    provider,enabled:$('#ai-enabled').checked,useCustom:custom,ollama,manualOpenCSG,
    baseUrl:custom?(providers[provider]?.url||$('#ai-base-url').value.trim()):'',
    model:(custom?$('#ai-custom-model'):$('#ai-model')).value.trim(),
    apiKey:manualOpenCSG?$('#csg-key').value.trim():custom&&!ollama?$('#ai-api-key').value.trim():'',
  }
}
async function applyAiConfig(close = true) {
  const next=readAiForm()
  const providerModels={...aiConfig.providerModels}
  const remember=$('#remember-key')
  if(dlg.inert)return
  const deleting=remember.dataset.saved&&!remember.checked
  if((next.enabled||remember.checked)&&!deleting&&(next.manualOpenCSG||next.useCustom&&!next.ollama)&&!next.apiKey&&!next.rememberKey)
    return notify('请先输入所选服务商的 API Key')
  if(deleting||remember.checked&&next.apiKey){
    dlg.inert=true
    const result=await desktop.credential(deleting?'delete':'write',deleting?{...next,apiKey:''}:next).catch(()=>null)
    dlg.inert=false
    if(!result?.ok||!result.found)return notify('Windows 凭据操作失败，设置未更新')
    if(!deleting){
      next.rememberKey=true
      next.apiKey=''
    }
    if(deleting&&!next.apiKey)next.enabled=false
  }
  if(providers[next.provider]||next.provider==='default')providerModels[next.provider]=next.model
  projectAsk.invalidate()
  aiConfig={...next,providerModels}
  saveAiConfig()
  updateAiButton()
  updateComposer()
  if (close) {
    closeDialog()
    notify(deleting?'已删除此接口的 Windows 凭据':isAiReady() ? 'AI 已启用 · ' + activeModelName() : '已保存 AI 设置')
  }
}
async function testAiConnection() {
  const config=readAiForm()
  const box = $('#ai-test-status')
  const current=()=>box?.isConnected&&JSON.stringify(config)===JSON.stringify(readAiForm())
  if((config.manualOpenCSG||config.useCustom&&!config.ollama)&&!config.apiKey&&!config.rememberKey){
    box.textContent='请先输入所选服务商的 API Key'
    return
  }
  box.textContent = '正在测试连接 ' + (config.model||aiServer.defaultModel) + '…'
  try {
    const resp = await aiRequest('/api/ai/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiConfig: config }),
    })
    const res = await resp.json()
    if (!resp.ok || !res.ok) throw new Error(res.error || '连接失败')
    aiStats.calls++
    aiStats.totalTokens += res.usage?.total_tokens || 0
    if (current()) {
      box.innerHTML =
        '<span class="green">连接成功</span> · ' +
        esc(res.model) +
        ' · ' +
        (res.latencyMs / 1000).toFixed(2) +
        's · ' +
        (res.usage?.total_tokens || 0) +
        ' tokens'
    }
  } catch (err) {
    if (current()) {
      box.innerHTML =
        '<span class="red">连接失败：</span>' +
        esc(/返回 401/.test(err.message)
          ? (config.provider==='default'?'OpenCSG 验证失败。请在密钥来源中选择手动输入，使用已启用的 gw-sk- 网关密钥。':'请确认密钥有效且属于所选服务商。')
          : err instanceof Error ? err.message : '未知错误')
    }
  }
}
async function runAiImpact() {
  if (!v.id || !v.proposal) return
  const seq = ++impactReqSeq
  impactState = { loading: true, error: '', data: null, mode: 'loading' }
  draw()
  try {
    const resp = await aiRequest('/api/ai/impact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectName: project().name,
        limits: contextForSelection().limits,
        target: { id: v.id, ...cards()[v.id] },
        proposal: v.proposal,
        cards: Object.entries(cards()).map(([id, c]) => ({
          id,
          topic: topics[c.c],
          type: c.type,
          title: c.title,
          summary: c.summary,
        })),
        edges: project().edges,
        apiConfig: getApiPayload(),
      }),
    })
    const res = await resp.json()
    if (seq !== impactReqSeq || v.detail !== 'impact') return
    if (!resp.ok || !res.ok) throw new Error(res.error || 'AI 推演失败')
    aiStats.calls++
    aiStats.totalTokens += res.usage?.total_tokens || 0
    impactState = {
      loading: false,
      error: '',
      data: {
        ...res.result,
        model: res.model,
        latencyMs: res.latencyMs,
        usage: res.usage,
      },
      mode: 'live',
    }
    draw()
  } catch (err) {
    if (seq !== impactReqSeq || v.detail !== 'impact') return
    impactState = {
      loading: false,
      error: err instanceof Error ? err.message : 'AI 调用失败',
      data: null,
      mode: 'fallback',
    }
    draw()
  }
}
function impactRows() {
  if (impactState.mode === 'live' && impactState.data) {
    const d = impactState.data
    return [
      ...(d.direct || []).map((item) => ({ ...item, level: 0 })),
      ...(d.indirect || []).map((item) => ({ ...item, level: 1 })),
      ...(d.stable || []).map((item) => ({ ...item, level: 2 })),
    ]
  }
  return assess(v.id, v.proposal).flatMap((list, level) =>
    list.map((item) => ({ ...item, level })),
  )
}
function impactContents() {
  if (impactState.loading) {
    return (
      '<div class="delta">' +
      esc(cards()[v.id].title) +
      ' → <b>' +
      esc(v.proposal.title) +
      '</b></div>' +
      '<div class="ai-loading"><span class="ai-dot on pulse"></span><span>正在调用 <b>' +
      esc(activeModelName()) +
      '</b> 推演连锁影响与红线冲突…</span></div>' +
      '<div class="row confirm">' +
      btn('useLocalImpact', '改用本地规则') +
      btn('discard', '取消') +
      '</div>'
    )
  }
  const rows = impactRows()
  const chosen = rows.find((item) => item.key === v.selectedImpact) || rows[0]
  const live = impactState.mode === 'live' && impactState.data
  const statusPill = live
    ? '<div class="ai-meta-pill">AI 推演 · ' +
      esc(live.model) +
      ' · ' +
      (live.latencyMs / 1000).toFixed(1) +
      's · ' +
      (live.usage?.total_tokens || 0) +
      ' tokens</div>'
    : '<div class="row"><span class="dim">' +
      (impactState.mode === 'fallback'
        ? 'AI 调用失败，已回退本地规则'
        : '本地规则推演，尚未修改原卡') +
      '</span>' +
      btn('aiConfig', '配置 AI', 'green push') +
      '</div>' +
      (impactState.error
        ? '<div class="red" style="font-size:0.86em">' +
          esc(impactState.error) +
          '</div>'
        : '')
  const summaryBox = live
    ? '<div class="ai-summary-box"><b>AI 总评：</b>' +
      esc(live.summary) +
      '</div>'
    : ''
  const redlineBox =
    live && live.redlineAlerts?.length
      ? '<div class="ai-redline-alert"><b>红线预警：</b>' +
        live.redlineAlerts.map((a) => '<p>' + esc(a) + '</p>').join('') +
        '</div>'
      : ''
  return (
    '<div class="delta">' +
    esc(cards()[v.id].title) +
    ' → <b>' +
    esc(v.proposal.title) +
    '</b></div>' +
    statusPill +
    summaryBox +
    redlineBox +
    (chosen
      ? '<div class="explain tone' +
        chosen.level +
        '"><b>' +
        levels[chosen.level] +
        ' · ' +
        esc(cards()[chosen.key].title) +
        '</b><p>' +
        esc(chosen.reason) +
        '</p>' +
        (chosen.suggestion
          ? '<p class="ai-suggestion">建议调整：' + esc(chosen.suggestion) + '</p>'
          : '') +
        '</div>'
      : '<p>暂未找到可判断的关联。</p>') +
    '<div class="impact-list">' +
    rows
      .map((item) =>
        btn(
          'impact:' + item.key,
          esc(cards()[item.key].title),
          'tone' + item.level + (chosen === item ? ' inspected' : ''),
        ),
      )
      .join('') +
    '</div>' +
    '<div class="row confirm">' +
    (isAiReady() ? btn('retryImpact', '重新推演', 'outline') : '') +
    btn('modify', '再改改') +
    btn('discard', '取消') +
    btn('adopt', '确认修改', 'solid push') +
    '</div>'
  )
}
function inspectImpact(key) {
  v.selectedImpact = key
  const keep = source.scrollTop
  draw()
  source.scrollTop = keep
  for (const n of layout) n.el.classList.toggle('inspected', n.id === key)
  save()
}
function previewChange() {
  const title = $('#tm-hypothesis').value.trim(),
    summary = $('#tm-assumption').value.trim()
  const proposal = { ...v.proposal, title, summary }
  if (!title || JSON.stringify(proposal) === JSON.stringify(cards()[v.id])) {
    $('#trial-error').textContent = title
      ? '请先调整标题或摘要'
      : '请先填写标题'
    return
  }
  impactReqSeq++
  impactState = { loading: false, error: '', data: null, mode: 'local' }
  openInline('impact', proposal)
  if (isAiReady()) runAiImpact()
}
function showInline() {
  const impact = v.detail === 'impact'
  source.className = 'detail-drawer inplace' + (mobile ? ' sheet' : '')
  const title = { trace: '回溯过去', trial: '试改想法', impact: '推演未来' }[
    v.detail
  ]
  const header =
    '<div class="headline">' +
    ico(v.detail === 'trace' ? 'undo' : 'edit') +
    '<b>' +
    title +
    '</b><span class="push"></span>' +
    ib('discard', 'close', '返回卡片详情') +
    '</div>'
  let body
  if (v.detail === 'trace') body = traceCard()
  else if (impact) body = impactContents()
  else
    body =
      field(
        '试改标题',
        '<input id="tm-hypothesis" maxlength="40" value="' +
          esc(v.proposal.title) +
          '">',
      ) +
      field(
        '摘要',
        '<textarea rows="3" maxlength="600" id="tm-assumption">' +
          esc(v.proposal.summary) +
          '</textarea>',
      ) +
      '<div id="trial-error" class="red" role="alert"></div>' +
      end('preview', '在画布上看影响', btn('discard', '取消'))
  source.innerHTML = header + body
  source.scrollTop = v.scroll || 0
}
source.addEventListener('input', () => {
  if (v.detail === 'trial') {
    v.proposal.title = $('#tm-hypothesis').value
    v.proposal.summary = $('#tm-assumption').value
  }
})
const defaultLimits = [
  ['所有操作都能撤回', '保留原始对话与出处', '界面简洁，照顾不同年龄的用户'],
  ['小票原图不得外传'],
  ['拍照前遮挡会员号'],
]
const composer = $('#composer'),
  branchText = $('#branch-text')
const drafts = new Map()
function contextForSelection() {
  const items = v.picked.map((id) => {
    if (cards()[id]) {
      const { title, summary, c } = cards()[id]
      return { id, c, title, summary }
    }
    const c = Number(id.slice(1))
    return { id, c, title: topics[c], summary: '主题名称' }
  })
  const limits = (project().limits || defaultLimits[v.p] || []).filter(Boolean)
  return { items, limits }
}
function updateComposer() {
  v.picked = (v.picked || [v.id]).filter(
    (k) => cards()[k] || isTopic(k,topics),
  )
  const { items, limits } = contextForSelection()
  const key = v.p + ':' + v.picked.join(',')
  if (branchText.dataset.key !== key) {
    if (branchText.dataset.key)
      drafts.set(branchText.dataset.key, branchText.value)
    branchText.value = drafts.get(key) || ''
    branchText.dataset.key = key
  }
  composer.hidden = !!v.detail
  $('.tools').hidden = !!v.detail
  for (const name of ['multi', 'box'])
    $('[data-a=' + name + ']').setAttribute('aria-pressed', String(!!v[name]))
  area.classList.toggle('boxing', !!v.box)
  const count = items.length
  const globalAiMode = !count && isAiReady()
  const label = $('[data-a=memory]')
  label.innerHTML =
    ico('chat') +
    (count
      ? '当前 AI 记忆 · ' + count + ' 个气泡 + ' + limits.length + ' 条红线'
      : globalAiMode
        ? '全局 AI 视野 · 全部 ' +
          Object.keys(cards()).length +
          ' 条线索 + ' +
          limits.length +
          ' 条红线'
        : '选择气泡 · 查看记忆范围') +
    ico('down')
  label.setAttribute('aria-expanded', String(!!v.memory))
  $('[data-a=clearPick]').hidden = !count
  $('[data-a=merge]').hidden = count !== 2
  const branchBtn = $('[data-a=branch]')
  branchBtn.disabled = aiBusy || (!count && !isAiReady())
  branchBtn.textContent = aiBusy
    ? globalAiMode
      ? '分析全局…'
      : '思考中…'
    : globalAiMode
      ? '融入全局'
      : '续写'
  branchText.disabled = aiBusy || (!count && !isAiReady())
  branchText.placeholder = globalAiMode
    ? '输入新想法、新要求或对话，AI 自动归类并分析全局影响'
    : count
      ? isAiReady()
        ? '沿所选思路续写，AI 将结合红线生成'
        : '沿所选思路续写，生成本地分支'
      : '点选卡片，或按住 Ctrl 多选（开启 AI 可直接全局输入）'
  $('#memory-list').hidden = !v.memory
  if (v.memory) {
    $('#memory-list').innerHTML =
      '<p class="dim">' +
      (globalAiMode
        ? '全局 AI 模式：未圈选气泡，AI 将读取全部 ' +
          Object.keys(cards()).length +
          ' 条线索与下方红线，自动归类、连线并分析全局影响。'
        : isAiReady()
          ? '已接入真实 AI（' +
            esc(activeModelName()) +
            '）· 将结合所选气泡与红线生成。'
          : '本地预演 · 未调用模型。只取所选标题和摘要，主题仅取名称。') +
      '</p>' +
      items
        .map(
          (item) =>
            '<div class="memory-item">' +
            ib('unpick:' + item.id, 'close', '移出记忆') +
            '<b>' +
            esc(item.title) +
            '</b><p>' +
            esc(item.summary) +
            '</p></div>',
        )
        .join('') +
      '<h4>项目红线</h4>' +
      [...new Set([...(defaultLimits[v.p] || []), ...(project().limits || []).filter(Boolean)])]
        .map(
          (t, i) =>
            '<label class="rule-check"><input type="checkbox" data-limit="' +
            i +
            '" data-limit-text="' +
            esc(t) +
            '" ' +
            (limits.includes(t) ? 'checked' : '') +
            '>' +
            esc(t) +
            '</label>',
        )
        .join('') +
      '<div class="row limit-add-row"><input id="new-limit-input" maxlength="40" placeholder="添加自定义项目红线"><button type="button" class="outline" data-a="addLimit">添加</button></div>'
  }
}
$('#memory-list').addEventListener('change', (e) => {
  const text = e.target.dataset.limitText
  if (text === undefined) return
  commit('调整项目红线', () => {
    const limits = (project().limits ??= [...(defaultLimits[v.p] || [])])
    const idx = limits.indexOf(text)
    if (e.target.checked && idx < 0) limits.push(text)
    else if (!e.target.checked && idx >= 0) limits.splice(idx, 1)
  })
})
$('#memory-list').addEventListener('keydown', (e) => {
  if (e.target.id === 'new-limit-input' && e.key === 'Enter' && !e.isComposing) {
    e.preventDefault()
    act('addLimit')
  }
})
function showSelection(ids = v.picked) {
  for (const n of layout) {
    const selected = ids.includes(n.id) && !v.detail
    n.el.classList.toggle('picked-node', selected)
    n.el.setAttribute('aria-pressed', String(selected))
  }
}
function togglePick(id) {
  if (!id || id === 'hub') return
  const ids = new Set(v.picked)
  if (ids.has(id)) ids.delete(id)
  else ids.add(id)
  go({ picked: [...ids], memory: false })
}
function moveBox(x, y) {
  const r = area.getBoundingClientRect(),
    left = Math.min(x, drag.x) - r.left,
    top = Math.min(y, drag.y) - r.top
  const w = Math.abs(x - drag.x),
    h = Math.abs(y - drag.y),
    box = $('#selection-box')
  box.hidden = false
  Object.assign(box.style, {
    left: left + 'px',
    top: top + 'px',
    width: w + 'px',
    height: h + 'px',
  })
  drag.selected = layout
    .filter((n) => {
      if (n.item.kind !== 'topic' && n.item.kind !== 'card') return false
      const sx = stageTx + n.x * stageScale,
        sy = stageTy + n.y * stageScale
      return sx >= left && sx <= left + w && sy >= top && sy <= top + h
    })
    .map((n) => n.id)
  showSelection(drag.selected)
}
branchText.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.isComposing) {
    e.preventDefault()
    grow(false)
  }
})
async function growGlobal() {
  if (aiBusy) return
  const text = branchText.value.trim()
  if (!text) {
    branchText.focus()
    notify('请写下要融入全局的想法或要求')
    return
  }
  const { limits } = contextForSelection()
  aiBusy = true
  updateComposer()
  try {
    const resp = await aiRequest('/api/ai/global', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectName: project().name,
        topics,
        limits,
        cards: Object.entries(cards()).map(([id, c]) => ({
          id,
          topic: topics[c.c],
          type: c.type,
          title: c.title,
          summary: c.summary,
        })),
        edges: project().edges,
        input: text,
        apiConfig: getApiPayload(),
      }),
    })
    const res = await resp.json()
    if (!resp.ok || !res.ok) throw new Error(res.error || 'AI 全局分析失败')
    aiStats.calls++
    aiStats.totalTokens += res.usage?.total_tokens || 0
    const r = res.result
    const id = 'n' + Date.now()
    commit('AI 全局融入', () => {
      const p = project(),
        k = p.chats.length
      p.chats.push(['AI 全局对话', text])
      const card = idea(
        r.newCard.topicIndex,
        r.newCard.type,
        r.newCard.title,
        r.newCard.summary,
        [[k, 0]],
      )
      card.globalImpact = {
        model: res.model,
        latencyMs: res.latencyMs,
        usage: res.usage,
        reply: r.reply,
        redlineAlerts: r.redlineAlerts,
        affectedCards: r.affectedCards,
        newRedline: r.newRedline,
      }
      p.cards[id] = card
      for (const link of r.links || []) {
        if (p.cards[link.targetId]) {
          p.edges.push([id, link.targetId, link.relation || '相关'])
        }
      }
      if (r.newRedline) {
        const curLimits = (p.limits ??= [...(defaultLimits[v.p] || [])])
        if (!curLimits.includes(r.newRedline)) curLimits.push(r.newRedline)
      }
      branchText.value = ''
      drafts.delete(branchText.dataset.key)
      v = { ...keepCanvas(v.p, 'canvas'), id, picked: [id], z: v.z,x:v.x,y:v.y,folded:(v.folded||[]).filter(i=>i!==cards()[id].c) }
    })
  } catch (err) {
    notify('AI 全局分析失败：' + (err instanceof Error ? err.message : '请重试'))
  } finally {
    aiBusy = false
    updateComposer()
  }
}
async function grow(merge) {
  if (aiBusy) return
  const { items, limits } = contextForSelection()
  if (!merge && !items.length && isAiReady()) return growGlobal()
  const text = branchText.value.trim()
  if (!items.length || (merge && items.length !== 2)) return
  if (!merge && !text) {
    branchText.focus()
    notify('请写下要继续的想法')
    return
  }
  const id = 'n' + Date.now(),
    parents = items.map((o) => o.id)
  let title = merge
    ? '合并草稿 · ' + items.map((o) => o.title.slice(0, 7)).join(' + ')
    : text.slice(0, 16)
  let summary = merge
    ? items
        .map((o) => o.title + '（' + o.summary.slice(0, 62) + '）')
        .join('；') + (text ? '。' + text : '')
    : text
  let cardType = merge ? '草稿' : '想法'
  let aiMeta = null

  if (isAiReady()) {
    aiBusy = true
    const btnEl = $('[data-a=' + (merge ? 'merge' : 'branch') + ']')
    const oldText = btnEl?.textContent
    if (btnEl) {
      btnEl.disabled = true
      btnEl.textContent = '思考中…'
    }
    try {
      const resp = await aiRequest('/api/ai/branch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectName: project().name,
          merge,
          items,
          limits,
          instruction: text,
          apiConfig: getApiPayload(),
        }),
      })
      const res = await resp.json()
      if (!resp.ok || !res.ok) throw new Error(res.error || 'AI 生成失败')
      aiStats.calls++
      aiStats.totalTokens += res.usage?.total_tokens || 0
      title = res.result.title || title
      summary = res.result.summary || summary
      cardType = res.result.type || cardType
      aiMeta = {
        mode: 'live',
        model: res.model,
        usage: res.usage,
        conflictNote: res.result.conflictNote,
      }
    } catch (err) {
      notify('AI 调用失败，已生成本地草稿：' + (err instanceof Error ? err.message : ''))
    } finally {
      aiBusy = false
      if (btnEl) {
        btnEl.disabled = false
        btnEl.textContent = oldText
      }
    }
  }

  commit(merge ? '合并两条思路' : '续写分支', () => {
    const p = project(),
      k = p.chats.length
    p.chats.push([
      merge ? '合并思路' : '续写思路',
      text || '合并「' + items[0].title + '」与「' + items[1].title + '」',
    ])
    const card = idea(items[0].c, cardType, title, summary, [[k, 0]])
    card.context = { items, limits, ...(aiMeta || {}) }
    p.cards[id] = card
    for (const parent of parents)
      p.edges.push([parent, id, merge ? '合并为' : '续写'])
    branchText.value = ''
    v = { ...keepCanvas(v.p, 'canvas'), id, picked: [id], z:v.z,x:v.x,y:v.y,folded:(v.folded||[]).filter(i=>i!==cards()[id].c) }
  })
}
// INLINE_CONTROLS
const projectAsk=installQuestions({
  $,esc,project,act,selected:()=>v.id,
  model:()=>isAiReady()?activeModelName():'',
  async ask(question,evidence,history){
    if(!isAiReady()) throw Error('模型不可用')
    const response=await aiRequest('/api/ai/ask',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({question,evidence,history,apiConfig:getApiPayload()}),
    })
    return response.json()
  },
})
try {
  restore()
  // A new desktop window starts on the overview. Reloads keep the current workspace.
  if(desktop&&!sessionStorage.getItem('tm-window-started')){
    sessionStorage.setItem('tm-window-started','1')
    v.screen='hub'
  }
  draw()
  refreshAiStatus()
} catch (error) {
  root.textContent='本地工作区读取异常，已停止写入。请保留数据文件并检查备份。'+(desktop?'退出后可运行发行目录内的「离线恢复.cmd」。':'')
  throw error
}
let lastWidth = root.clientWidth,
  lastHeight = root.clientHeight
new ResizeObserver(() => {
  const w = root.clientWidth,
    h = root.clientHeight
  if (w === lastWidth && h === lastHeight) return
  lastWidth = w
  lastHeight = h
  draw(false)
}).observe(root)



function openRecall(){
  const owner=project()
  modal('recall','按任务找记忆',
    '<p class="dim">仅搜索「'+esc(owner.name)+'」的卡片及直接关联。待复核和历史内容仅供参考。</p>'+
    '<form id="recall-form" class="row"><input id="recall-task" aria-label="当前任务" placeholder="例如，继续优化画布" maxlength="500" required>'+
    '<button type="submit" class="solid">离线查找</button></form>'+
    '<p class="dim" id="recall-status" role="status"></p><div id="recall-results"></div>','agent-panel')
  const task=$('#recall-task'),status=$('#recall-status'),results=$('#recall-results')
  let rev=0
  const current=n=>task.isConnected&&n===rev&&owner===project()
  task.oninput=()=>{rev++;results.replaceChildren();status.textContent=''}
  const labels={redline:'已锁定',history:'历史',pending:'待确认',review:'待复核',consensus:'有效'}
  function row(c){
    const tag=[labels[c.bucket],c.state,c.topic].filter(Boolean)
    const why=c.reason|| (c.via?'关联 · '+c.via.relation+' · '+(owner.cards[c.via.from]?.title||''):c.matched?.join('、'))
    return '<article class="recall-item"><div class="dim">'+esc([...new Set(tag)].join(' · '))+'</div>'+
      '<button type="button" class="green" data-recall="'+esc(c.id)+'">'+esc(c.title)+'</button>'+
      '<p>'+esc(c.summary)+'</p>'+(why?'<small>'+esc(why)+'</small>':'')+
      (c.reason?'<small>点击标题查看卡片与出处</small>':c.evidence?.length?'<details><summary>查看原话摘录 · '+c.evidence.length+'</summary>'+
        c.evidence.map(x=>'<small>'+esc(x.session)+' · 第 '+x.line+' 条 '+esc(x.meta)+'</small><p>'+esc(x.quote)+(x.truncated?'…':'')+'</p>').join('')+'</details>':
        '<small> · 暂无可用原话</small>')+'</article>'
  }
  results.addEventListener('click',e=>{
    const b=e.target.closest('[data-recall]')
    if(!b||owner!==project()||!Object.hasOwn(owner.cards,b.dataset.recall))return
    closeDialog()
    go({screen:'canvas',multi:false,box:false},false)
    focus(b.dataset.recall)
  })
  task.form.onsubmit=async event=>{
    event.preventDefault()
    const n=++rev,query=task.value.trim()
    results.replaceChildren()
    if(!query){status.textContent='请输入任务。';return}
    status.textContent='正在查找…'
    try{
      const data=await desktop.recall(owner.id||owner.name,query)
      if(!current(n))return
      if(data.overflow){status.textContent=data.overflow;return}
      if(data.error||data.project!==owner.name||data.projectId!==owner.id){status.textContent=data.error||'项目已变化，请刷新后重试。';return}
      const {matches,constraints,goals,progress,total}=data
      status.textContent=total?'找到 '+total+' 条，显示 '+matches.length+' 条。点标题回到画布。':'没有匹配的卡片。可换关键词，或在原文中搜索。'
      const warnings=[data.warning,data.limitWarning,data.coverage?.advice].filter(Boolean)
      const extra=(data.supplements||[]).map(c=>({...c,evidence:[]}))
      const jump=id=>Object.hasOwn(owner.cards,id)?'<button type="button" class="outline" data-recall="'+esc(id)+'">'+esc(owner.cards[id].title)+'</button>':''
      results.innerHTML=(data.projectLimits?.length?'<h4>项目红线</h4>'+data.projectLimits.map(s=>'<p>'+esc(s)+'</p>').join(''):'')+
        warnings.map(s=>'<p class="dim">'+esc(s)+'</p>').join('')+
        (extra.length?'<h4>自动补读</h4>'+extra.map(row).join(''):'')+
        (data.coverage?.remaining?.length?'<h4>仍需核对</h4>'+data.coverage.remaining.map(jump).join(''):'')+
        (data.lexicalAlternatives?.length?'<details><summary>关键词备选</summary>'+data.lexicalAlternatives.map(c=>jump(c.id)).join('')+'</details>':'')+
        (constraints.length?'<h4>有效约束与锁定项</h4>'+constraints.map(row).join(''):'')+
        (goals.length||progress.length?'<details><summary>项目目标与进度</summary>'+goals.map(row).join('')+
          progress.map(a=>'<p>'+esc(a.agent)+' · '+esc(a.task)+'</p>').join('')+'</details>':'')+
        (matches.length?'<h4>任务相关记忆</h4>':'')+'<div id="recall-options"></div><div id="recall-list">'+matches.map(row).join('')+'</div>'
      if(!isAiReady()||matches.length<2)return
      const candidates=matches.map(c=>({title:String(c.title||'').slice(0,100),summary:String(c.summary||'').slice(0,240)}))
      const options=$('#recall-options'),list=$('#recall-list')
      if(sensitiveLines([query,...candidates.flatMap(c=>[c.title,c.summary])]).length){
        options.textContent='可能含敏感信息，仅显示离线结果。'
        return
      }
      options.innerHTML='<details><summary>可选 · AI 排序</summary><p>仅发送任务和下列候选标题、摘要给 '+esc(activeModelName())+'。请先核对。</p>'+
        '<pre>'+esc([query,...candidates.map(c=>c.title+'\n'+c.summary)].join('\n\n'))+'</pre>'+
        '<button type="button" class="outline">发送并重新排序</button></details>'
      const send=options.querySelector('button')
      send.onclick=async()=>{
        if(!current(n)||!isAiReady())return
        send.disabled=true
        status.textContent='正在排序…'
        try{
          const res=await aiRequest('/api/ai/rank',{method:'POST',headers:{'Content-Type':'application/json'},
            body:JSON.stringify({task:query,candidates,apiConfig:getApiPayload()})})
          const out=await res.json()
          if(!current(n))return
          if(!out.ok)throw Error()
          list.innerHTML=out.order.map(i=>row(matches[i])).join('')
          status.textContent='已按 AI 建议排序。卡片内容和状态保持原样。'
          options.innerHTML='<button class="green" type="button">恢复离线顺序</button>'
          options.querySelector('button').onclick=()=>task.form.requestSubmit()
        }catch{
          if(current(n)){status.textContent='排序失败，已保留离线结果。';send.disabled=false}
        }
      }
    }catch{if(current(n))status.textContent='读取失败，请检查项目是否已保存。'}
  }
}

function normalizeWsPath(p) {
  return String(p || '').trim().replace(/\\/g, '/').replace(/\/+$/, '').replace(/^([a-z]):/i, (_, d) => d.toUpperCase() + ':')
}
async function openSyncWorkspacesModal() {
  const p = project()
  const syncCfg = defaultSyncConfig(p)
  const baseDirs = new Set()
  for (const a of Object.values(p.agents || {})) {
    const norm = normalizeWsPath(a?.workspacePath)
    if (norm && norm !== '未关联目录') baseDirs.add(norm)
  }
  if (p.agWorkspace) {
    const norm = normalizeWsPath(p.agWorkspace)
    if (norm && norm !== '未关联目录') baseDirs.add(norm)
  }
  const extraDirs = syncCfg.extraWorkspaces.map(normalizeWsPath).filter(Boolean)
  const allBoundKeys = new Set([...baseDirs, ...extraDirs].map((d) => d.toLowerCase()))

  const saveExtraDirs = (nextList, label) => {
    const dedup = []
    const seen = new Set()
    for (const raw of nextList) {
      const norm = normalizeWsPath(raw)
      if (!norm) continue
      const key = norm.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      dedup.push(norm)
    }
    commit(label, () => {
      const cur = project()
      cur.syncConfig = { ...defaultSyncConfig(cur), extraWorkspaces: dedup }
    })
    openSyncWorkspacesModal()
  }

  const baseHtml = baseDirs.size
    ? [...baseDirs]
        .map((d) => '<div class="sync-ws-row"><span class="sync-ws-path" title="' + esc(d) + '">' + esc(d) + '</span><span class="sync-ws-tag">Agent 默认</span></div>')
        .join('')
    : '<p class="dim">暂无 Agent 默认工作区，可在下方直接添加。</p>'

  const extraHtml = extraDirs.length
    ? extraDirs
        .map(
          (d, i) =>
            '<div class="sync-ws-row"><span class="sync-ws-path" title="' + esc(d) + '">' + esc(d) + '</span>' +
            '<button type="button" class="outline danger-btn sync-ws-del" data-idx="' + i + '">移除</button></div>',
        )
        .join('')
    : '<p class="dim">尚未添加额外监控目录。</p>'

  modal(
    'syncWorkspaces',
    '增量采集监控目录 · ' + p.name,
    '<p class="dim">仅监听下列目录及其<b>子目录</b>中的 Codex / Antigravity / WorkBuddy 对话，绝不反向扫描父目录或无关项目；自动采集固定纯本地过滤、不调用模型。</p>' +
      '<h4>Agent 默认工作区（自动覆盖子目录）</h4>' +
      '<div class="sync-ws-list">' + baseHtml + '</div>' +
      '<h4>额外监控目录（' + extraDirs.length + '）</h4>' +
      '<div class="sync-ws-list" id="sync-ws-extra">' + extraHtml + '</div>' +
      '<div class="sync-ws-add">' +
      '<input id="sync-ws-input" type="text" placeholder="输入目录路径，如 D:/Users/.../ocps盐城比赛">' +
      '<button type="button" class="solid" id="sync-ws-add">添加</button>' +
      (desktop?.pickDirectory ? '<button type="button" class="outline" id="sync-ws-pick">选择文件夹</button>' : '') +
      '</div>' +
      '<div class="sync-ws-interval">' +
      '<label for="sync-interval">自动同步间隔</label>' +
      '<select id="sync-interval">' +
      [
        [30, '每 30 秒'],
        [60, '每 1 分钟'],
        [180, '每 3 分钟'],
        [300, '每 5 分钟'],
      ]
        .map(([sec, lbl]) => '<option value="' + sec + '"' + (syncCfg.intervalSec === sec ? ' selected' : '') + '>' + lbl + '</option>')
        .join('') +
      '</select>' +
      '</div>' +
      '<h4>本机已发现的会话目录</h4>' +
      '<div id="sync-ws-discovered" class="sync-ws-list"><p class="dim">正在检测本机目录…</p></div>' +
      '<div class="chat-sticky-footer">' +
      btn('dismiss', '完成', 'outline') +
      '</div>',
    'agent-panel',
  )

  dlg.querySelectorAll('.sync-ws-del').forEach((el) => {
    el.onclick = () => {
      const idx = Number(el.dataset.idx)
      saveExtraDirs(extraDirs.filter((_, i) => i !== idx), '移除增量监控目录')
    }
  })
  const addInput = $('#sync-ws-input')
  const addBtn = $('#sync-ws-add')
  if (addBtn) {
    addBtn.onclick = () => {
      const val = normalizeWsPath(addInput?.value)
      if (!val) return notify('请先填写有效的目录路径')
      if (allBoundKeys.has(val.toLowerCase())) return notify('该目录已在监控列表中')
      saveExtraDirs([...extraDirs, val], '添加增量监控目录')
    }
  }
  const pickBtn = $('#sync-ws-pick')
  if (pickBtn && desktop?.pickDirectory) {
    pickBtn.onclick = async () => {
      try {
        const res = await desktop.pickDirectory()
        if (!res?.canceled && res?.path) {
          const norm = normalizeWsPath(res.path)
          if (allBoundKeys.has(norm.toLowerCase())) return notify('该目录已在监控列表中')
          saveExtraDirs([...extraDirs, norm], '添加增量监控目录')
        }
      } catch (err) {
        notify(err?.message || '打开文件夹选择失败')
      }
    }
  }
  const intervalSel = $('#sync-interval')
  if (intervalSel) {
    intervalSel.onchange = () => {
      const sec = Math.max(30, Number(intervalSel.value) || 60)
      commit('调整增量同步周期', () => {
        const cur = project()
        cur.syncConfig = { ...defaultSyncConfig(cur), intervalSec: sec }
      })
      notify('已更新自动同步周期为 ' + sec + ' 秒')
    }
  }

  // Asynchronously discover local Codex, Antigravity & WorkBuddy directories without blocking the modal
  const discEl = $('#sync-ws-discovered')
  if (!discEl || (!desktop?.codex && !desktop?.antigravity && !desktop?.workbuddy)) {
    if (discEl) discEl.innerHTML = '<p class="dim">当前模式不支持自动扫描本机目录。</p>'
    return
  }
  try {
    const found = new Map()
    const merge = (items, label) => {
      for (const g of items || []) {
        const norm = normalizeWsPath(g?.location)
        if (!norm || norm === '未关联目录') continue
        const key = norm.toLowerCase()
        if (allBoundKeys.has(key)) continue
        if (!found.has(key)) found.set(key, { path: norm, tags: [], count: 0 })
        const slot = found.get(key)
        slot.tags.push(label + ' ' + (g.sessions?.length || 0))
        slot.count += g.sessions?.length || 0
      }
    }
    const customWithSessions = (cachedCustomAgents || []).filter((a) => a.sessionsDir && desktop?.customSessions)
    const [cxRes, agRes, wbRes, ...customRes] = await Promise.all([
      desktop.codex?.().catch(() => null),
      desktop.antigravity?.().catch(() => null),
      desktop.workbuddy?.().catch(() => null),
      ...customWithSessions.map((a) => desktop.customSessions(a.id).catch(() => null)),
    ])
    if (cxRes?.items) merge(cxRes.items, 'Codex')
    if (agRes?.items) merge(agRes.items, 'Antigravity')
    if (wbRes?.items) merge(wbRes.items, 'WorkBuddy')
    customWithSessions.forEach((a, idx) => {
      if (customRes[idx]?.items) merge(customRes[idx].items, a.name)
    })
    if (!discEl.isConnected) return
    const list = [...found.values()].sort((a, b) => b.count - a.count)
    if (!list.length) {
      discEl.innerHTML = '<p class="dim">没有其他未绑定的本机会话目录。</p>'
      return
    }
    discEl.innerHTML = list
      .map(
        (item, i) =>
          '<div class="sync-ws-row">' +
          '<div class="sync-ws-path" title="' + esc(item.path) + '">' + esc(item.path) + '<br><small class="dim">' + esc(item.tags.join(' · ')) + ' 段会话</small></div>' +
          '<button type="button" class="outline sync-ws-bind" data-idx="' + i + '">＋ 绑定</button>' +
          '</div>',
      )
      .join('')
    discEl.querySelectorAll('.sync-ws-bind').forEach((el) => {
      el.onclick = () => {
        const item = list[Number(el.dataset.idx)]
        if (!item) return
        saveExtraDirs([...extraDirs, item.path], '绑定已发现的监控目录')
      }
    })
  } catch {
    if (discEl.isConnected) discEl.innerHTML = '<p class="dim">暂无可展示的本机会话目录。</p>'
  }
}
function openDiscoverBranches() {
  const p = project()
  const result = discoverBranches(p)
  const proposed=new Map()
  for(const [i,pr] of result.proposals.entries()){
    if(!proposed.has(pr.suggestedBranch)) proposed.set(pr.suggestedBranch,[])
    proposed.get(pr.suggestedBranch).push([i,pr])
  }
  const topicsHtml = result.topics
    .map((t) => {
      const subs = t.subBranches
        .map((b) => {
          const bp = b.progress
          const bs = b.sources
          const srcLabel = [
            bs.origins.join(' / '),
            bs.sessions.length ? bs.sessions.length + ' 段对话' : '',
            bs.refCount ? bs.refCount + ' 处原话' : '',
          ].filter(Boolean).join(' · ')
          return '<div class="branch-preview-row">' +
            '<b>' + esc(b.name) + '</b>' +
            '<span class="branch-pct">' + bp.percent + '%</span>' +
            '<small>' + bp.total + ' 卡 · 完成 ' + bp.done + ' · 已确认 ' + bp.confirmed + ' · 待确认 ' + bp.pending + (bp.locked ? ' · 锁定 ' + bp.locked : '') + (srcLabel ? ' ｜ ' + esc(srcLabel) : '') + '</small>' +
            '</div>'
        })
        .join('')
      return '<div class="branch-topic-group"><h4>' + esc(t.topicName) + ' <small class="dim">(' + t.progress.percent + '% · ' + t.progress.total + ' 卡)</small></h4>' + (subs || '<p class="dim">暂无卡片</p>') + '</div>'
    })
    .join('')

  const propHtml = [...proposed].map(([name,rows])=>
    '<details><summary>'+esc(name)+' · '+rows.length+' 条</summary>'+
    rows.map(([i,pr])=>'<label class="recall-item branch-prop-row"><input type="checkbox" class="branch-prop-cb" value="'+i+'">'+
      '<span><b>'+esc(pr.cardTitle)+'</b><br><small class="dim">'+esc(pr.reason)+'</small></span></label>').join('')+'</details>'
  ).join('') || '<p class="dim">暂无新的归类建议。</p>'

  modal(
    'discoverBranches',
    '跨对话发现子分支 · ' + p.name,
    '<p class="dim">本地确定性分析（不调用外部模型），共识别 <b>' + result.totalBranches + '</b> 个子分支、<b>' + result.totalCards + '</b> 张记忆卡片。保留全部多来源引用与锁定状态。</p>' +
      '<details><summary>查看各板块的归类统计</summary><div class="branch-preview-topics">' + topicsHtml + '</div></details>' +
      '<h4>按分支查看建议</h4><p class="dim">画布已自动分组。这里只在勾选应用后更改卡片归属。</p>' +
      '<div id="branch-prop-list">' + propHtml + '</div>' +
      '<div class="chat-sticky-footer">' +
      (result.proposals.length ? '<button type="button" class="solid" id="branch-apply">应用所选分支</button>' : '') +
      btn('dismiss', '关闭', 'outline') +
      '</div>',
    'agent-panel',
  )
  const applyBtn = $('#branch-apply')
  if (applyBtn) {
    applyBtn.onclick = () => {
      const checked = [...dlg.querySelectorAll('.branch-prop-cb:checked')].map((el) => result.proposals[+el.value]).filter(Boolean)
      if (!checked.length) return notify('请先勾选至少一条分支归类建议')
      const appliedRes = applyBranchProposals(project(), checked)
      if (!appliedRes.applied) {
        closeDialog()
        return notify('所选卡片已在对应子分支中')
      }
      commit('应用跨对话子分支归类', () => {
        project().cards = appliedRes.cards
      })
      closeDialog()
      notify('已归类 ' + appliedRes.applied + ' 张卡片到对应子分支（可撤销）')
    }
  }
}
function openDeepReview(canvas=false){
  const p=project(),names=[...topics]
  const freshBatch=reviewBatch(p,names)
  const recheck=canvas&&!freshBatch.pending&&Object.keys(p.reviewed||{}).length>0
  const batch=recheck?reviewBatch({...p,reviewed:{}},names):freshBatch
  const {cards:rows,ids,pending}=batch
  const changed=rows.filter(c=>c.changed).length
  const refCount=rows.length-changed
  const sensitive=sensitiveLines(rows.flatMap(c=>[c.title,c.summary,c.topic,c.type])).length
  const canSend=isAiReady()&&!sensitive
  const hasReviewed=Object.keys(p.reviewed||{}).length>0

  modal('deepReview',(canvas?'一键整理':'深度整理')+' · '+p.name,
    '<div class="deep-shell">'+
      (pending
        ? '<section class="deep-panel-card">'+
            '<div class="deep-metrics">'+
              '<span class="deep-metric"><b>'+pending+'</b> '+(recheck?'张可重检':'张有变化')+'</span>'+
              '<span class="deep-metric">本批 <b>'+changed+'</b> 张'+(refCount?' + '+refCount+' 参考':'')+'</span>'+
              '<span class="deep-metric is-mode">'+(canSend?esc(activeModelName()):p.localOnly?'仅本地模式':sensitive?'含敏感词 · 仅本地':'未配模型 · 仅本地')+'</span>'+
            '</div>'+
            '<details id="deep-preview" class="deep-preview">'+
              '<summary>核对本批卡片字段（不含会话原话）</summary>'+
              '<div class="deep-preview-list">'+
                rows.map((c,i)=>'<div class="deep-preview-row"><small>'+(i+1)+' · '+esc([c.changed?'变化':'参考',c.topic,c.type,c.state,c.locked?'已锁定':''].filter(Boolean).join(' · '))+'</small><b>'+esc(c.title)+'</b><p>'+esc(c.summary)+'</p></div>').join('')+
              '</div>'+
            '</details>'+
            (canSend
              ? '<button type="button" class="solid deep-ai-btn" id="deep-ai">用 AI 整理本批卡片</button>'
              : (!p.localOnly&&!sensitive?btn('aiConfig','配置 AI 模型','outline deep-ai-btn'):''))+
          '</section>'+
          '<section class="deep-panel-card deep-results-card">'+
            '<div class="deep-toolbar">'+
              '<span role="status" id="deep-status" class="deep-status-text"></span>'+
              '<button type="button" class="outline deep-select-btn" id="deep-select-all" hidden>一键全选</button>'+
            '</div>'+
            '<div id="deep-items" class="deep-items-list"></div>'+
          '</section>'+
          '<div class="deep-footer">'+
            '<button type="button" id="deep-apply" class="solid deep-apply-btn">完成本批检查（不改动）</button>'+
            '<div class="deep-footer-sub">'+
              (hasReviewed?'<button type="button" class="outline" id="deep-reset">重置进度</button>':'')+
              btn('dismiss','关闭','outline')+
            '</div>'+
          '</div>'
        : '<section class="deep-panel-card"><p class="dim">当前没有新增或修改的卡片，画布已整理完毕。</p>'+
          (hasReviewed?'<button type="button" class="outline" id="deep-reset">重置检查进度</button>':'')+
          '</section>')+
    '</div>','agent-panel')

  const reset=$('#deep-reset')
  const fresh=async el=>{
    if(desktop?.checkSync&&(await desktop.checkSync()).changed){
      if(el.isConnected){closeDialog();await checkExternalSync();notify('项目已更新，请重新核对。')}
      return false
    }
    return el.isConnected&&p===project()
  }
  if(reset)reset.onclick=async()=>{if(await fresh(reset))commit('重置检查进度',()=>{p.reviewed={}})}
  if(!pending)return

  const send=$('#deep-ai'),status=$('#deep-status'),items=$('#deep-items'),apply=$('#deep-apply'),selectAllBtn=$('#deep-select-all')
  let proposals=[]

  function actionTone(action){
    if(action==='归类')return 'move'
    if(action==='冲突')return 'conflict'
    if(action==='重复'||action==='替代'||action==='归档')return 'archive'
    return 'link'
  }
  function updateSelectionUI(){
    const boxes=[...items.querySelectorAll('input[type="checkbox"]')]
    const checkedCount=boxes.filter(b=>b.checked).length
    apply.textContent=checkedCount?'应用所选 '+checkedCount+' 条建议':'完成本批检查（不改动）'
    if(selectAllBtn){
      selectAllBtn.hidden=boxes.length===0
      selectAllBtn.textContent=checkedCount>0&&checkedCount===boxes.length?'取消全选':'一键全选'
    }
  }
  function canCoexist(chosen,candidate){
    const archived=new Set()
    for(const s of chosen){
      if(['重复','替代','归档'].includes(s.action))archived.add(s.from)
    }
    const candArchive=['重复','替代','归档'].includes(candidate.action)
    if(candArchive){
      if(archived.has(candidate.from))return false
      if(chosen.some(s=>s.to===candidate.from||(s.action==='归类'&&s.from===candidate.from)))return false
    }
    if(archived.has(candidate.to))return false
    if(candidate.action==='归类'&&archived.has(candidate.from))return false
    return true
  }
  if(selectAllBtn){
    selectAllBtn.onclick=()=>{
      const boxes=[...items.querySelectorAll('input[type="checkbox"]')]
      if(!boxes.length)return
      const allChecked=boxes.every(b=>b.checked)
      if(allChecked){
        boxes.forEach(b=>{b.checked=false})
        updateSelectionUI()
        return
      }
      const chosen=[]
      let skipped=0
      for(const box of boxes){
        const cand=proposals[Number(box.value)]
        if(cand&&canCoexist(chosen,cand)){
          chosen.push(cand)
          box.checked=true
        }else{
          box.checked=false
          skipped++
        }
      }
      updateSelectionUI()
      if(skipped>0)notify('已智能勾选 '+chosen.length+' 条互不冲突的建议，跳过 '+skipped+' 条冲突项')
    }
  }
  function render(list,mode){
    proposals=list
    status.textContent=mode+' · '+list.length+' 条建议'
    if(!list.length){
      items.innerHTML='<div class="deep-empty">当前没有需要调整的建议，点下方按钮即可标记本批已检查。</div>'
      updateSelectionUI()
      return
    }
    items.innerHTML=list.map((s,i)=>{
      const a=rows[s.from],b=rows[s.to]
      const effect={
        '重复':'合并出处 · 左侧标为已替代',
        '替代':'右侧取代 · 左侧标为已替代',
        '归档':'左侧标为已替代 · 保留原话',
        '归类':'移入「'+(b?.topic||'')+'」板块',
      }[s.action]||'新增画布连线 · 保留双方状态'
      const refHtml=[s.from,s.to].filter(Number.isInteger).map(j=>{
        const c=p.cards[ids[j]]
        return '<div class="deep-ref-block"><b>#'+(j+1)+' '+esc(c.title)+'</b> <small>'+esc(rows[j].state)+'</small><p>'+esc(c.summary)+'</p>'+
          ((c.refs||[]).map(([k,r])=>'<div class="deep-ref-quote">'+esc(p.chats[k]?.[0])+' · '+(r+1)+'：'+esc(p.chats[k]?.[r+1])+'</div>').join('')||'')+'</div>'
      }).join('')
      return '<article class="deep-card">'+
        '<label class="deep-card-head">'+
          '<input type="checkbox" value="'+i+'">'+
          '<span class="deep-action-tag tone-'+actionTone(s.action)+'">'+esc(s.action)+'</span>'+
          '<span class="deep-card-title">'+esc(a.title+(b?' → '+b.title:''))+'</span>'+
        '</label>'+
        '<div class="deep-card-reason">'+esc(s.reason)+'</div>'+
        '<div class="deep-card-foot">'+
          '<span class="deep-effect-pill">'+esc(effect)+'</span>'+
          '<details class="deep-card-ref"><summary>核对原话</summary>'+refHtml+'</details>'+
        '</div>'+
      '</article>'
    }).join('')
    items.querySelectorAll('input[type="checkbox"]').forEach(box=>{
      box.onchange=updateSelectionUI
    })
    updateSelectionUI()
  }
  render(localReview(batch),'本地查重')
  if(send)send.onclick=async()=>{
    if(!isAiReady()||!await fresh(send))return
    send.disabled=apply.disabled=true
    status.textContent='正在比对卡片…'
    try{
      const res=await aiRequest('/api/ai/deep',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({cards:rows,apiConfig:getApiPayload()})})
      const data=await res.json()
      if(!res.ok||!data.ok)throw Error(data.error||'无有效建议')
      if(items.isConnected&&p===project()){
        const notes=[]
        if(data.downgradedCount>0)notes.push(data.downgradedCount+' 条因目标未确认改为仅连线')
        if(data.filteredCount>0)notes.push('已跳过 '+data.filteredCount+' 条不合规建议')
        render(data.suggestions,'AI 核对'+(notes.length?'（'+notes.join('，')+'）':''))
      }
    }catch(err){
      const msg=String(err?.message||'').trim()
      const reason=/401|403/.test(msg)?'密钥验证失败，请检查 AI 设置。'
        :/timeout|aborted|AbortError/i.test(msg)?'模型响应超时，请稍后重试。'
        :msg?'AI 整理未完成：'+msg.slice(0,100)+'。'
        :'AI 请求失败或建议无效。'
      status.textContent=reason+'保留现有结果，未更新检查进度。'
    }
    finally{send.disabled=apply.disabled=false}
  }
  apply.onclick=async()=>{
    if(!await fresh(apply))return
    const selected=[...items.querySelectorAll('input:checked')].map(el=>proposals[Number(el.value)])
    try{
      const patch=applyReview(recheck?{...p,reviewed:{}}:p,names,batch,selected)
      let movedCount=0,linkedCount=0,archivedCount=0
      for(const s of selected){
        if(s.action==='归类')movedCount++
        else if(['重复','替代','归档'].includes(s.action))archivedCount++
        else linkedCount++
      }
      const focusId=selected.length?ids[selected[0].from]:''
      commit('深度整理 · 采纳 '+selected.length+' 条建议',()=>{
        Object.assign(p,patch)
        for(const s of selected){
          if(s.action==='归类'){
            const cid=ids[s.from]
            for(const positions of Object.values(p.pos||{}))delete positions[cid]
          }
        }
        if(canvas&&focusId&&p.cards[focusId]){
          v={...v,id:focusId,topic:-1,detail:''}
        }
      })
      if(!selected.length){
        notify('已标记本批卡片为已检查（未勾选建议，画布内容未改动）')
      }else{
        const parts=[]
        if(movedCount)parts.push('移入新板块 '+movedCount+' 张')
        if(linkedCount)parts.push('新增 '+linkedCount+' 条连线')
        if(archivedCount)parts.push('归档 '+archivedCount+' 张')
        notify('一键整理完成：'+(parts.join(' · ')||'已应用')+'（已为你聚焦首张受影响卡片，可撤销）')
      }
    }catch(err){status.textContent=err.message}
  }
}

function materialSources(){
  const owner=project(), groups=materials(owner)
  const rows=groups.map(g=>{
    const sources=g.sources.map(s=>{
      const label=esc(s.label)
      if(s.id)return btn('card:'+esc(s.id),'定位卡片 · '+label,'green')
      if(s.chat!==undefined)return btn('chat:'+s.chat+':'+s.line,'查看原话 · '+label,'green')
      return '<small>'+label+'</small>'
    }).join('<br>')
    const notes=g.notes.map(t=>'<p>'+esc(t)+'</p>').join('')
    return '<article class="recall-item"><b>'+esc(g.title)+'</b>'+
      '<div>'+sources+'</div>'+(notes?'<details><summary>查看记录与文件位置</summary>'+notes+'</details>':'')+'</article>'
  })
  return '<div id="material-list"><h4>材料出处 · '+groups.length+' 组</h4>'+rows.join('')+'</div>'
}
