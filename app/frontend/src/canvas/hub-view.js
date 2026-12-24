import {sessionPages} from './project-sync.js'
import {syncDays, syncSummary} from './sync-health.js'
import {stages,decisionSections,decisionTimeline} from './project-overview.js'
import { AGENT_STATUSES, ensureProjectAgents, getPendingRange } from './agent-import.js'
import { classifyCard, classifyCards, normalizeCardState } from './memory.js'
import { defaultSyncConfig, getBoundWorkspaces } from './incremental-sync.js'

const esc = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')

const dotOf = (status) => AGENT_STATUSES[status]?.dot || 'gray'
const labelOf = (status) => AGENT_STATUSES[status]?.label || '较少使用 / 待命'
const shortPath = (p) => {
  if (!p) return '未填写项目路径'
  const parts = String(p).replace(/\\/g, '/').split('/').filter(Boolean)
  return parts.length <= 2 ? p : '…/' + parts.slice(-2).join('/')
}

const getMappedChatCount = (project, agent) => {
  const p = agent.platform || agent.id
  if (['codex', 'antigravity', 'workbuddy'].includes(p)) return Object.keys(project[p] || {}).length
  return Object.keys(project.customSessions?.[p] || {}).length
}

export function renderRail({ railAgentsEl, project, view }) {
  if (!railAgentsEl) return
  const agents = Object.entries(ensureProjectAgents(project))
  if (!agents.length) {
    railAgentsEl.innerHTML = '<div class="rail-empty">暂未连接 Agent</div>'
    return
  }
  railAgentsEl.innerHTML = agents
    .map(([id, a]) => {
      const dot = dotOf(a.status)
      const isOn = view.screen === 'agent' && view.agentId === id
      const tag = a.status === 'active' ? '主力' : a.status === 'handoff' ? '交接' : a.status === 'synced' ? '已同步' : '待命'
      return `<button type="button" class="rail-item rail-agent st-${dot} ${isOn ? 'is-on' : ''}" data-a="pickAgent:${esc(id)}">
        <i class="hub-dot dot-${dot}"></i>
        <span class="rail-label">${esc(a.name || id)}</span>
        <span class="rail-status-tag tag-${dot}">${tag}</span>
      </button>`
    })
    .join('')
}

export function stageSummary(project,expanded=false){
  const {now,done,next,history}=stages(project)
  const tile=(label,text)=>text?`<div><b>${label}</b><p>${esc(text)}</p></div>`:''
  const recent=history
  if(!expanded&&!now&&!next&&!done&&!history.length)return ''
  let timelineHtml=''
  if(expanded){
    const tl=decisionTimeline(project)
    const linkBtn=(id,label,meta)=>`<button type="button" class="tl-item-btn" data-a="hit:${esc(id)}:0"><strong>${esc(label)}</strong><span>${esc(meta)}</span></button>`
    if(tl.redlines.length||tl.confirmed.length||tl.evolutions.length){
      timelineHtml=`<section class="decision-timeline" aria-label="决策与红线演变">
        <h4>决策与红线演变</h4>
        ${tl.redlines.length?`<div class="tl-group"><small>锁定红线（${tl.redlines.length}）</small>${tl.redlines.slice(0,12).map(x=>linkBtn(x.id,x.title,x.summary.slice(0,60))).join('')}</div>`:''}
        ${tl.confirmed.length?`<div class="tl-group"><small>已确认共识（${tl.confirmed.length}）</small>${tl.confirmed.slice(0,12).map(x=>linkBtn(x.id,x.title,x.summary.slice(0,60))).join('')}</div>`:''}
        ${tl.evolutions.length?`<div class="tl-group"><small>演变与历史记录（${tl.evolutions.length}）</small>${tl.evolutions.slice(0,16).map(x=>linkBtn(x.id,`${x.kind} · ${x.title}`,x.peerTitle?`↔ ${x.peerTitle}${x.reason?' · '+x.reason:''}`:x.reason)).join('')}</div>`:''}
      </section>`
    }
  }
  return `<section class="stage-summary">
    <div class="row"><strong>项目进展</strong>${!expanded?'<button class="green push" data-a="stages">'+(history.length?'查看历程':'查看全文')+' →</button>':''}</div>
    <div class="stage-grid">${tile('当前',now)}${tile('最近完成',expanded||done!==now?done:'')}${tile('下一步',next)}</div>
    ${expanded ? '<ol>'+recent.map(h=>'<li><small>'+esc(h.when)+'</small> <b>'+esc(h.name)+'</b><p>'+esc(h.text)+'</p></li>').join('')+'</ol>'+timelineHtml :
      ''}
  </section>`
}

