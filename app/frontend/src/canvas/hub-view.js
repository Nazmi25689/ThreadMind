import { AGENT_STATUSES, ensureProjectAgents, getPendingRange } from './agent-import.js'
import { classifyCards } from './memory.js'
import { defaultSyncConfig } from './incremental-sync.js'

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
  const mapKey = agent.platform === 'codex' ? 'codex' : agent.platform === 'antigravity' ? 'antigravity' : ''
  if (!mapKey || !project[mapKey]) return 0
  return Object.keys(project[mapKey]).length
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

export function renderOverviewScreen({ project, desktop, syncingIncremental = false }) {
  const agents = Object.entries(ensureProjectAgents(project))
  const allCards = Object.values(project.cards || {})
  const buckets = classifyCards(project.cards || {})
  const lockedCount = buckets.redlines.length + (project.limits || []).length
  const pendingCount = buckets.pending.length + buckets.review.length
  const totalChats = (project.chats || []).length
  const syncCfg = defaultSyncConfig(project)

  const cardsHtml = agents.length
    ? agents
        .map(([id, a]) => {
          const dot = dotOf(a.status)
          const initial = (a.name || id).slice(0, 1).toUpperCase()
          const relCount = allCards.filter((c) => c.origin === id || c.origin === a.platform).length
          const chatCount = getMappedChatCount(project, a)
          return `<button type="button" class="agent-card st-${dot}" data-a="pickAgent:${esc(id)}">
            <div class="agent-card-top">
              <div class="agent-avatar st-bg-${dot}">${esc(initial)}</div>
              <div class="agent-title-wrap">
                <div class="agent-name">${esc(a.name || id)}</div>
                <span class="agent-badge badge-${dot}"><i class="hub-dot dot-${dot}"></i>${esc(labelOf(a.status))}</span>
              </div>
            </div>
            <div class="agent-task-box">
              <span class="agent-task-label">当前停点</span>
              <div class="agent-task">${esc(a.currentTask || '暂无当前任务记录')}</div>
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
    <div class="hub-overview">
      <header class="module-head hub-hero">
        <div class="hub-hero-main">
          <h1>${esc(project.name)}</h1>
          <div class="hub-stat-pills">
            <span class="stat-pill">已连接 <b>${agents.length}</b> 个 Agent</span>
            <span class="stat-pill"><b>${lockedCount}</b> 条锁定红线</span>
            <span class="stat-pill"><b>${totalChats}</b> 段同步对话</span>
            <button type="button" class="stat-pill stat-pill-btn ${pendingCount ? 'has-pending' : ''}" data-a="inbox"><b>${pendingCount}</b> 条待确认</button>
          </div>
        </div>
        <div class="module-actions">
          <button type="button" class="solid" data-a="copyHandoff">复制接手包</button>
          ${desktop ? '<button type="button" class="outline" data-a="reloadWarehouse">刷新同步</button>' : ''}
          <button type="button" class="outline" data-a="addAgentForm">＋ 连接 Agent</button>
        </div>
      </header>

      <div class="hub-legend" aria-label="Agent 状态颜色说明">
        <span class="legend-pill"><i class="hub-dot dot-green"></i>主力使用中</span>
        <span class="legend-pill"><i class="hub-dot dot-amber"></i>交接中 / 待核对</span>
        <span class="legend-pill"><i class="hub-dot dot-blue"></i>已同步 · 可接手</span>
        <span class="legend-pill"><i class="hub-dot dot-gray"></i>较少使用 / 待命</span>
      </div>

      ${
        desktop?.scanBound
          ? `<section class="sync-capsule ${syncCfg.lastError ? 'is-warn' : syncCfg.enabled ? 'is-on' : ''}" aria-label="本项目增量采集与整理">
              <div class="sync-capsule-main">
                <span class="sync-capsule-title">
                  <i class="hub-dot dot-${syncCfg.lastError ? 'amber' : syncCfg.enabled ? 'green' : 'gray'}"></i>
                  <b>增量采集与整理：${syncCfg.enabled ? '已开启' : '已关闭'}</b>
                </span>
                <span class="sync-capsule-sub">
                  仅监听本项目绑定目录与已导入会话 · 先候选后确认${syncCfg.lastSummary ? ` · 最近：${esc(syncCfg.lastSummary)}` : ''}
                </span>
                ${syncCfg.lastError ? `<span class="sync-capsule-err">失败可续：${esc(syncCfg.lastError)}</span>` : ''}
              </div>
              <div class="sync-capsule-actions">
                <button type="button" class="${syncCfg.enabled ? 'solid' : 'outline'}" data-a="toggleAutoSync">${syncCfg.enabled ? '关闭自动同步' : '开启自动同步'}</button>
                <button type="button" class="outline" data-a="runIncrementalSync" ${syncingIncremental ? 'disabled' : ''}>${syncingIncremental ? '同步中…' : '立即增量同步'}</button>
                ${pendingCount ? `<button type="button" class="outline" data-a="inbox">核对待确认 (${pendingCount})</button>` : ''}
              </div>
            </section>`
          : ''
      }

      <section class="hub-grid" aria-label="已连接 Agent 列表">
        ${cardsHtml}
      </section>
    </div>
  `
}

export function renderAgentScreen({ project, agentId, agentTab = 'overview', desktop, projectRuleStatus }) {
  const agents = ensureProjectAgents(project)
  const a = agents[agentId]
  if (!a) {
    return `<div class="empty-module"><p>未找到该 Agent 连接。</p><button type="button" class="outline" data-a="viewHub">← 返回协作总览</button></div>`
  }

  const dot = dotOf(a.status)
  const mapKey = a.platform === 'codex' ? 'codex' : a.platform === 'antigravity' ? 'antigravity' : ''
  const mappedChats = mapKey && project[mapKey] ? Object.values(project[mapKey]).map((x) => x.chat) : []
  const relCards = Object.entries(project.cards || {}).filter(
    ([, c]) => c.origin === agentId || c.origin === a.platform
  )

  let tabBody = ''
  if (agentTab === 'overview') {
    const hasDelta =
      (Array.isArray(a.completed) && a.completed.length) ||
      (Array.isArray(a.changedFiles) && a.changedFiles.length) ||
      (Array.isArray(a.pitfalls) && a.pitfalls.length) ||
      (Array.isArray(a.nextSteps) && a.nextSteps.length)
    const renderList = (label, arr) =>
      Array.isArray(arr) && arr.length
        ? `<div><div class="delta-label">${label}</div><ul class="delta-list">${arr.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>`
        : ''
    tabBody = `
      <div class="detail-grid">
        <section class="module-card">
          <h3>具体项目位置</h3>
          <p class="dim">这个 Agent 当前对应的本机工作区目录：</p>
          <input id="agent-path-input" type="text" value="${esc(a.workspacePath || '')}" placeholder="输入本地项目路径，如 D:/Projects/my-app">
          <div class="card-actions">
            <button type="button" class="outline" data-a="copyAgentPath:${esc(agentId)}">复制路径</button>
            ${desktop?.openFolder ? `<button type="button" class="outline" data-a="openAgentFolder:${esc(agentId)}">打开目录</button>` : ''}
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

        <section class="module-card">
          <h3>当前接力停点</h3>
          <p class="dim">记录它正在做什么，方便下一个 Agent 一秒接手：</p>
          <textarea id="agent-task-input" rows="4" placeholder="例如：已完成登录页，下一步联调支付接口...">${esc(a.currentTask || '')}</textarea>
          <div class="card-actions">
            <button type="button" class="solid" data-a="saveAgentDetail:${esc(agentId)}">保存修改</button>
            <button type="button" class="outline danger-btn" data-a="removeAgent:${esc(agentId)}">移除连接</button>
          </div>
        </section>
      </div>

      ${
        hasDelta
          ? `<section class="module-card agent-delta-card">
              <h3>最近一次接力变更详情${a.stage ? `（${esc(a.stage)}）` : ''}</h3>
              ${renderList('已完成事项', a.completed)}
              ${renderList('改动文件', a.changedFiles)}
              ${renderList('踩坑与解法', a.pitfalls)}
              ${renderList('下一步待办', a.nextSteps)}
            </section>`
          : ''
      }

      <section class="agent-connect-hint">
        <p><b>如何让这个 Agent 与思绪联动？</b>支持 MCP 可前往全局仓库配一次钥匙；网页版 AI 可直接复制接手包粘贴。</p>
        <div class="module-actions">
          <button type="button" class="outline" data-a="mcpGuide">前往全局 MCP 仓库</button>
          <button type="button" class="outline" data-a="copyHandoff">复制接手包给它</button>
        </div>
      </section>
    `
  } else if (agentTab === 'sessions') {
    tabBody = `
      <section class="module-card">
        <div class="module-card-head">
          <h3>同步的对话记录（${mappedChats.length}）</h3>
          ${desktop && (a.platform === 'codex' || a.platform === 'antigravity') ? `<button type="button" class="outline" data-a="agents:${esc(a.platform)}">＋ 导入历史对话</button>` : ''}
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
    tabBody = `
      <section class="module-card">
        <h3>该 Agent 沉淀的记忆卡片（${relCards.length}）</h3>
        ${
          relCards.length
            ? relCards
                .map(
                  ([cid, c]) => `<button type="button" class="list-row list-row-btn" data-a="jumpCard:${esc(cid)}">
                    <div>
                      <div class="list-title">${esc(c.title)}</div>
                      <div class="dim">${esc(c.type)}${c.locked ? ' · 已锁定' : c.state ? ' · ' + esc(c.state) : ''}</div>
                    </div>
                    <span class="agent-more">在画布中定位 →</span>
                  </button>`
                )
                .join('')
            : '<p class="dim">暂无专属卡片。可在「记忆画布」查看全部项目记忆。</p>'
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
      ]

  const targetsHtml = targets
    .map((t) => {
      const dot = t.error ? 'amber' : t.installed && t.upToDate ? 'green' : t.installed ? 'amber' : 'gray'
      const badge = t.error
        ? '配置待修复'
        : t.installed && t.upToDate
          ? '已接入 · 就绪'
          : t.installed
            ? '路径待更新'
            : '未接入'
      const btnLabel = t.installed && t.upToDate ? '✓ 已永久接通' : t.installed ? '更新路径' : '一键接入'
      return `<article class="mcp-target-card st-${dot}">
        <div class="mcp-target-top">
          <div>
            <div class="mcp-target-name">${esc(t.name)}</div>
            <div class="mcp-target-path" title="${esc(t.configPath)}">${esc(t.configPath)}</div>
          </div>
          <span class="agent-badge badge-${dot}"><i class="hub-dot dot-${dot}"></i>${badge}</span>
        </div>
        <p class="dim">${
          t.error
            ? esc(t.error)
            : t.installed && t.upToDate
              ? '只需首次接入时重启一次该 Agent；接通后日常交接与同步全部自动实时生效，无需再点或重启。'
              : t.backupPath
                ? '点击即可自动更新，已保留原配置备份（.threadmind.bak）。'
                : '点击后自动备份原配置并写入仓库门牌号，不改动其他设置。'
        }</p>
        ${
          desktop
            ? `<div class="card-actions">
                <button type="button" class="${t.installed && t.upToDate ? 'outline' : 'solid'}" data-a="mcpInstall:${esc(t.id)}">${btnLabel}</button>
                ${t.installed ? `<button type="button" class="outline danger-btn" data-a="mcpUninstall:${esc(t.id)}">移除接入</button>` : ''}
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
          <p class="module-sub">所有项目共用这一个本地仓库。仅首次接入需重启一次对应 Agent，之后日常交接与同步全部自动实时生效。</p>
        </div>
        <div class="module-actions">
          ${desktop ? '<button type="button" class="solid" data-a="mcpInstall:all">一键全部接入</button><button type="button" class="outline" data-a="mcpTest">测试 MCP 进程</button>' : ''}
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
            <li><b>threadmind_get_handoff</b><span>1 秒读取红线、共识与停点</span></li>
            <li><b>threadmind_search_evidence</b><span>按关键词精准检索原话证据</span></li>
            <li><b>threadmind_save_checkpoint</b><span>更新当前 Agent 的进度与目录</span></li>
            <li><b>threadmind_propose_memory</b><span>提议待核对记忆（不覆盖锁定项）</span></li>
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
