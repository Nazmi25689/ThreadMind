const key = id => 'threadmind:sync-days:v1:' + id
const day = date => [date.getFullYear(), date.getMonth()+1, date.getDate()].join('-')
const count = n => Number.isSafeInteger(n) && n >= 0 ? n : 0

// Calendar days in local time, including daylight saving transitions.
export function syncDays(id, now = new Date(), storage) {
  if (!id) return []
  let saved
  try { saved = JSON.parse((storage ?? localStorage).getItem(key(id))) } catch {}
  return Array.from({length:7}, (_, i) => {
    const d = new Date(now)
    d.setDate(d.getDate()-i)
    const date = day(d)
    const row = saved?.[date]
    return {date, runs:count(row?.runs), errors:count(row?.errors), empty:count(row?.empty),
      added:count(row?.added), manual:Math.min(count(row?.manual),count(row?.runs)),
      observed:count(row?.observed), matchedAuto:count(row?.matchedAuto),
      firstAuto:count(row?.firstAuto), lastAuto:count(row?.lastAuto), gap:count(row?.gap)}

  })
}

export function recordSync(id, {failed=false, matched, added, manual}, now = new Date(), storage) {
  if (!id) return false
  const rows = syncDays(id, now, storage)
  const today = rows[0]
  today.runs++
  if (manual) today.manual++
  else {
    const at = now.getTime()
    if (today.lastAuto) today.gap = Math.max(today.gap, at - today.lastAuto)
    today.firstAuto = Math.min(today.firstAuto || at, at)
    today.lastAuto = Math.max(today.lastAuto, at)
    today.observed++
    if (!failed && matched > 0) today.matchedAuto++
  }
  if (failed) today.errors++
  else if (matched === 0) today.empty++
  today.added += count(added)
  try {
    (storage ?? localStorage).setItem(key(id), JSON.stringify(Object.fromEntries(rows.map(r=>[r.date,r]))))
    return true
  } catch { return false }
}

export function syncSummary(rows) {
  const sum = field => rows.reduce((n,r)=>n+r[field],0)
  const runs = sum('runs')
  if (!runs) return ''
  return '本机近 7 天 · ' + rows.filter(r=>r.runs).length + ' 天有记录 · 自动 ' +
    (runs-sum('manual')) + ' 次 · 手动 ' + sum('manual') + ' 次 · 未完成 ' +
    sum('errors') + ' 次 · 无匹配 ' + sum('empty') + ' 次 · 新增 ' + sum('added') + ' 条' +
    ' · 自动完成且有匹配 ' + rows.filter(r=>r.matchedAuto).length + '/7 天' +
    (rows.some(r=>r.runs-r.manual>r.observed) ? '（旧版自动结果未知）' : '')
}

// Older builds recorded totals only. Never infer a successful auto scan from a manual run.
export function syncReport(rows) {
  const days = [...rows].reverse()
  const time = ms => ms ? new Date(ms).toTimeString().slice(0,8) : '—'
  const lines = [['本地日期','自动次数','自动完成且有匹配','旧版自动结果未知','手动次数','未完成(含手动)','无匹配(含手动)','新增条数(含手动)','首次自动记录','末次自动记录','最长自动间隔秒(含跨日)']]
  let previous = 0
  for (const r of days) {
    const auto = r.runs - r.manual
    const gap = Math.max(r.gap, previous && r.firstAuto ? r.firstAuto - previous : 0)
    lines.push([r.date,auto,r.matchedAuto,Math.max(0,auto-r.observed),r.manual,r.errors,r.empty,r.added,
      time(r.firstAuto),time(r.lastAuto),gap ? Math.ceil(gap/1000) : '—'])
    if (r.lastAuto) previous = r.lastAuto
  }
  return '\uFEFF' + lines.map(line=>line.join(',')).join('\r\n') + '\r\n'
}

export function scanWarning(scan) {
  const parts = [['Codex',scan.codexErrors],['Antigravity',scan.agErrors],['WorkBuddy',scan.wbErrors],['自定义来源',scan.customErrors]]
    .filter(([,errors])=>errors?.length).map(([name,errors])=>name+' '+errors.length+' 段')
  if (scan.unavailable?.length) parts.push(scan.unavailable.join('、')+' 来源不可用')
  return parts.length ? '未能读取：'+parts.join('，')+'。请检查来源后重试。' : ''
}