function formatSyncTime(raw) {
  if (!raw) return ''
  const d = new Date(raw)
  if (!Number.isFinite(d.getTime())) return ''
  return d.toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

function latestAgentStamp(project, a) {
  let best = 0
  const own = a?.updatedAt ? new Date(a.updatedAt).getTime() : 0
  if (Number.isFinite(own) && own > best) best = own
  const plat = a?.platform || a?.id
  const map = ['codex', 'antigravity', 'workbuddy'].includes(plat)
    ? project?.[plat]
    : project?.customSessions?.[plat]
  for (const info of Object.values(map || {})) {
    const metas = project?.meta?.[info?.chat]
    if (!Array.isArray(metas) || !metas.length) continue
    for (let i = metas.length - 1; i >= 0; i--) {
      const part = String(metas[i] || '').split(' · ')[1]
      const t = part ? new Date(part).getTime() : 0
      if (Number.isFinite(t) && t > best) { best = t; break }
    }
  }
  return best ? formatSyncTime(best) : ''
}

function syncIndicator(cfg, bound, busy, error) {
  const stamp = formatSyncTime(cfg.lastRunAt)
  const mode=cfg.enabled?'自动同步已开启':'自动同步已关闭'
  const status=busy?'正在同步对话…':error?'同步未完成':!bound?'尚未绑定同步来源':mode
  const detail=busy?'':error?mode:!bound?'':stamp?'最新同步 '+stamp:'尚未同步'
  const tone=busy?'blue':error?'amber':bound&&cfg.enabled?'green':'gray'
  return `<button type="button" class="hub-sync-link" data-a="showSyncSettings" aria-controls="hub-sync-settings">
    <i class="hub-dot dot-${tone}" aria-hidden="true"></i><span>${status}</span>
    ${detail?'<span class="hub-sync-detail">'+esc(detail)+'</span>':''}
    <span class="hub-sync-action">${bound||busy||error?'同步设置':'设置来源'} ›</span>
  </button>`
}

export function renderOverviewScreen({ project, desktop, syncingIncremental = false, scanError = '', customAgents = [], governanceStats = null }) {
  const agents = Object.entries(ensureProjectAgents(project))
  const allCards = Object.values(project.cards || {})
  const buckets = classifyCards(project.cards || {})
  const lockedCount = buckets.redlines.length + (project.limits || []).length
  const [decisions] = decisionSections(project)
  const totalChats = (project.chats || []).length
  const activeCount = buckets.redlines.length + buckets.consensus.length
  const trialCount = allCards.filter((c) => normalizeCardState(c?.state) === '试用中').length
  const staleCount = allCards.filter((c) => c?.stale === true || normalizeCardState(c?.state) === '待复核').length
  const archivedCount = allCards.filter((c) => normalizeCardState(c?.state) === '已归档').length
  const govCalls = Number(governanceStats?.calls || 0)
  const govSaved = Number(governanceStats?.savedTokens || 0)
  const govFiltered = Number(governanceStats?.filteredCount || 0)
  const syncCfg = defaultSyncConfig(project)
  const latestSyncStamp = formatSyncTime(syncCfg.lastRunAt)
  const sources=['codex','antigravity','workbuddy',...customAgents.filter(a=>a.sessionsDir).map(a=>a.id)]
    .map(provider=>getBoundWorkspaces(project,provider))
  const boundDirs=new Set(sources.flatMap(source=>source.workspacePaths)).size
  const bound=boundDirs>0||sources.some(source=>source.sessionIds.length>0)

  const cardsHtml = agents.length
    ? agents
        .map(([id, a]) => {
          const dot = dotOf(a.status)
          const initial = (a.name || id).slice(0, 1).toUpperCase()
          const relCount = allCards.filter((c) => c.origin === id || c.origin === a.platform).length
          const chatCount = getMappedChatCount(project, a)
          const branchCount = Array.isArray(a.tasks) ? a.tasks.length : 0
          const lastAt = latestAgentStamp(project, a)
          const summary = String(a.currentTask || '').replace(/\s+/g, ' ').trim() || '等待接入任务'
          return `<button type="button" class="agent-card st-${dot}" data-a="pickAgent:${esc(id)}">
            <div class="agent-card-top">
              <div class="agent-card-id">
                <div class="agent-avatar st-bg-${dot}">${esc(initial)}</div>
                <div class="agent-title-wrap">
                  <div class="agent-name">${esc(a.name || id)}</div>
                  <span class="agent-badge badge-${dot}"><i class="hub-dot dot-${dot}"></i>${esc(labelOf(a.status))}</span>
                </div>
              </div>
              ${lastAt ? `<span class="agent-sync-time">${esc(lastAt)}</span>` : ''}
            </div>
            <div class="agent-task-box">
              <div class="agent-task-head">
                <span class="agent-task-label">当前任务</span>
              </div>
              <div class="agent-task-clamp">${esc(summary)}</div>
            </div>
            <div class="agent-card-foot">
              <div class="agent-meta-chips">
                <span class="agent-path-chip" title="${esc(a.workspacePath || '')}">${esc(shortPath(a.workspacePath))}</span>
                <span class="agent-count-chip">${chatCount} 段对话 · ${relCount} 条记忆</span>
              </div>
              <span class="agent-more">查看详情 →</span>
            </div>
          </button>`
        })
        .join('')
    : '<div class="empty-module"><p>当前项目还没有连接任何 Agent。</p><button type="button" class="solid" data-a="addAgentForm">＋ 连接第一个 Agent</button></div>'

  return `
    <div class="hub-overview" data-project="${esc(project.id||project.name)}">
      <header class="module-head hub-hero">
        <div class="hub-hero-main">
          <h1>${esc(project.name)}</h1>
          ${desktop?.scanBound?syncIndicator(syncCfg,bound,syncingIncremental,scanError||syncCfg.lastError):''}
        </div>
        <div class="module-actions">
          <button type="button" class="solid" data-a="viewChat">打开 3D 粒子球</button>
          <button type="button" class="outline" data-a="copyHandoff">复制接手包</button>
        </div>
      </header>

      ${decisions.length?`<section class="hub-decisions" aria-label="需要你决定">
        <div class="row"><strong>需要你决定 · ${decisions.length} 项</strong>
          <button type="button" class="green push" data-a="inbox:0">查看并处理 →</button></div>
        ${decisions.slice(0,3).map(d=>`<p><b>${esc(d.reason)}</b> ${esc(String(d.card.title||d.card.summary||'查看详情').slice(0,84))}</p>`).join('')}
      </section>`:''}
      ${desktop?.scanBound&&(scanError||syncCfg.lastError)?`<section class="hub-decisions" role="alert">
        <strong>同步未完成</strong><p>${esc(String(scanError||syncCfg.lastError).slice(0,160))}</p>
        <button type="button" class="outline" data-a="runIncrementalSync" ${syncingIncremental?'disabled':''}>重新同步</button>
      </section>`:''}
      ${stageSummary(project)}
      ${!agents.length?cardsHtml:''}
      <section class="hub-tools" aria-label="协作详情、同步与资料">
        <div class="hub-stat-pills">
          <span class="stat-pill">已连接 ${agents.length} 个 Agent</span>
          <span class="stat-pill">${lockedCount} 条锁定红线</span>
          <span class="stat-pill">${totalChats} 段同步对话</span>
          <button type="button" class="stat-pill stat-pill-btn" data-a="inbox">核对与资料</button>
          <button type="button" class="stat-pill stat-pill-btn" data-a="deepReview">深度整理</button>
          ${desktop ? '<button type="button" class="outline" data-a="reloadWarehouse">刷新同步</button>' : ''}
          ${agents.length?'<button type="button" class="outline" data-a="addAgentForm">＋ 连接 Agent</button>':''}
        </div>
      ${
        desktop?.scanBound
          ? `<section id="hub-sync-settings" class="sync-capsule ${scanError||syncCfg.lastError ? 'is-warn' : syncCfg.enabled&&bound ? 'is-on' : ''}" aria-label="本项目增量采集与整理">
              <div class="sync-capsule-main">
                <span class="sync-capsule-title">
                  <i class="hub-dot dot-${scanError||syncCfg.lastError ? 'amber' : syncCfg.enabled&&bound ? 'green' : 'gray'}"></i>
                  <b>${!bound?'尚未绑定同步来源':syncCfg.enabled ? '自动同步已开启' : '自动同步已关闭'}</b>
                </span>
                <span class="sync-capsule-sub">最新同步：${latestSyncStamp || '尚未同步'}</span>
                ${syncCfg.lastError ? `<span class="sync-capsule-err">未完成：${esc(String(syncCfg.lastError).slice(0, 120))}</span>` : ''}
              </div>
              <div class="sync-capsule-actions">
                <button type="button" class="${syncCfg.enabled ? 'solid' : 'outline'}" data-a="toggleAutoSync">${syncCfg.enabled ? '关闭自动同步' : '开启自动同步'}</button>
                <button type="button" class="outline" data-a="runIncrementalSync" ${syncingIncremental ? 'disabled' : ''}>${syncingIncremental ? '正在同步对话…' : '同步最近对话'}</button>
                <button type="button" class="outline" data-a="manageSyncWorkspaces" ${bound?'':'data-setup'}>${bound?'监控目录 ('+boundDirs+')':'设置同步来源'}</button>
              </div>
            </section>`
          : ''
      }

      <section class="sync-capsule" aria-label="记忆治理与省钱看板">
        <div class="sync-capsule-main">
          <span class="sync-capsule-title">
            <i class="hub-dot dot-${staleCount ? 'amber' : 'green'}"></i>
            <b>记忆健康与 Token 治理</b>
          </span>
          <span class="sync-capsule-sub">活跃 ${activeCount} · 试用 ${trialCount} · 待复核 ${staleCount} · 已归档 ${archivedCount}</span>
        </div>
        <div class="hub-stat-pills">
          <span class="stat-pill">累计节省 ≈ ${govSaved.toLocaleString()} Tokens</span>
          <span class="stat-pill">过滤过期/冗余 ${govFiltered} 次</span>
          <span class="stat-pill">召回 ${govCalls} 次</span>
        </div>
      </section>

      <section class="hub-grid" aria-label="已连接 Agent 列表">
        ${agents.length?cardsHtml:''}
      </section>
      </section>
    </div>
  `
}

export function renderAgentScreen({ project, agentId, agentTab = 'overview', desktop, projectRuleStatus, customAgents = [], agentMemFilter = 'auto', agentMemQuery = '', agentMemPage = 0 }) {
  const agents = ensureProjectAgents(project)
  const a = agents[agentId]
  if (!a) {
    return `<div class="empty-module"><p>未找到该 Agent 连接。</p><button type="button" class="outline" data-a="viewHub">← 返回协作总览</button></div>`
  }

  const dot = dotOf(a.status)
  const plat = a.platform || agentId
  const sessionMap = ['codex', 'antigravity', 'workbuddy'].includes(plat)
    ? project[plat]
    : project.customSessions?.[plat]
  const mappedChats = sessionMap ? Object.values(sessionMap).map((x) => x.chat) : []
  const canImport = Boolean(
    desktop &&
      (['codex', 'antigravity', 'workbuddy'].includes(plat) ||
        (customAgents || []).some((ca) => ca.id === plat && ca.sessionsDir))
  )
  const relCards = Object.entries(project.cards || {}).filter(
    ([, c]) => c && (c.origin === agentId || c.origin === a.platform) && classifyCard(c) !== 'source'
  )

  let tabBody = ''
  if (agentTab === 'overview') {
    const hasDelta =
      Boolean(a.currentTask) ||
      (Array.isArray(a.completed) && a.completed.length) ||
      (Array.isArray(a.changedFiles) && a.changedFiles.length) ||
      (Array.isArray(a.pitfalls) && a.pitfalls.length) ||
      (Array.isArray(a.nextSteps) && a.nextSteps.length)
    const renderList = (label, arr) =>
      Array.isArray(arr) && arr.length
        ? `<div><div class="delta-label">${label}</div><ul class="delta-list">${arr.slice(0, 5).map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>`
        : ''
    tabBody = `
      <section class="module-card">
        <h3>具体项目位置</h3>
        <p class="dim">这个 Agent 当前对应的本机工作区目录：</p>
        <input id="agent-path-input" type="text" value="${esc(a.workspacePath || '')}" placeholder="输入本地项目路径，如 D:/Projects/my-app">
        <div class="card-actions">
          <button type="button" class="solid" data-a="saveAgentDetail:${esc(agentId)}">保存修改</button>
          <button type="button" class="outline" data-a="copyAgentPath:${esc(agentId)}">复制路径</button>
          ${desktop?.openFolder ? `<button type="button" class="outline" data-a="openAgentFolder:${esc(agentId)}">打开目录</button>` : ''}
          <button type="button" class="outline danger-btn" data-a="removeAgent:${esc(agentId)}">移除连接</button>
        </div>
        ${
          desktop && a.workspacePath
            ? `<div class="project-rule-strip ${projectRuleStatus?.installed && projectRuleStatus?.upToDate ? 'is-ok' : projectRuleStatus?.installed ? 'is-warn' : ''}">
                <span class="project-rule-label">
                  <i class="hub-dot dot-${projectRuleStatus?.installed && projectRuleStatus?.upToDate ? 'green' : projectRuleStatus?.installed ? 'amber' : 'gray'}"></i>
                  ${
                    projectRuleStatus?.installed && projectRuleStatus?.upToDate
                      ? '已自动配置项目级规则（AGENTS.md）· 换对话自动读思绪'
                      : projectRuleStatus?.installed
                        ? '项目规则待更新（AGENTS.md）'
                        : '未写入项目级规则（AGENTS.md）'
                  }
                </span>
                <div class="project-rule-actions">
                  ${
                    projectRuleStatus?.installed && projectRuleStatus?.upToDate
                      ? `<button type="button" class="outline danger-btn" data-a="removeProjectRule:${esc(agentId)}">移除规则</button>`
                      : projectRuleStatus?.installed
                        ? `<button type="button" class="outline" data-a="syncProjectRule:${esc(agentId)}">更新规则</button><button type="button" class="outline danger-btn" data-a="removeProjectRule:${esc(agentId)}">移除规则</button>`
                        : `<button type="button" class="outline" data-a="syncProjectRule:${esc(agentId)}">写入项目规则</button>`
                  }
                </div>
              </div>`
            : ''
        }
      </section>

      ${
        hasDelta
          ? `<section class="module-card agent-delta-card">
              <h3>最近一次接力变更详情${a.stage ? `（${esc(a.stage)}）` : ''}</h3>
              ${a.currentTask ? `<p style="margin:6px 0 10px;line-height:1.55">${esc(a.currentTask)}</p>` : ''}
              ${renderList('已完成事项', a.completed)}
              ${renderList('改动文件', a.changedFiles)}
              ${renderList('踩坑与解法', a.pitfalls)}
              ${renderList('下一步待办', a.nextSteps)}
            </section>`
          : ''
      }
    `
  } else if (agentTab === 'sessions') {
    tabBody = `
      <section class="module-card">
        <div class="module-card-head">
          <h3>同步的对话记录（${mappedChats.length}）</h3>
          ${canImport ? `<button type="button" class="outline" data-a="agents:${esc(plat)}">＋ 导入历史对话</button>` : ''}
        </div>
        ${
          mappedChats.length
            ? mappedChats
                .map((k) => {
                  const chat = project.chats?.[k]
                  if (!chat) return ''
                  const { total, pending } = getPendingRange(project, k)
                  return `<div class="list-row">
                    <div>
                      <div class="list-title">${esc(chat[0])}</div>
                      <div class="dim">共 ${total} 条消息${pending > 0 ? ` · ${pending} 条待整理` : ' · 已整理'}</div>
                    </div>
                    <button type="button" class="green" data-a="organizeSaved:${k}">${pending > 0 ? `只整理新增 (${pending})` : '重新整理'}</button>
                  </div>`
                })
                .join('')
            : '<p class="dim">暂未导入该 Agent 的历史对话记录。点击上方「＋ 导入历史对话」即可从本机读取原话。</p>'
        }
      </section>
    `
  } else {
    const groups = { active: [], trial: [], pending: [], archived: [] }
    for (const pair of relCards) {
      const c = pair[1]
      const bucket = classifyCard(c)
      const st = normalizeCardState(c.state)
      if (bucket === 'redline' || bucket === 'consensus') groups.active.push(pair)
      else if (st === '试用中' || st === '待复核' || c.stale === true) groups.trial.push(pair)
      else if (bucket === 'history') groups.archived.push(pair)
      else groups.pending.push(pair)
    }
    const activeKey = agentMemFilter === 'auto'
      ? (groups.active.length ? 'active' : groups.trial.length ? 'trial' : groups.pending.length ? 'pending' : 'archived')
      : (groups[agentMemFilter] ? agentMemFilter : 'active')
    const q = String(agentMemQuery || '').trim().toLowerCase()
    const baseList = groups[activeKey]
    const filtered = q
      ? baseList.filter(([, c]) => `${c.title || ''} ${c.summary || ''} ${c.type || ''}`.toLowerCase().includes(q))
      : baseList
    const pageSize = 10
    const pages = Math.max(1, Math.ceil(filtered.length / pageSize))
    const page = Math.min(pages - 1, Math.max(0, Number(agentMemPage) || 0))
    const slice = filtered.slice(page * pageSize, page * pageSize + pageSize)
    const pendingUnlockedCount = groups.pending.filter(([, c]) => !c.locked).length
    const filterMeta = [
      ['active', `有效 (${groups.active.length})`],
      ['trial', `试用·待复核 (${groups.trial.length})`],
      ['pending', `待确认 (${groups.pending.length})`],
      ['archived', `已归档·否决 (${groups.archived.length})`],
    ]
    tabBody = `
      <section class="module-card">
        <div class="module-card-head" style="flex-wrap:wrap;gap:8px">
          <h3>沉淀记忆（共 ${relCards.length} 条）</h3>
          ${pendingUnlockedCount > 0 ? `<button type="button" class="outline" data-a="archiveAgentPending:${esc(agentId)}">归档旧待确认 (${pendingUnlockedCount})</button>` : ''}
        </div>
        <div class="row" style="flex-wrap:wrap;gap:8px;margin-bottom:10px">
          ${filterMeta.map(([k, lbl]) => `<button type="button" class="${activeKey === k ? 'solid' : 'outline'}" data-a="agentMemFilter:${k}">${lbl}</button>`).join('')}
        </div>
        <div class="row" style="margin-bottom:12px">
          <input id="agent-mem-search" type="search" value="${esc(agentMemQuery)}" placeholder="搜索标题、类型或摘要…" aria-label="搜索该 Agent 记忆">
        </div>
        ${
          slice.length
            ? slice
                .map(([cid, c]) => {
                  const st = c.locked ? '已锁定' : (normalizeCardState(c.state) || '待确认')
                  const isDead = st === '已归档' || st === '已否决' || st === '已替代'
                  return `<div class="list-row">
                    <div style="min-width:0;flex:1">
                      <div class="list-title">${esc(c.title)}</div>
                      <div class="dim">${esc(c.type || '想法')} · ${esc(st)}</div>
                    </div>
                    <div class="row" style="gap:6px;flex-shrink:0">
                      <button type="button" class="outline" data-a="jumpCard:${esc(cid)}">详情</button>
                      ${isDead ? '' : `<button type="button" class="outline" data-a="revokeCard:${esc(cid)}">拉黑</button>`}
                    </div>
                  </div>`
                })
                .join('')
            : '<p class="dim">当前分类下暂无匹配的记忆卡片。</p>'
        }
        ${
          pages > 1
            ? `<div class="row" style="margin-top:12px;justify-content:center;gap:10px">
                ${page > 0 ? `<button type="button" class="outline" data-a="agentMemPage:${page - 1}">上一页</button>` : ''}
                <span class="dim">${page + 1} / ${pages}</span>
                ${page + 1 < pages ? `<button type="button" class="outline" data-a="agentMemPage:${page + 1}">下一页</button>` : ''}
              </div>`
            : ''
        }
      </section>
    `
  }

  return `
    <div class="agent-page">
      <header class="module-head module-head-card">
        <div>
          <button type="button" class="back-link" data-a="viewHub">← 返回协作总览</button>
          <h1><i class="hub-dot dot-${dot}"></i>${esc(a.name || agentId)}</h1>
        </div>
        <div class="status-row" role="group" aria-label="切换 Agent 状态颜色">
          ${Object.entries(AGENT_STATUSES)
            .map(
              ([k, info]) => `<button type="button" class="${a.status === k ? 'is-on' : ''}" data-a="setAgentStatus:${esc(agentId)}:${k}">
                <i class="hub-dot dot-${info.dot}"></i>${esc(info.label)}
              </button>`
            )
            .join('')}
        </div>
      </header>

      <nav class="sub-tabs" role="tablist" aria-label="Agent 详情模块">
        <button type="button" role="tab" aria-selected="${agentTab === 'overview'}" class="${agentTab === 'overview' ? 'is-on' : ''}" data-a="agentTab:overview">概览与位置</button>
        <button type="button" role="tab" aria-selected="${agentTab === 'sessions'}" class="${agentTab === 'sessions' ? 'is-on' : ''}" data-a="agentTab:sessions">同步对话 (${mappedChats.length})</button>
        <button type="button" role="tab" aria-selected="${agentTab === 'memory'}" class="${agentTab === 'memory' ? 'is-on' : ''}" data-a="agentTab:memory">沉淀记忆 (${relCards.length})</button>
      </nav>

      ${tabBody}
    </div>
  `
}

export function renderMcpScreen({ project, mcpInfo, mcpStatus, mcpTestResult, desktop }) {
  const info = mcpInfo || {
    dbPath: '%APPDATA%\\ThreadMind\\memory.db',
    mcpScript: 'ThreadMind/app/frontend/server/mcp-server.mjs',
    nodePath: 'node',
  }
  const mcpConfig = JSON.stringify(
    {
      mcpServers: {
        threadmind: {
          command: info.nodePath || 'node',
          args: [info.mcpScript],
          env: { THREADMIND_DB: info.dbPath },
        },
      },
    },
    null,
    2
  )
  const promptText = `请调用 threadmind_get_handoff 读取「${project.name}」的最新进度、锁定红线与已否决的坑，并接着往下做。`

  const targets = Array.isArray(mcpStatus) && mcpStatus.length
    ? mcpStatus
    : [
        { id: 'antigravity', name: 'Antigravity', configPath: '~/.gemini/config/mcp_config.json', installed: false, upToDate: false },
        { id: 'codex', name: 'Codex', configPath: '~/.codex/config.toml', installed: false, upToDate: false },
        { id: 'workbuddy', name: 'WorkBuddy', configPath: '~/.workbuddy/mcp.json', installed: false, upToDate: false },
      ]

  const targetsHtml = targets
    .map((t) => {
      const hookReady = !t.hooks || (t.hooks.installed && t.hooks.upToDate)
      const ready = t.installed && t.upToDate && hookReady
      const dot = t.error ? 'amber' : ready ? 'green' : t.installed ? 'amber' : 'gray'
      const badge = t.error
        ? '配置待修复'
        : ready
          ? '已接入 · 就绪'
          : t.installed && t.upToDate
            ? '钩子待启用'
            : t.installed
              ? '路径待更新'
              : '未接入'
      const btnLabel = ready ? '✓ 已永久接通' : t.installed && t.upToDate ? '启用自动生效' : t.installed ? '更新路径' : '一键接入'
      return `<article class="mcp-target-card st-${dot}">
        <div class="mcp-target-top">
          <div>
            <div class="mcp-target-name">${esc(t.name)}${t.custom ? ' <span class="custom-agent-badge">自定义</span>' : ''}</div>
            <div class="mcp-target-path" title="${esc(t.configPath)}">${esc(t.configPath)}</div>
          </div>
          <span class="agent-badge badge-${dot}"><i class="hub-dot dot-${dot}"></i>${badge}</span>
        </div>
        <p class="dim">${
          t.error
            ? esc(t.error)
            : t.installed && t.upToDate
              ? '首次接入或更新脚本后需刷新/重启一次该 Agent；接通后桌面端实时监听共享库写入并自动刷新画布，本机对话自动采集默认关闭、需按项目开启。'
              : t.backupPath
                ? '点击即可自动更新，已保留原配置备份（.threadmind.bak）。'
                : t.dirExists
                  ? '已检测到本机目录 · 点击一键备份原配置并写入仓库门牌号，不改动其他设置。'
                  : '未检测到本机安装目录（安装该工具后可随时回来一键接入）。'
        }${t.custom && t.sessionsDir ? '<br><span class="custom-agent-note">已配置聊天记录文件夹，支持导入历史对话与增量同步。</span>' : ''}${
          t.hooks
            ? `<br><span class="custom-agent-note">自动生效钩子：${t.hooks.installed && t.hooks.upToDate ? '已启用 · 会话开始自动注入停点' + (t.hooks.stopEnforced ? '，结束前提醒保存停点' : '') : t.hooks.installed ? '命令路径待更新' : '未启用（点击按钮一并启用）'}</span>`
            : ''
        }</p>
        ${
          desktop
            ? `<div class="card-actions">
                <button type="button" class="${ready ? 'outline' : 'solid'}" data-a="mcpInstall:${esc(t.id)}">${btnLabel}</button>
                ${t.installed ? `<button type="button" class="outline danger-btn" data-a="mcpUninstall:${esc(t.id)}">移除接入</button>` : ''}
                ${t.custom ? `<button type="button" class="outline" data-a="editCustomAgent:${esc(t.id)}">编辑</button><button type="button" class="outline danger-btn" data-a="deleteCustomAgent:${esc(t.id)}">删除</button>` : ''}
              </div>`
            : ''
        }
      </article>`
    })
    .join('')

  const testBanner = mcpTestResult
    ? `<section class="mcp-test-banner ${mcpTestResult.ok ? 'is-ok' : 'is-err'}">
        <div class="mcp-test-title">
          <i class="hub-dot dot-${mcpTestResult.ok ? 'green' : 'amber'}"></i>
          ${
            mcpTestResult.ok
              ? `MCP 进程自检通过 · 耗时 ${mcpTestResult.latencyMs}ms · 检测到 ${mcpTestResult.toolCount} 个工具`
              : `MCP 进程自检未通过`
          }
        </div>
        <p>${esc(
          mcpTestResult.ok
            ? `已连通工具：${(mcpTestResult.tools || []).join('、')}${mcpTestResult.projectSummary ? `\n返回摘要：${mcpTestResult.projectSummary}` : ''}`
            : mcpTestResult.error || '未知错误'
        )}</p>
      </section>`
    : ''

  return `
    <div class="mcp-page">
      <header class="module-head module-head-card">
        <div>
          <h1>MCP 共享记忆仓库 <span class="rail-global-badge">思绪全局</span></h1>
          <p class="module-sub">所有项目共用这一个本地仓库。首次接入或更新脚本后需刷新/重启一次对应 Agent；接通后 MCP 写入会触发桌面端实时刷新画布，本机对话自动增量采集默认关闭、可按项目开启。</p>
        </div>
        <div class="module-actions">
          ${desktop ? '<button type="button" class="solid" data-a="openAddCustomAgent">＋ 添加其他 Agent</button><button type="button" class="outline" data-a="mcpInstall:all">一键全部接入</button><button type="button" class="outline" data-a="mcpTest">测试 MCP 进程</button>' : ''}
          <button type="button" class="outline" data-a="copyMcpJson">复制 MCP 配置</button>
          <button type="button" class="outline" data-a="copyMcpPrompt">复制接手口令</button>
        </div>
      </header>

      ${
        !desktop
          ? '<section class="mcp-test-banner is-info"><div class="mcp-test-title">当前为网页预览模式</div><p>打开 Windows 桌面版即可一键自动写入本机配置，下方也可直接复制 JSON 手动接入。</p></section>'
          : ''
      }

      ${testBanner}

      <section class="mcp-targets-grid" aria-label="一键自动接入本机 Agent">
        ${targetsHtml}
      </section>

      <div class="detail-grid">
        <section class="module-card">
          <h3>本机共享仓库位置</h3>
          <input readonly value="${esc(info.dbPath)}">
          <p class="dim">数据仅保存在本机 SQLite，无需注册或上传云端。</p>
          <h4>接手口令（在新 Agent 里直接说）</h4>
          <textarea readonly rows="2">${esc(promptText)}</textarea>
        </section>

        <section class="module-card">
          <h3>已提供的 5 个 MCP 工具</h3>
          <ul class="tool-list">
            <li><b>threadmind_list_projects</b><span>列出所有项目与 Agent 状态</span></li>
            <li><b>threadmind_get_handoff</b><span>读取红线、共识与最新停点</span></li>
            <li><b>threadmind_get_context</b><span>按任务检索相关决定、约束与待核对项</span></li>
            <li><b>threadmind_search_evidence</b><span>按关键词检索本地原话证据</span></li>
            <li><b>threadmind_save_checkpoint</b><span>保存停点、改动、验证与候选记忆</span></li>
          </ul>
        </section>
      </div>

      <section class="module-card">
        <h3>手动配置 JSON（供其他支持 MCP 的 Agent 使用）</h3>
        <textarea readonly id="mcp-json-box" rows="9">${esc(mcpConfig)}</textarea>
      </section>
    </div>
  `
}
