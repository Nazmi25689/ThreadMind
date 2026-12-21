import { useCallback, useEffect, useState } from 'react'
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  GitMerge,
  History,
  Menu,
  MessagesSquare,
  Network,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react'
import { api } from './api'
import type { BootstrapData, PageKey, ProjectState } from './types'
import { cn, formatTime, modeLabel } from './utils'
import { WorkbenchPage } from './pages/WorkbenchPage'
import { ReviewPage } from './pages/ReviewPage'
import { HandoffPage } from './pages/HandoffPage'
import { SearchPage } from './pages/SearchPage'
import { CanvasPage } from './pages/CanvasPage'
import { HistoryPage } from './pages/HistoryPage'


interface ToastMessage {
  id: number
  message: string
  tone: 'success' | 'error' | 'info' | 'warning'
}

const pages: Array<{
  key: PageKey
  label: string
  shortLabel: string
  description: string
  icon: typeof MessagesSquare
}> = [
  { key: 'workbench', label: '粘贴对话', shortLabel: '输入', description: '共同约束与两路探索材料', icon: MessagesSquare },
  { key: 'review', label: '检查结果', shortLabel: '检查', description: '逐项裁决、确认采纳与合并复检', icon: GitMerge },
  { key: 'handoff', label: '复制摘要', shortLabel: '摘要', description: '生成并冻结同一文本源的执行稿', icon: ClipboardCheck },
  { key: 'search', label: '搜索对话', shortLabel: '检索', description: '从多个项目和历史材料中找回决定', icon: Search },
  { key: 'canvas', label: '关系图', shortLabel: '画布', description: '只读查看约束、建议与冲突的关系', icon: Network },
  { key: 'history', label: '版本与用量', shortLabel: '历史', description: '历史快照与盐城平台调用记录', icon: History },
]

const validPages = new Set<PageKey>(pages.map((page) => page.key))

