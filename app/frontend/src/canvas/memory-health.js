import './memory-health.css'
import {decisionSections} from './project-overview.js'

const number=n=>Number(n||0).toLocaleString('zh-CN')
const formatBytes=bytes=>{
  const n=Math.max(0,Number(bytes)||0)
  if(n<1024)return n+' B'
  if(n<1024*1024)return (n/1024).toFixed(1)+' KB'
  return (n/(1024*1024)).toFixed(2)+' MB'
}
const labels={get_context:'任务检索',get_handoff:'项目接手',get_related:'关联与详情',get_constraints:'约束',search_evidence:'原话搜索'}

export function renderHealth(report,p,esc,btn){
  const sum=key=>report.days.reduce((n,d)=>n+d[key],0)
  const max=Math.max(1,...report.days.map(d=>d.tokens))
  const metric=(title,value)=>`<div><strong>${number(value)}</strong><span>${title}</span></div>`
  const bars=report.days.map(d=>`<div class="mh-day">
    <span>${number(d.tokens)}</span><div class="mh-rail"><i style="height:${100*d.tokens/max}%"></i></div>
    <span>${esc(d.label)}</span></div>`).join('')
  const recent=(report.latest||[]).map(r=>`<li><span>${new Date(r.at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})} · ${esc(labels[r.kind]||r.kind)}</span>
    <b>${number(r.chars)} 字符 · 约 ${number(r.tokens)} Token</b></li>`).join('')
  const issues=report.issues.map(({kind,ids},index)=>{
    const first=p.cards[ids[0]]?.title||'未命名'
    const dupAction=kind==='重复'&&ids.length>1
      ? btn('healthMergeDup:'+index,'合并重复副本（保留全部出处，可撤销）','outline mh-merge-btn')
      : ''
    return `<details><summary>${esc(kind)} · ${esc(first.slice(0,40))}（${ids.length}）</summary>
      ${dupAction}
      ${ids.map((id,i)=>{
        const c=p.cards[id]
        if(!c)return '<p>项目已更新，请刷新。</p>'
        return btn('healthCard:'+index+':'+i,
          `<b>${esc(c.title)}</b><span>${esc(c.state||'待核对')} · ${c.locked?'锁定 · ':''}${esc(c.origin||'未标来源')} · ${c.refs?.length||0} 处依据</span>
          <span>${esc(c.summary)}</span>`,'mh-card')
      }).join('')}</details>`
  }).join('')
  const label=report.semantic?'停用语义检索':'启用语义检索'
  const cache=report.cache||{fileCount:0,totalBytes:0}
  const cacheNote=`衍生向量缓存：${cache.fileCount} 个文件 · ${formatBytes(cache.totalBytes)}`
  return `<div class="mh" data-health-ready>
    <div class="mh-heading"><b>${esc(p.name)}</b><span>v${esc(report.version)}</span></div>
    <div class="mh-metrics">
      ${metric('记忆总数',report.total)}${metric('需决定',decisionSections(p)[0].length)}
      ${metric('重复副本',report.duplicates)}${metric('冲突组',report.conflicts)}
    </div>
    <div class="mh-heading"><b>近 7 天 · 返回量</b>${btn('memoryHealth','刷新','outline')}</div>
    ${report.unavailable?'<p role="alert">本地统计暂时不可用，记忆仍可读取。</p>':sum('calls')?`
      <p>${number(sum('calls'))} 次读取 · 共约 ${number(sum('tokens'))} Token · 平均约 ${number(Math.round(sum('tokens')/sum('calls')))} Token</p>
      <div class="mh-bars" aria-label="每日返回的估算 Token">${bars}</div>
      <p>自动补读 ${sum('supplements')} 张，仍需核对 ${sum('remaining')} 张次。增量省略 ${sum('delta')} 张次，约节省 ${number(sum('saved'))} Token。语义检索回退 ${sum('fallback')} 次。</p>
      <details><summary>最近读取明细</summary><ul>${recent}</ul></details>`:
      '<p>还没有读取记录。使用新版 Agent 接手或检索后，再回来查看。</p>'}
    <p class="mh-note">仅统计新版记录的项目读取。按中英文字符估算返回量，节省量只比较增量与普通首批。实际额度请看 Agent 账单。</p>
    <div class="mh-heading"><b>本机语义检索</b>${btn('healthToggle:'+(report.semantic?'off':'on'),label,'outline')}</div>
    <p>当前${report.semantic?'已启用':'已停用'}。启用后使用本机 Ollama 的 qwen3-embedding:0.6b 并缓存向量。不可用时自动按词检索。</p>
    <div class="mh-heading"><span>${esc(cacheNote)}</span>${btn('clearSemanticCache','清理向量缓存','outline')}</div>
    <p class="mh-note">清理缓存只会移除可重建的向量文件，不会删除任何项目记忆、原话或统计记录。</p>
    <div class="mh-heading"><b>关联与重复记录 · ${report.issues.length} 组</b></div>
    <p>同名、重复与已有替代关系仅供对照。展开后选择卡片查看完整出处。系统不会自动修改原卡。</p>
    ${issues||'<p>当前没有发现需要对照的分组。</p>'}
    ${btn('menu','返回历史记录与设置','outline')}
  </div>`
}
