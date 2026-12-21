import {defaultSyncConfig} from './incremental-sync.js'

// Only match legacy records to other legacy records. A named copy with a
// real ID must never inherit the original project's history or statistics.
export function assignProjectIds(state) {
  const byName = new Map()
  let changed = false
  for (const frame of [state,...(state.past||[]),...(state.future||[]),...(state.milestones||[])]) {
    const used = new Set(frame.data.projects.map(p=>p.id))
    for (const p of frame.data.projects) {
      if (typeof p.id==='string' && p.id.trim()) continue
      const group = byName.get(p.name) || []
      const matches = group.filter(entry=>!used.has(entry.id))
      // Desktop snapshots share immutable chat arrays by source identity.
      const shared = matches.filter(entry=>p.chats?.some(chat=>entry.sources.has(chat)))
      const entry = shared.length===1 ? shared[0] : matches.length===1 ? matches[0] : null
      const identity = entry || {id:crypto.randomUUID(),sources:new Set()}
      if (!entry) group.push(identity)
      for (const chat of p.chats||[]) identity.sources.add(chat)
      byName.set(p.name,group)
      p.id = identity.id
      used.add(p.id)
      changed = true
    }
  }
  return changed
}

// The desktop persists a whole workspace with one optimistic write lock.
// Keep scans serial, even if a wake event arrives during a timer tick.
export function syncQueue(projects, run, clock=Date.now) {
  const last = new Map()
  let running = false
  return async function tick(force=false) {
    if (running) return
    running = true
    try {
      const ids = new Set(projects().map(p=>p.id))
      for (const id of last.keys()) if (!ids.has(id)) last.delete(id)
      for (const id of ids) {
        const p = projects().find(item=>item.id===id)
        if (!p || !id) continue
        const cfg = defaultSyncConfig(p)
        if (!cfg.enabled) { last.delete(id); continue }
        const now = clock()
        const elapsed = now-last.get(id)
        if (!force && elapsed>=0 && elapsed<cfg.intervalSec*1000) continue
        // False means deferred (editing, external write or no binding).
        if (await run(p)!==false) last.set(id,now)
      }
    } finally { running = false }
  }
}

// A cursor is advanced only after the corresponding workspace commit.
const pageKey=id=>'threadmind:session-pages:v1:'+id
export function sessionPages(id,storage) {
  try {
    const pages=JSON.parse((storage??localStorage).getItem(pageKey(id)))
    if (pages && typeof pages==='object' && !Array.isArray(pages)) return pages
  } catch {}
  return {}
}
export function savePages(id,pages,storage) {
  if (!pages) return true
  try {
    const next={...sessionPages(id,storage),...pages}
    ;(storage??localStorage).setItem(pageKey(id),JSON.stringify(next))
    return true
  } catch { return false }
}