function initialPage(): PageKey {
  const hash = window.location.hash.replace(/^#\/?/, '') as PageKey
  return validPages.has(hash) ? hash : 'workbench'
}

export default function App() {
  const [bootstrap, setBootstrap] = useState<BootstrapData | null>(null)
  const [projectId, setProjectId] = useState('')
  const [state, setState] = useState<ProjectState | null>(null)
  const [page, setPage] = useState<PageKey>(initialPage)
  const [bootLoading, setBootLoading] = useState(true)
  const [projectLoading, setProjectLoading] = useState(false)
  const [fatalError, setFatalError] = useState('')
  const [projectError, setProjectError] = useState('')
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [toasts, setToasts] = useState<ToastMessage[]>([])

  const notify = useCallback((message: string, tone: ToastMessage['tone'] = 'success') => {
    const id = Date.now() + Math.floor(Math.random() * 1000)
    setToasts((current) => [...current.slice(-3), { id, message, tone }])
    window.setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id))
    }, 4200)
  }, [])

  const loadBootstrap = useCallback(async () => {
    setBootLoading(true)
    setFatalError('')
    try {
      const data = await api.bootstrap()
      setBootstrap(data)
      setProjectId((current) => current || data.active_project_id || data.projects[0]?.id || '')
    } catch (err) {
      setFatalError(err instanceof Error ? err.message : '无法连接本地服务')
    } finally {
      setBootLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadBootstrap()
  }, [loadBootstrap])

  useEffect(() => {
    const handleHash = () => setPage(initialPage())
    window.addEventListener('hashchange', handleHash)
    return () => window.removeEventListener('hashchange', handleHash)
  }, [])

  const loadProject = useCallback(async (id: string) => {
    if (!id) return
    setProjectLoading(true)
    setProjectError('')
    try {
      const data = await api.getProject(id)
      setState(data)
    } catch (err) {
      setProjectError(err instanceof Error ? err.message : '项目载入失败')
      setState(null)
    } finally {
      setProjectLoading(false)
    }
  }, [])

  useEffect(() => {
    if (projectId) void loadProject(projectId)
  }, [loadProject, projectId])

  const navigate = useCallback((next: PageKey) => {
    setPage(next)
    if (window.location.hash !== `#${next}`) {
      window.history.pushState(null, '', `#${next}`)
    }
    setSidebarOpen(false)
    requestAnimationFrame(() => {
      document.querySelector('.main-scroll')?.scrollTo(0, 0)
      window.scrollTo(0, 0)
    })
  }, [])

  const switchProject = (nextId: string, targetPage?: PageKey) => {
    if (!nextId) return
    if (nextId === projectId) {
      if (targetPage) navigate(targetPage)
      else setSidebarOpen(false)
      return
    }
    setProjectId(nextId)
    setSidebarOpen(false)
    if (targetPage) navigate(targetPage)
  }

  if (bootLoading && !bootstrap) {
    return (
      <div className="splash-screen">
        <div className="splash-mark"><Sparkles size={25} /></div>
        <h1>ThreadMind <span>思绪</span></h1>
        <p>正在载入本地工作台与盐城平台配置…</p>
        <span className="splash-loader" />
      </div>
    )
  }

  if (fatalError || !bootstrap) {
    return (
      <div className="splash-screen is-error">
        <div className="splash-mark"><AlertCircle size={25} /></div>
        <h1>本地服务尚未就绪</h1>
        <p>{fatalError || '无法读取项目引导数据。'}</p>
        <button className="btn btn-primary" onClick={() => void loadBootstrap()}>
          <RefreshCw size={16} /> 重新连接
        </button>
      </div>
    )
  }

  const currentPage = pages.find((item) => item.key === page) || pages[0]
  const currentProject = bootstrap.projects.find((project) => project.id === projectId)
  const platform = state?.platform || bootstrap.platform
  const unresolvedCount = state?.review?.conflicts.filter((conflict) => conflict.status !== 'resolved').length || 0
  const pendingCount = state?.merge.pending_steps.length || 0
  const reviewBadge = !state?.review ? 0 : unresolvedCount > 0 ? unresolvedCount : pendingCount > 0 ? pendingCount : 0
  const platformTone = platform.mock ? 'mock' : platform.key_configured || platform.mode === 'local' ? 'ready' : 'missing'

  const renderPage = () => {
    if (projectLoading && !state) {
      return (
        <div className="page-loading">
          <span className="spinner" />
          <strong>正在载入项目状态…</strong>
          <p>读取约束基线、两路材料、复核与历史快照。</p>
        </div>
      )
    }
    if (projectError || !state) {
      return (
        <div className="empty-state-card">
          <div className="empty-state-icon"><AlertCircle size={25} /></div>
          <h2>项目暂时无法打开</h2>
          <p>{projectError || '未找到项目数据。'}</p>
          <button className="btn btn-primary" onClick={() => void loadProject(projectId)}>
            <RefreshCw size={15} /> 重试
          </button>
        </div>
      )
    }
    switch (page) {
      case 'workbench':
        return <WorkbenchPage state={state} onStateChange={setState} onNavigate={navigate} notify={notify} />
      case 'review':
        return <ReviewPage state={state} onStateChange={setState} onNavigate={navigate} notify={notify} />
      case 'handoff':
        return <HandoffPage state={state} onStateChange={setState} onNavigate={navigate} notify={notify} />
      case 'search':
        return <SearchPage state={state} projects={bootstrap.projects} onOpenProject={switchProject} notify={notify} />
      case 'canvas':
        return <CanvasPage state={state} onNavigate={navigate} />
      case 'history':
        return <HistoryPage state={state} onNavigate={navigate} notify={notify} />
      default:
        return null
    }
  }

  return (
    <div className="app-shell">
      <aside className={cn('app-sidebar', sidebarOpen && 'is-open')}>
        <div className="brand-row">
          <button className="brand-button" onClick={() => navigate('workbench')} aria-label="回到粘贴对话">
            <span className="brand-mark"><Sparkles size={18} /></span>
            <span className="brand-copy"><strong>ThreadMind</strong><small>思绪 · AI 对话整理</small></span>
          </button>
          <button className="icon-button sidebar-close" onClick={() => setSidebarOpen(false)} aria-label="收起导航">
            <X size={18} />
          </button>
        </div>

        <section className="project-switcher">
          <label htmlFor="project-select">当前项目</label>
          <div className="select-shell">
            <select id="project-select" value={projectId} onChange={(event) => switchProject(event.target.value, 'workbench')}>
              {bootstrap.projects.map((project) => (
                <option key={project.id} value={project.id}>{project.name}</option>
              ))}
            </select>
            <ChevronDown size={15} />
          </div>
        </section>

        <nav className="sidebar-nav" aria-label="项目功能">
          <span className="nav-section-label">整理对话</span>
          {pages.slice(0, 3).map((item, index) => {
            return (
              <button key={item.key} aria-current={page === item.key ? 'step' : undefined} className={cn('nav-item', page === item.key && 'is-active')} onClick={() => navigate(item.key)}>
                <b className="flow-index">{index + 1}</b>
                <span>{item.label}</span>
                {item.key === 'review' && reviewBadge > 0 ? <b className="nav-badge is-warning">{reviewBadge}</b> : null}
                {item.key === 'handoff' && state?.merge.valid ? <b className="nav-badge is-success"><CheckCircle2 size={11} /></b> : null}
              </button>
            )
          })}

          <details className="more-tools" open={pages.slice(3).some(item => item.key === page)}>
            <summary>更多工具 <ChevronDown size={16} /></summary>
          {pages.slice(3).map((item) => {
            const Icon = item.icon
            return (
              <button key={item.key} className={cn('nav-item', page === item.key && 'is-active')} onClick={() => navigate(item.key)}>
                <Icon size={18} />
                <span>{item.label}</span>
                {item.key === 'history' && state && state.snapshots.length > 0 ? <b className="nav-badge">{state.snapshots.length}</b> : null}
              </button>
            )
          })}
          </details>
        </nav>

        <div className="sidebar-spacer" />

        <section
          className={cn('platform-card', `tone-${platformTone}`)}
          title={`模型：${platform.model} · 密钥${platform.key_configured ? '已配置' : '未配置'}`}
        >
          <div className="platform-card-head">
            <span className="platform-icon"><ShieldCheck size={15} /></span>
            <div>
              <strong>{modeLabel[platform.mode] || platform.mode || '平台状态'}</strong>
              <small>{platform.mock ? '仅演示，不会发送给 AI' : platformTone === 'ready' ? '使用 AI 检查对话' : '等待配置平台密钥'}</small>
            </div>
            <span className={cn('platform-state-dot', `is-${platformTone}`)} aria-hidden="true" />
          </div>
        </section>

        <footer className="sidebar-foot">
          <span>盐城 OPC 先锋挑战赛</span>
          <small>{currentProject ? formatTime(currentProject.updated_at) : '本地工作区'}</small>
        </footer>
      </aside>

      {sidebarOpen ? <button className="sidebar-scrim" onClick={() => setSidebarOpen(false)} aria-label="关闭导航" /> : null}

      <div className="app-main">
        <header className="topbar">
          <div className="topbar-title">
            <button className="icon-button mobile-menu" onClick={() => setSidebarOpen(true)} aria-label="打开导航">
              <Menu size={20} />
            </button>
            <div>
              <span className="topbar-breadcrumb">{currentProject?.name || state?.project.scenario_name || 'ThreadMind 工作台'}</span>
              <strong>{currentPage.label}</strong>
            </div>
          </div>

          <div className="topbar-actions">
            {state ? (
              <>
                <span className={cn('status-chip', platformTone === 'mock' && 'is-warning')}>
                  <i className="status-dot" /> {modeLabel[state.review?.mode || platform.mode] || state.review?.mode || platform.mode}
                </span>
              </>
            ) : null}
            <button
              className="icon-button refresh-button"
              onClick={() => projectId && void loadProject(projectId)}
              disabled={projectLoading}
              aria-label="刷新当前项目"
              title="刷新当前项目"
            >
              <RefreshCw size={17} className={projectLoading ? 'spin' : ''} />
            </button>
          </div>
        </header>

        <main className="main-scroll" aria-busy={projectLoading}>
          <div className="page-container">
            {renderPage()}
          </div>
        </main>

        <nav className="mobile-bottom-nav" aria-label="快捷导航">
          {pages.slice(0, 3).map((item) => {
            const Icon = item.icon
            return (
              <button key={item.key} className={cn(page === item.key && 'is-active')} onClick={() => navigate(item.key)}>
                <Icon size={18} />
                <span>{item.shortLabel}</span>
              </button>
            )
          })}
          <button className={cn(page === 'history' && 'is-active')} onClick={() => navigate('history')}>
            <BarChart3 size={18} />
            <span>历史</span>
          </button>
        </nav>
      </div>

      <div className="toast-stack" aria-live="polite" aria-atomic="false">
        {toasts.map((toast) => (
          <div key={toast.id} className={cn('toast', `tone-${toast.tone}`)}>
            <span className="toast-icon">
              {toast.tone === 'error' ? <AlertCircle size={16} /> : toast.tone === 'warning' ? <AlertCircle size={16} /> : <CheckCircle2 size={16} />}
            </span>
            <span>{toast.message}</span>
            <button onClick={() => setToasts((current) => current.filter((item) => item.id !== toast.id))} aria-label="关闭提示">
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}