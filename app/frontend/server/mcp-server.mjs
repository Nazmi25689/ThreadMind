import { DatabaseSync } from 'node:sqlite'
import readline from 'node:readline'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

export function defaultDbPath() {
  if (process.env.THREADMIND_DB) return process.env.THREADMIND_DB
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
  return path.join(appData, 'ThreadMind', 'memory.db')
}

function extractAnchorFilePath(rawEntry, baseDirs = []) {
  const s = String(rawEntry || '').trim()
    .replace(/[（(][^）)]*[）)]\s*$/g, '')
    .replace(/^['"`]|['"`]$/g, '')
    .trim()
  if (!s || /[\r\n]/.test(s)) return null
  try {
    if (path.isAbsolute(s) && fs.existsSync(s) && fs.statSync(s).isFile()) return path.resolve(s)
  } catch {}
  for (const base of baseDirs) {
    if (!base) continue
    try {
      const candidate = path.resolve(base, s)
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate
    } catch {}
  }
  return null
}

function hashFileSha256(filePath) {
  try {
    const stat = fs.statSync(filePath)
    if (!stat.isFile()) return null
    const buf = fs.readFileSync(filePath)
    return crypto.createHash('sha256').update(buf).digest('hex')
  } catch {
    return null
  }
}

function readGitHeadShort(startDir) {
  let dir = startDir ? path.resolve(startDir) : ''
  for (let depth = 0; depth < 8 && dir; depth++) {
    const gitPath = path.join(dir, '.git')
    try {
      if (fs.existsSync(gitPath) && fs.statSync(gitPath).isDirectory()) {
        const head = fs.readFileSync(path.join(gitPath, 'HEAD'), 'utf8').trim()
        if (head.startsWith('ref:')) {
          const refRel = head.slice(4).trim()
          const refFile = path.join(gitPath, refRel)
          if (fs.existsSync(refFile)) return fs.readFileSync(refFile, 'utf8').trim().slice(0, 12)
          const packed = path.join(gitPath, 'packed-refs')
          if (fs.existsSync(packed)) {
            const lines = fs.readFileSync(packed, 'utf8').split(/\r?\n/)
            for (const line of lines) {
              if (!line || line.startsWith('#') || line.startsWith('^')) continue
              const [sha, name] = line.split(' ')
              if (name === refRel && sha) return sha.slice(0, 12)
            }
          }
          return ''
        }
        return /^[0-9a-f]{7,40}$/i.test(head) ? head.slice(0, 12) : ''
      }
    } catch {}
    const parent = path.dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return ''
}

function anchorChangedFiles(db, pid, p, cardIds, changedFiles, workspacePath, nowIso) {
  if (!pid || !Array.isArray(cardIds) || !cardIds.length || !Array.isArray(changedFiles) || !changedFiles.length) return 0
  const baseDirs = [...new Set([workspacePath, ...projectWorkspacePaths(p)].filter(Boolean))]
  const resolvedMap = new Map()
  const gitCache = new Map()
  for (const raw of changedFiles) {
    const fp = extractAnchorFilePath(raw, baseDirs)
    if (!fp || resolvedMap.has(fp)) continue
    const sha256 = hashFileSha256(fp)
    if (!sha256) continue
    const dir = path.dirname(fp)
    if (!gitCache.has(dir)) gitCache.set(dir, readGitHeadShort(dir))
    resolvedMap.set(fp, { sha256, gitCommit: gitCache.get(dir) || '' })
  }
  if (!resolvedMap.size) return 0
  const delExisting = db.prepare('DELETE FROM memory_anchors WHERE project_id=? AND card_id=? AND file_path=?')
  const ins = db.prepare('INSERT INTO memory_anchors(project_id,card_id,file_path,sha256,git_commit,anchored_at) VALUES(?,?,?,?,?,?)')
  let count = 0
  for (const cid of cardIds) {
    const card = p.cards?.[cid]
    if (!card) continue
    card.anchors = Array.isArray(card.anchors) ? card.anchors.slice() : []
    for (const [fp, meta] of resolvedMap) {
      delExisting.run(pid, cid, fp)
      ins.run(pid, cid, fp, meta.sha256, meta.gitCommit, nowIso)
      const idx = card.anchors.findIndex((a) => a.filePath === fp)
      const rec = { filePath: fp, sha256: meta.sha256, gitCommit: meta.gitCommit }
      if (idx >= 0) card.anchors[idx] = rec
      else card.anchors.push(rec)
      count++
    }
  }
  return count
}

export function scanProjectAnchors(db, p, opts = {}) {
  const pid = String(p?.id || p?.name || '').trim()
  if (!pid) return { scannedFiles: 0, staledIds: [] }
  const rows = db.prepare('SELECT id, card_id, file_path, sha256 FROM memory_anchors WHERE project_id=?').all(pid)
  if (!rows.length) return { scannedFiles: 0, staledIds: [] }
  const currentHashes = new Map()
  for (const r of rows) {
    if (!currentHashes.has(r.file_path)) {
      currentHashes.set(r.file_path, hashFileSha256(r.file_path))
    }
  }
  const nowIso = opts.nowIso || new Date().toISOString()
  const affected = new Map()
  for (const r of rows) {
    const cur = currentHashes.get(r.file_path)
    if (cur === r.sha256) continue
    const reason = cur === null ? '锚定文件已删除' : '锚定文件已修改'
    if (!affected.has(r.card_id)) affected.set(r.card_id, reason)
  }
  if (affected.size === 0) {
    return { scannedFiles: currentHashes.size, staledIds: [] }
  }
  const applyStale = (targetProj) => {
    const mutated = []
    for (const [cid, reason] of affected) {
      const card = targetProj?.cards?.[cid]
      if (!card) continue
      const st = normalizeCardState(card.state)
      if (st === '已否决' || st === '已替代' || st === '已归档') continue
      card.stale = true
      card.stale_reason = reason
      card.stale_at = nowIso
      if (!card.locked) card.state = '待复核'
      mutated.push(cid)
    }
    return mutated
  }
  if (opts.persist === false) {
    const staledIds = applyStale(p)
    return { scannedFiles: currentHashes.size, staledIds }
  }
  const startedTx = !db.isTransaction
  if (startedTx) db.exec('BEGIN IMMEDIATE')
  try {
    const freshState = readWorkspace(db)
    const freshProj = (freshState?.data?.projects || []).find(
      (x) => (x.id && p.id && x.id === p.id) || x.name === p.name
    )
    let staledIds = []
    if (freshProj) {
      staledIds = applyStale(freshProj)
      for (const cid of staledIds) {
        if (p !== freshProj && p?.cards?.[cid]) {
          p.cards[cid].stale = freshProj.cards[cid].stale
          p.cards[cid].stale_reason = freshProj.cards[cid].stale_reason
          p.cards[cid].stale_at = freshProj.cards[cid].stale_at
          p.cards[cid].state = freshProj.cards[cid].state
        }
        upsertCardRow(db, pid, cid, freshProj.cards[cid])
      }
      if (staledIds.length > 0) {
        db.prepare('INSERT OR REPLACE INTO workspace VALUES(1,?)').run(JSON.stringify(freshState))
      }
    }
    if (startedTx) db.exec('COMMIT')
    return { scannedFiles: currentHashes.size, staledIds, state: freshState, project: freshProj }
  } catch (err) {
    if (startedTx && db.isTransaction) db.exec('ROLLBACK')
    throw err
  }
}

export function mergeBranch(db, state, p, { sourceBranch, targetBranch = 'main', outcome = 'verified' } = {}) {
  const src = String(sourceBranch || '').trim()
  const dst = String(targetBranch || 'main').trim() || 'main'
  if (!src || src === dst) throw Error('请指定有效的源暂存分支名（且不能与目标分支相同）')
  if (outcome !== 'verified' && outcome !== 'failed') throw Error('outcome 仅支持 verified 或 failed')
  const nowIso = new Date().toISOString()
  const pid = upsertProjectRow(db, p, nowIso)
  p.edges ??= []
  const mergedIds = []
  const conflictedIds = []
  const pitfallIds = []
  const discardedIds = []
  const touched = []
  for (const [id, c] of Object.entries(p.cards || {})) {
    if (!c || typeof c !== 'object') continue
    if ((c.branch_id || 'main') !== src) continue
    if (normalizeCardState(c.state) === '已归档') continue
    if (outcome === 'failed') {
      if (c.type === '问题' || c.type === '经验') {
        c.branch_id = dst
        c.state = '已确认'
        c.trust_tier = 'verified'
        c.confirmed_at = nowIso
        if (!String(c.title || '').startsWith('[避坑]')) c.title = '[避坑] ' + String(c.title || '')
        pitfallIds.push(id)
      } else {
        c.state = '已归档'
        c.archived_at = nowIso
        c.valid_to = nowIso
        discardedIds.push(id)
      }
      touched.push(id)
      continue
    }
    const conflict = detectGovernanceConflict(p, { title: c.title, summary: c.summary, type: c.type }, dst, id)
    if (conflict) {
      c.branch_id = dst
      c.state = '待确认'
      c.locked = false
      c.needsReview = true
      c.conflict_with = conflict.targetId
      c.conflict_kind = conflict.kind
      p.edges.push([id, conflict.targetId, '冲突'])
      conflictedIds.push(id)
    } else {
      c.branch_id = dst
      if (normalizeCardState(c.state) === '试用中') {
        c.state = '已确认'
        c.trust_tier = 'verified'
        c.confirmed_at = nowIso
      }
      mergedIds.push(id)
    }
    touched.push(id)
  }
  for (const cid of touched) upsertCardRow(db, pid, cid, p.cards[cid])
  if (state) db.prepare('INSERT OR REPLACE INTO workspace VALUES(1,?)').run(JSON.stringify(state))
  return { sourceBranch: src, targetBranch: dst, outcome, mergedIds, conflictedIds, pitfallIds, discardedIds }
}

function estimateTokens(s) {
  const str = String(s || '')
  let ascii = 0
  for (let i = 0; i < str.length; i++) if (str.charCodeAt(i) < 128) ascii++
  return Math.max(0, Math.ceil(ascii / 3 + (str.length - ascii) * 0.85))
}

function estimateProjectBaselineTokens(p) {
  let total = 0
  for (const c of Object.values(p?.cards || {})) {
    if (!c || typeof c !== 'object' || isSourceOnlyCard(c)) continue
    total += estimateTokens(String(c.title || '') + ' ' + String(c.summary || ''))
  }
  total += (Array.isArray(p?.handoffs) ? p.handoffs.length : 0) * 120
  return total
}

function recordRecallTrace(db, { projectId, toolName, queryText = '', branchId = 'main', injectedTokens = 0, filteredCount = 0, savedTokens = 0, cardIds = [] }) {
  if (!db || !projectId) return
  try {
    db.prepare(`INSERT INTO recall_traces(project_id,tool_name,query_text,branch_id,injected_tokens,filtered_count,saved_tokens,card_ids_json,created_at)
      VALUES(?,?,?,?,?,?,?,?,?)`).run(
      String(projectId), String(toolName), String(queryText).slice(0, 200),
      String(branchId || 'main'), Math.max(0, Math.round(injectedTokens)),
      Math.max(0, Math.round(filteredCount)), Math.max(0, Math.round(savedTokens)),
      JSON.stringify(Array.isArray(cardIds) ? cardIds.slice(0, 50) : []),
      new Date().toISOString()
    )
  } catch {}
}

export function governanceStats(db, projectId) {
  try {
    const pid = String(projectId || '').trim()
    if (!pid) return { calls: 0, injectedTokens: 0, filteredCount: 0, savedTokens: 0 }
    const row = db.prepare(`SELECT COUNT(*) AS calls,
      COALESCE(SUM(injected_tokens),0) AS injectedTokens,
      COALESCE(SUM(filtered_count),0) AS filteredCount,
      COALESCE(SUM(saved_tokens),0) AS savedTokens
      FROM recall_traces WHERE project_id=?`).get(pid)
    return {
      calls: Number(row?.calls || 0),
      injectedTokens: Number(row?.injectedTokens || 0),
      filteredCount: Number(row?.filteredCount || 0),
      savedTokens: Number(row?.savedTokens || 0),
    }
  } catch {
    return { calls: 0, injectedTokens: 0, filteredCount: 0, savedTokens: 0 }
  }
}

function initV11Schema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS projects(
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      workspaces_json TEXT NOT NULL DEFAULT '[]',
      meta_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS memory_cards(
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      topic_idx INTEGER NOT NULL DEFAULT 0,
      origin TEXT NOT NULL DEFAULT '',
      state TEXT NOT NULL DEFAULT '试用中',
      locked INTEGER NOT NULL DEFAULT 0,
      checkpoint_id TEXT NOT NULL DEFAULT '',
      trust_tier TEXT NOT NULL DEFAULT 'agent_inferred',
      branch_id TEXT NOT NULL DEFAULT 'main',
      valid_from TEXT NOT NULL DEFAULT '',
      valid_to TEXT DEFAULT NULL,
      superseded_by TEXT DEFAULT NULL,
      hit_count INTEGER NOT NULL DEFAULT 0,
      last_used_at TEXT DEFAULT NULL,
      confirmed_at TEXT DEFAULT NULL,
      token_count INTEGER NOT NULL DEFAULT 0,
      stale INTEGER NOT NULL DEFAULT 0,
      conflict_with TEXT DEFAULT NULL,
      archived_at TEXT DEFAULT NULL,
      raw_json TEXT NOT NULL DEFAULT '{}',
      FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_memory_cards_proj_state ON memory_cards(project_id, state);
    CREATE INDEX IF NOT EXISTS idx_memory_cards_proj_branch ON memory_cards(project_id, branch_id);
    CREATE INDEX IF NOT EXISTS idx_memory_cards_proj_tier ON memory_cards(project_id, trust_tier);
    CREATE TABLE IF NOT EXISTS handoff_runs(
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      agent TEXT NOT NULL,
      agent_name TEXT NOT NULL DEFAULT '',
      task_name TEXT NOT NULL DEFAULT '主任务',
      branch_id TEXT NOT NULL DEFAULT 'main',
      stage TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      workspace_path TEXT NOT NULL DEFAULT '',
      current_task TEXT NOT NULL DEFAULT '',
      payload_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS memory_anchors(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id TEXT NOT NULL,
      card_id TEXT NOT NULL,
      file_path TEXT NOT NULL,
      sha256 TEXT NOT NULL,
      git_commit TEXT NOT NULL DEFAULT '',
      anchored_at TEXT NOT NULL,
      FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY(card_id) REFERENCES memory_cards(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_memory_anchors_proj_file ON memory_anchors(project_id, file_path);
    CREATE INDEX IF NOT EXISTS idx_memory_anchors_card ON memory_anchors(card_id);
    CREATE TABLE IF NOT EXISTS evidence_links(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id TEXT NOT NULL,
      card_id TEXT NOT NULL,
      source_id TEXT NOT NULL,
      line_index INTEGER NOT NULL DEFAULT 0,
      quote_excerpt TEXT NOT NULL DEFAULT '',
      FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY(card_id) REFERENCES memory_cards(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS recall_traces(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id TEXT NOT NULL,
      tool_name TEXT NOT NULL,
      query_text TEXT NOT NULL DEFAULT '',
      branch_id TEXT NOT NULL DEFAULT 'main',
      injected_tokens INTEGER NOT NULL DEFAULT 0,
      filtered_count INTEGER NOT NULL DEFAULT 0,
      saved_tokens INTEGER NOT NULL DEFAULT 0,
      card_ids_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );
  `)
  try {
    db.exec(`
      CREATE VIRTUAL TABLE IF NOT EXISTS memory_cards_fts USING fts5(card_id UNINDEXED, project_id UNINDEXED, title, summary, type, tokenize='unicode61');
      CREATE VIRTUAL TABLE IF NOT EXISTS evidence_fts USING fts5(source_id UNINDEXED, project_id UNINDEXED, line_index UNINDEXED, content, tokenize='unicode61');
    `)
  } catch {}
}

function upsertProjectRow(db, p, now = new Date().toISOString()) {
  const pid = String(p?.id || p?.name || '').trim()
  if (!pid) return ''
  db.prepare(`INSERT INTO projects(id,name,workspaces_json,meta_json,updated_at)
    VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, workspaces_json=excluded.workspaces_json, meta_json=excluded.meta_json, updated_at=excluded.updated_at`)
    .run(pid, String(p.name || pid), JSON.stringify(projectWorkspacePaths(p)), JSON.stringify({ topics: p.topics || [], limits: p.limits || [] }), now)
  return pid
}

function upsertCardRow(db, pid, cid, c) {
  if (!pid || !cid || !c || typeof c !== 'object') return
  const title = String(c.title || '')
  const summary = String(c.summary || '')
  const type = String(c.type || '想法')
  const stateStr = String(c.state || '')
  const tier = c.trust_tier || (c.locked ? 'user_explicit' : (stateStr === '已确认' || stateStr === '执行中' || stateStr === '已完成' ? 'verified' : 'agent_inferred'))
  db.prepare(`INSERT INTO memory_cards(
    id,project_id,type,title,summary,topic_idx,origin,state,locked,checkpoint_id,
    trust_tier,branch_id,valid_from,valid_to,superseded_by,hit_count,last_used_at,
    confirmed_at,token_count,stale,conflict_with,archived_at,raw_json
  ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
  ON CONFLICT(id) DO UPDATE SET
    project_id=excluded.project_id,type=excluded.type,title=excluded.title,summary=excluded.summary,
    topic_idx=excluded.topic_idx,origin=excluded.origin,state=excluded.state,locked=excluded.locked,
    checkpoint_id=excluded.checkpoint_id,trust_tier=excluded.trust_tier,branch_id=excluded.branch_id,
    valid_from=excluded.valid_from,valid_to=excluded.valid_to,superseded_by=excluded.superseded_by,
    hit_count=excluded.hit_count,last_used_at=excluded.last_used_at,confirmed_at=excluded.confirmed_at,
    token_count=excluded.token_count,stale=excluded.stale,conflict_with=excluded.conflict_with,
    archived_at=excluded.archived_at,raw_json=excluded.raw_json`).run(
    cid, pid, type, title, summary,
    Number.isInteger(c.c) ? c.c : 0,
    String(c.origin || ''),
    stateStr || '待确认',
    c.locked ? 1 : 0,
    String(c.checkpoint || ''),
    String(tier),
    String(c.branch_id || c.branch || 'main'),
    String(c.valid_from || c.createdAt || ''),
    c.valid_to || null,
    c.superseded_by || null,
    Number.isInteger(c.hit_count) ? c.hit_count : 0,
    c.last_used_at || null,
    c.confirmed_at || null,
    Number.isInteger(c.token_count) ? c.token_count : estimateTokens(title + ' ' + summary),
    c.stale ? 1 : 0,
    c.conflict_with || null,
    c.archived_at || null,
    JSON.stringify(c)
  )
  try {
    db.prepare('DELETE FROM memory_cards_fts WHERE card_id=?').run(cid)
    db.prepare('INSERT INTO memory_cards_fts(card_id,project_id,title,summary,type) VALUES(?,?,?,?,?)').run(cid, pid, title, summary, type)
  } catch {}
}

function insertHandoffRow(db, pid, h, now = new Date().toISOString()) {
  if (!pid || !h || !h.id) return
  db.prepare(`INSERT OR REPLACE INTO handoff_runs(
    id,project_id,agent,agent_name,task_name,branch_id,stage,status,workspace_path,current_task,payload_json,created_at
  ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    String(h.id), pid, String(h.agent || ''), String(h.agentName || h.agent || ''),
    String(h.taskName || '主任务'), String(h.branchId || h.branch_id || 'main'),
    String(h.stage || ''), String(h.status || 'active'),
    String(h.workspacePath || ''), String(h.currentTask || ''),
    JSON.stringify(h), String(h.at || now)
  )
}

function syncEvidenceLinks(db, pid, cid, card, project, newSourcesMap) {
  if (!pid || !cid || !Array.isArray(card?.refs) || !card.refs.length) return
  db.prepare('DELETE FROM evidence_links WHERE card_id=?').run(cid)
  const ins = db.prepare('INSERT INTO evidence_links(project_id,card_id,source_id,line_index,quote_excerpt) VALUES(?,?,?,?,?)')
  const findSrc = db.prepare('SELECT body FROM sources WHERE id=?')
  for (const ref of card.refs) {
    if (!Array.isArray(ref)) continue
    const [k, i] = ref
    if (!Number.isInteger(k) || !Number.isInteger(i)) continue
    const sid = project.chats?.[k]
    if (typeof sid !== 'string') continue
    let lines = newSourcesMap?.get(sid)
    if (!lines) {
      const row = findSrc.get(sid)
      if (row) try { lines = JSON.parse(row.body) } catch {}
    }
    const excerpt = Array.isArray(lines) && typeof lines[i + 1] === 'string' ? lines[i + 1].slice(0, 300) : ''
    ins.run(pid, cid, sid, i, excerpt)
  }
}

function syncRelationalState(db, state) {
  const projects = Array.isArray(state?.data?.projects) ? state.data.projects : []
  const now = new Date().toISOString()
  for (const p of projects) {
    const pid = upsertProjectRow(db, p, now)
    if (!pid) continue
    for (const [cid, c] of Object.entries(p.cards || {})) {
      upsertCardRow(db, pid, cid, c)
    }
    for (const h of Array.isArray(p.handoffs) ? p.handoffs : []) {
      insertHandoffRow(db, pid, h, now)
    }
  }
}

function autoGovernLegacyCards(state, nowMs = Date.now()) {
  const nowIso = new Date(nowMs).toISOString()
  const dayMs = 86400 * 1000
  let archived = 0, trialed = 0
  for (const p of Array.isArray(state?.data?.projects) ? state.data.projects : []) {
    for (const [id, c] of Object.entries(p?.cards || {})) {
      if (!c || typeof c !== 'object') continue
      if (c.locked === true || c.type === '会话' || c.needsReview === true || c.conflict_with) continue
      const raw = typeof c.state === 'string' ? c.state.trim() : ''
      if (raw !== '待确认' && raw !== '待核对' && raw !== '') continue
      const ts = Date.parse(c.valid_from || c.createdAt || '')
      const isOld = Number.isFinite(ts) && nowMs - ts > 7 * dayMs && Number(c.hit_count || 0) === 0
      if (id.startsWith('inc_') || c.origin === 'offline' || isOld) {
        c.state = '已归档'
        c.archived_at = nowIso
        c.valid_to = nowIso
        archived++
      } else {
        c.state = '试用中'
        c.trust_tier = c.trust_tier || 'agent_inferred'
        c.valid_from = c.valid_from || c.createdAt || nowIso
        c.hit_count = Number(c.hit_count || 0)
        trialed++
      }
    }
  }
  return { archived, trialed }
}

function migrateV11IfNeeded(db, dbPath) {
  const row = db.prepare('PRAGMA user_version').get()
  const ver = row ? Number(row.user_version || 0) : 0
  if (ver >= 2) return
  const ws = db.prepare('SELECT body FROM workspace WHERE id=1').get()
  if (ws && dbPath && dbPath !== ':memory:' && fs.existsSync(dbPath)) {
    const bakName = ver < 1 ? '.pre-v1.1.bak' : '.pre-v1.1-clean.bak'
    const bak = dbPath + bakName
    if (!fs.existsSync(bak)) {
      try { fs.copyFileSync(dbPath, bak) } catch {}
    }
  }
  db.exec('BEGIN IMMEDIATE')
  try {
    const curRow = db.prepare('PRAGMA user_version').get()
    const curVer = curRow ? Number(curRow.user_version || 0) : 0
    if (curVer >= 2) {
      db.exec('COMMIT')
      return
    }
    initV11Schema(db)
    const freshWs = db.prepare('SELECT body FROM workspace WHERE id=1').get()
    if (freshWs?.body) {
      const state = JSON.parse(freshWs.body)
      if (curVer < 2) {
        autoGovernLegacyCards(state)
        db.prepare('INSERT OR REPLACE INTO workspace VALUES(1,?)').run(JSON.stringify(state))
      }
      syncRelationalState(db, state)
    }
    db.exec('PRAGMA user_version = 2')
    db.exec('COMMIT')
  } catch (err) {
    if (db.isTransaction) db.exec('ROLLBACK')
    throw err
  }
}

export function openWarehouse(dbPath = defaultDbPath()) {
  const dir = path.dirname(dbPath)
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  const db = new DatabaseSync(dbPath)
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY, path TEXT UNIQUE NOT NULL);
    CREATE TABLE IF NOT EXISTS sources(id TEXT PRIMARY KEY, body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS workspace(id INTEGER PRIMARY KEY CHECK(id=1), body TEXT NOT NULL);
  `)
  initV11Schema(db)
  migrateV11IfNeeded(db, dbPath)
  return db
}

function readWorkspace(db) {
  const row = db.prepare('SELECT body FROM workspace WHERE id=1').get()
  if (!row) return null
  return JSON.parse(row.body)
}

function writeWorkspace(db, state, newSources = []) {
  if (!db.isTransaction) throw Error('writeWorkspace 必须在 BEGIN IMMEDIATE 事务内调用')
  const insert = db.prepare('INSERT INTO sources VALUES(?,?)')
  for (const [id, lines] of newSources) {
    insert.run(id, JSON.stringify(lines))
  }
  db.prepare('INSERT OR REPLACE INTO workspace VALUES(1,?)').run(JSON.stringify(state))
}

// Canonical classification rules (mirrored in src/canvas/memory.js; kept inline so
// standalone %APPDATA%/ThreadMind/mcp-server.mjs has zero relative imports).
export const VALID_STATES = ['待确认', '探索中', '试用中', '待复核', '已确认', '执行中', '已完成', '暂缓', '已否决', '已替代', '已归档']

export function normalizeCardState(state) {
  const s = typeof state === 'string' ? state.trim() : ''
  if (s === '待核对') return '待确认'
  return VALID_STATES.includes(s) ? s : ''
}

export function isEnvInjectionText(text) {
  const s = String(text || '').trim()
  if (!s) return false
  if (/^(?:用户|AI|assistant|user)\s*[：:]\s*/i.test(s)) {
    const inner = s.replace(/^(?:用户|AI|assistant|user)\s*[：:]\s*/i, '').trim()
    if (inner !== s) return isEnvInjectionText(inner)
  }
  if (/^#\s*AGENTS\.md instructions\b/i.test(s)) return true
  if (/<INSTRUCTIONS>[\s\S]*<\/INSTRUCTIONS>/i.test(s)) return true
  if (/^<(?:environment_context|permissions instructions|collaboration_mode|skills_instructions|turn_aborted|app-context|user_instructions)[\s>]/i.test(s)) return true
  return false
}

export function isSourceOnlyCard(card) {
  if (!card || typeof card !== 'object') return false
  if (card.type === '会话') return true
  if (isEnvInjectionText(card.title) || isEnvInjectionText(card.summary)) return true
  return false
}

export function classifyCard(card) {
  if (isSourceOnlyCard(card)) return 'source'
  const norm = normalizeCardState(card?.state)
  if (norm === '已否决' || norm === '暂缓' || norm === '已替代' || norm === '已归档') return 'history'
  if (norm === '待确认' || norm === '探索中' || norm === '试用中' || norm === '待复核') return 'pending'
  if (norm === '已确认' || norm === '执行中' || norm === '已完成') {
    return card?.locked === true ? 'redline' : 'consensus'
  }
  return 'review'
}

export function classifyCards(cardsObj) {
  const out = { redlines: [], consensus: [], pending: [], review: [], history: [], source: [] }
  for (const [id, card] of Object.entries(cardsObj || {})) {
    const bucket = classifyCard(card)
    const entry = { id, card, state: normalizeCardState(card?.state), bucket }
    if (bucket === 'redline') out.redlines.push(entry)
    else if (bucket === 'consensus') out.consensus.push(entry)
    else if (bucket === 'pending') out.pending.push(entry)
    else if (bucket === 'history') out.history.push(entry)
    else if (bucket === 'source') out.source.push(entry)
    else out.review.push(entry)
  }
  return out
}

function projectWorkspaces(p) {
  const set = new Set()
  for (const a of Object.values(p?.agents || {})) {
    if (a?.workspacePath && String(a.workspacePath).trim()) set.add(String(a.workspacePath).trim())
  }
  if (p?.agWorkspace && String(p.agWorkspace).trim()) set.add(String(p.agWorkspace).trim())
  return [...set]
}

function projectCandidateList(projects) {
  return projects.map((p) => ({
    id: p.id || '',
    name: p.name,
    workspaces: projectWorkspaces(p),
  }))
}

export function projectWorkspacePaths(p) {
  const set = new Set(projectWorkspaces(p))
  if (p?.workspacePath) set.add(String(p.workspacePath).trim())
  for (const w of Array.isArray(p?.workspaces) ? p.workspaces : []) {
    if (typeof w === 'string' && w.trim()) set.add(w.trim())
  }
  return [...set].filter(Boolean)
}

const normalizeFsPath = (value) => String(value || '').trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()

export function findProjectByPaths(state, paths = []) {
  const wanted = (Array.isArray(paths) ? paths : [paths]).map(normalizeFsPath).filter(Boolean)
  if (!wanted.length) return null
  for (const p of state?.data?.projects || []) {
    for (const ws of projectWorkspacePaths(p)) {
      const w = normalizeFsPath(ws)
      if (!w) continue
      if (wanted.some((path) => path === w || path.startsWith(w + '/'))) return p
    }
  }
  return null
}

export function autoBriefing(state, project, agent = 'agent') {
  const p = project
  if (!p) {
    return '思绪（ThreadMind）已连接本地共享记忆。开工前调用 threadmind_get_handoff 了解项目停点与红线；阶段完成或结束前调用 threadmind_save_checkpoint 保存停点。'
  }
  const handoffs = Array.isArray(p.handoffs) ? p.handoffs : []
  const last = handoffs[handoffs.length - 1]
  const cards = Object.values(p.cards || {})
  const lockedCount = (Array.isArray(p.limits) ? p.limits.length : 0) + cards.filter((c) => c?.locked && ['已确认', '执行中', '已完成'].includes(normalizeCardState(c.state))).length
  const lines = [`【思绪 ThreadMind · 自动接手】项目「${p.name}」${p.id ? `（ID: ${p.id}）` : ''}`]
  if (last) {
    const when = String(last.at || '').slice(0, 16).replace('T', ' ')
    lines.push(`最新停点：${last.agentName || last.agent || '未知'}${last.taskName ? ' · ' + last.taskName : ''}${last.stage ? ' · ' + last.stage : ''}${when ? '（' + when + '）' : ''} —— ${brief(last.currentTask || '（未填写当前任务）', 160)}`)
    const next = (Array.isArray(last.nextSteps) ? last.nextSteps : []).filter(Boolean).slice(0, 2)
    if (next.length) lines.push('下一步：' + next.map((s) => brief(s, 120)).join('；'))
  } else {
    lines.push('最新停点：暂无，等待第一位 Agent 写入交接。')
  }
  lines.push(`已登记：锁定红线/硬约束 ${lockedCount} 条，记忆卡片 ${cards.length} 张。待确认卡不算现行决定。`)
  lines.push(`规则：需要细节时调用 threadmind_get_handoff（project: "${p.name}"）；改代码或查历史前用 threadmind_get_context；阶段完成或结束前必须调用 threadmind_save_checkpoint（project: "${p.name}", agent: "${agent}"）写清当前任务、已完成、下一步与验证。`)
  return lines.join('\n')
}

function resolveProject(state, query, { strict = false } = {}) {
  const projects = state?.data?.projects || []
  if (!projects.length) return { ok: false, error: '当前仓库暂无项目。', candidates: [] }
  const raw = String(query ?? '').trim()
  const candidates = projectCandidateList(projects)

  if (!raw) {
    if (strict) {
      return {
        ok: false,
        error: `写操作必须明确指定项目 ID 或唯一精确名称（拒绝默认写入激活项目）。候选项目：${JSON.stringify(candidates)}`,
        candidates,
      }
    }
    return { ok: true, project: projects[state.v?.p ?? 0] || projects[0] }
  }

  const byId = projects.filter((p) => p.id && p.id === raw)
  if (byId.length === 1) return { ok: true, project: byId[0] }
  if (byId.length > 1) {
    return {
      ok: false,
      error: `存在多个相同 ID 的项目「${raw}」，请先在思绪中整理项目。候选：${JSON.stringify(projectCandidateList(byId))}`,
      candidates: projectCandidateList(byId),
    }
  }

  const q = raw.toLowerCase()
  const exactName = projects.filter((p) => String(p.name || '').trim().toLowerCase() === q)
  if (exactName.length === 1) return { ok: true, project: exactName[0] }
  if (exactName.length > 1) {
    return {
      ok: false,
      error: `存在多个同名项目「${raw}」，拒绝${strict ? '写入' : '猜测'}，请改传稳定项目 ID。候选：${JSON.stringify(projectCandidateList(exactName))}`,
      candidates: projectCandidateList(exactName),
    }
  }

  const fuzzy = projects.filter((p) => String(p.name || '').toLowerCase().includes(q))
  if (!strict && fuzzy.length === 1) return { ok: true, project: fuzzy[0] }
  if (fuzzy.length > 0) {
    return {
      ok: false,
      error: strict
        ? `未找到与「${raw}」精确匹配的项目，拒绝模糊写入。候选项目：${JSON.stringify(projectCandidateList(fuzzy))}`
        : `关键词「${raw}」命中多个项目，请改用项目 ID 或完整名称。候选：${JSON.stringify(projectCandidateList(fuzzy))}`,
      candidates: projectCandidateList(fuzzy),
    }
  }

  return {
    ok: false,
    error: `未找到项目「${raw}」。候选项目：${JSON.stringify(candidates)}`,
    candidates,
  }
}

function statusLabel(status) {
  switch (status) {
    case 'active': return '🟢 主力使用中'
    case 'handoff': return '🟠 交接中 / 待核对'
    case 'synced': return '🔵 已同步 · 可接手'
    default: return '⚪ 较少使用 / 待命'
  }
}


// Kept self-contained: the MCP installer deploys this file without a module tree.
// Keep this module self-contained: the desktop installer copies just this file.
const offsetSchema = {type:'integer', minimum:0, description:'下一页使用返回的 nextOffset，默认 0'}
const fullSchema = {type:'boolean', default:false, description:'仅明确需要完整结果时使用，可能很长'}
const reply = value => ({content:[{type:'text',text:typeof value==='string'?value:JSON.stringify(value)}]})
function brief(value, max=160) {
  const s=String(value??'').replace(/\s+/g,' ').trim()
  return s.length<=max?s:s.slice(0,max-1).replace(/[\uD800-\uDBFF]$/,'')+'…'
}

// Page after JSON escaping. Never slice the serialized response or a card ID.
function pageRows(rows, offset, budget, limit=Infinity, render=x=>x) {
  const items=[]
  let used=0
  for(let i=offset;i<rows.length && items.length<limit;i++){
    const item=render(rows[i])
    const size=JSON.stringify(item).length+1
    if(used+size>budget)break
    items.push(item)
    used+=size
  }
  const next=offset+items.length
  return {items,total:rows.length,...(next<rows.length?
    (items.length?{nextOffset:next}:{overflow:'单条超出预算，请用 full:true 或按 ID 读取'}) : {})}
}

function compactRecall(data,args) {
  if(args.full===true){
    if(data.coverage)explainPage(data,data)
    return data
  }
  const shorten = item => {
    const out={}
    for(const [key,value] of Object.entries(item)){
      if(typeof value==='string' && key!=='id')out[key]=brief(value,key==='summary'?(data.coverage?150:240):96)
      else if(key==='evidence')out[key]=value.map(e=>({...e,session:brief(e.session,48),meta:brief(e.meta,48),quote:brief(e.quote,160),
        ...(e.quote.length>160?{truncated:true}:{})}))
      else if(key==='matched')out[key]=value?.slice(0,6).map(s=>brief(s,32))
      else if(key==='via'&&value)out[key]={...value,relation:brief(value.relation,48)}
      else out[key]=value
    }
    if(data.coverage&&item.matched&&item.summary?.length>150){
      const pos=normText(item.summary).indexOf(item.matched[0])
      if(pos>120)out.summary='…'+brief(item.summary.slice(pos-50),149)
    }
    return out
  }
  const result={...data,project:brief(data.project,80),hint:'… 为节选。按 nextOffset 续读，或改用 full:true 读取完整内容。'}
  delete result.coverage
  if(data.card)result.card=shorten(data.card)
  const rows=[]
  for(const group of ['constraints','matches','goals','progress']){
    if(!data[group])continue
    result[group]=[]
    for(const item of data[group])rows.push([group,item])
  }
  const offset=args.offset||0
  const firstMatch=rows.findIndex(([group])=>group==='matches')
  const matchLimit=args.limit??data.coverage?.limit??10
  const cap=firstMatch>=0 && offset<firstMatch+data.matches.length && firstMatch+data.matches.length-Math.max(firstMatch,offset)>matchLimit
    ? Math.max(0,firstMatch-offset)+matchLimit : Infinity
  const {items,...info}=pageRows(rows,offset,(data.coverage?5050:5600)-JSON.stringify(result).length,cap,([group,item])=>[group,shorten(typeof item==='function'?item():item)])
  for(const [group,item] of items)result[group].push(item)
  result.page=info
  if(data.coverage){
    result.page.offset=offset
    explainPage(result,data)
    if(JSON.stringify(result).length>5600)for(const check of result.coverage.followUp)delete check.title
  }
  if(data.constraints?.length){
    result.page.constraintCount=data.constraints.length
    if(offset+result.constraints.length<data.constraints.length || result.constraints.some(c=>c.summary?.endsWith('…')||c.title?.endsWith('…')))
      result.warning='有效约束有节选或未读项。请先分页或按 ID 补读完整约束。'
  }
  if(JSON.stringify(result).length>6000)return {overflow:'单条过长，请用 full:true 读取'}
  return result
}

// Resolve high-priority leads against the same project snapshot, never a second model call.
// Conservative, reversible grouping. Preserve every ID, status and reference.
function duplicateKey(c){
  return JSON.stringify([String(c.title||'').trim(),String(c.summary||'').trim(),
    c.type,c.c,normalizeCardState(c.state),!!c.locked,c.origin,c.speaker])
}
export function auditMemory(p){
  const copies=new Map(),groups=new Map(),issues=[],seen=new Set()
  const cards=p.cards||{}
  const buckets=classifyCards(cards)
  const total=Object.keys(cards).length-buckets.source.length
  function add(kind,ids){
    const key=JSON.stringify([kind,ids.slice().sort()])
    if(!seen.has(key)){seen.add(key);issues.push({kind,ids})}
  }
  for(const [id,c] of Object.entries(cards)){
    if(isSourceOnlyCard(c))continue
    if(c.summary?.trim()){
      const key=duplicateKey(c)
      if(!copies.has(key))copies.set(key,[])
      copies.get(key).push(id)
    }
    const title=normText(c.title).trim()
    if(!title)continue
    if(!groups.has(title))groups.set(title,[])
    groups.get(title).push(id)
  }
  let duplicates=0
  for(const ids of copies.values()){
    if(ids.length>1){duplicates+=ids.length-1;add('重复',ids)}
  }
  for(const ids of groups.values()){
    const active=ids.filter(id=>classifyCard(cards[id])!=='history')
    const locked=active.filter(id=>cards[id].locked)
    if(locked.length&&active.some(id=>cards[id].summary!==cards[locked[0]].summary))add('锁定冲突',active)
    else if(active.length>1&&new Set(active.map(id=>cards[id].summary)).size>1)add('同名异文',active)
  }
  for(const [from,to,relation] of p.edges||[]){
    if(from===to||!Object.hasOwn(cards,from)||!Object.hasOwn(cards,to)||
       isSourceOnlyCard(cards[from])||isSourceOnlyCard(cards[to]))continue
    if(/替代|取代/.test(relation))add('替代关系',[from,to])
    else if(/冲突|矛盾/.test(relation))add('冲突关系',[from,to])
  }
  const order=['锁定冲突','冲突关系','同名异文','替代关系','重复']
  issues.sort((a,b)=>order.indexOf(a.kind)-order.indexOf(b.kind))
  return {total,duplicates,conflicts:issues.filter(i=>i.kind.includes('冲突')).length,
    pending:buckets.pending.length+buckets.review.length,history:buckets.history.length,
    confirmed:buckets.redlines.length+buckets.consensus.length,issues}
}

function supplementContext(result,p,args){
  if(!result.coverage||args.full||args.autoRead===false||args.offset)return result
  const candidates=new Map()
  for(const c of result.constraints||[]){
    if(c.summary?.endsWith('…')||c.title?.endsWith('…'))candidates.set(c.id,'有效约束节选')
  }
  for(const check of result.coverage.followUp)candidates.set(check.id,check.reason)
  if(!candidates.size)return result
  const loaded=[],pending=[]
  for(const [id,reason] of candidates){
    const c=p.cards[id]
    if(!c||isSourceOnlyCard(c))continue
    const shown=[...result.constraints,...result.matches].find(m=>m.id===id)
    const title=String(c.title||''),summary=String(c.summary||'')
    const already=shown&&shown.title===title&&(shown.summary||'')===summary
    if(already)continue
    const item={id,state:normalizeCardState(c.state)||'待复核',bucket:classifyCard(c),
      locked:!!c.locked,title,summary,reason}
    // Keep requests bounded. Long records still require explicit, lossless paging.
    if(loaded.length>=2||JSON.stringify(item).length>810||
      JSON.stringify({...result,supplements:[...loaded,item]}).length>5650){
      pending.push(id)
      continue
    }
    loaded.push(item)
  }
  if(loaded.length)result.supplements=loaded
  result.coverage.autoRead=loaded.length
  if(pending.length)result.coverage.remaining=pending.slice(0,3)
  if(pending.length)result.coverage.advice='仍有长卡或超限项，用 full:true 分页核对。'
  else if(loaded.length)result.coverage.advice='已附卡片全文。冲突需核对，待确认项不作决定。'
  if(JSON.stringify(result).length>6000){
    delete result.coverage.remaining
    delete result.coverage.autoRead
    delete result.supplements
    result.coverage.advice='请按 ID 补读。'
  }
  return result
}

function chunkText(text,offset=0,full=false){
  let end=full?text.length:Math.min(text.length,offset+2400)
  if(end<text.length && text.charCodeAt(end-1)>=0xd800 && text.charCodeAt(end-1)<=0xdbff)end--
  // Control characters expand when JSON encoded.
  while(!full && JSON.stringify(text.slice(offset,end)).length>4950){
    end=offset+Math.floor((end-offset)/2)
    if(text.charCodeAt(end-1)>=0xd800 && text.charCodeAt(end-1)<=0xdbff)end--
  }
  return {offset,total:text.length,chunk:text.slice(offset,end),...(end<text.length?{nextOffset:end}:{})}
}

function compactHandoff(p,b,agents,fmtAgent,fmtHandoff,args) {
  const locked=new Set(Object.values(p.cards||{}).filter(c=>c?.locked).map(c=>String(c.title).trim().toLowerCase()))
  const conflict=({card:c})=>c.locked||locked.has(String(c.title).trim().toLowerCase())
  const automatic=({id,card:c})=>id.startsWith('inc_')||/^(?:(?:用户|AI|assistant|user)\s*[:：]\s*)?(?:<(?:send_user_message|request_user_input|tool_|function_|environment_context|permissions |turn_aborted)|# (?:Files? mentioned|Selected text|AGENTS\.md instructions)|@\[(?:Quote|Selection))/i.test(String(c.title||'').trim())
  const pending=[...b.pending,...b.review].reverse()
  const visible=pending.filter(e=>conflict(e)||!automatic(e))
  const rank=e=>conflict(e)?3:e.bucket==='review'||e.state==='探索中'?0:/决策|约束|决定/.test(e.card.type)?2:1
  visible.sort((a,b)=>rank(b)-rank(a))
  const focus=visible.filter(e=>rank(e)>0)
  const limits=p.limits||[]
  const critical=[...limits.map(s=>'- [红线] '+s),...b.redlines.map(cardLine)]
  function cardLine({id,card:c,state}) {
    return '- ['+state+'·'+id+'] '+c.title+'：'+c.summary+(c.refs?.length?'':' [依据待补]')
  }
  if(args.criticalOnly===true){
    const text=[...critical,...b.consensus.map(cardLine)].join('\n')
    return chunkText(text,args.offset,args.full===true)
  }
  const headings=['## 1. Agent 停点与最近变更','## 2. 锁定红线','## 3. 已确认决定','## 4. 待确认 / 待人工复核','## 5. 历史（已否决 / 暂缓 / 已替代）']
  const sections=headings.map(h=>[h])
  let remaining=2450, loaded=0
  function add(i,line){
    if(line.length+1>remaining)return false
    remaining-=line.length+1
    sections[i].push(line)
    if(i>0)loaded++
    return true
  }
  let missing=0
  for(const line of critical)if(!add(1,line))missing++
  for(const entry of b.consensus)if(!add(2,cardLine(entry)))missing++
  const index=e=>'['+e.id+'] '+brief(e.card.title,44)
  let shownConflicts=0
  for(const e of visible.slice(0,8)){
    if(add(3,(conflict(e)?'锁定冲突 ':'')+index(e)) && conflict(e))shownConflicts++
  }
  const hiddenConflicts=focus.filter(conflict).length-shownConflicts
  for(const [key,a] of agents.slice(0,4))add(0,brief(fmtAgent([key,a]),186))
  for(const h of (p.handoffs||[]).slice(-3).reverse())add(0,brief(fmtHandoff(h),265))
  for(const e of b.history.slice(-4).reverse())add(4,e.state+' '+index(e))
  const count=critical.length+b.consensus.length+pending.length+b.history.length
  return [
    '# 思绪 · '+brief(p.name,50),
    '红线 '+critical.length+' / 共识 '+b.consensus.length+' / 重点待核对 '+focus.length+'（冲突 '+focus.filter(conflict).length+'） / 探索与旧卡 '+(visible.length-focus.length)+' / 自动摘录 '+(pending.length-visible.length)+' / 历史 '+b.history.length+' / 来源入口 '+b.source.length,
    '列出 '+loaded+'/'+count+' 项（含标题索引），省略 '+(count-loaded)+' 项。Agent '+agents.length+' 个，交接共 '+(p.handoffs||[]).length+' 棒。待核对和历史不作现行决定。',
    ...(hiddenConflicts?['⚠ 另有 '+hiddenConflicts+' 条锁定冲突，请补读核对。']:[]),
    ...(missing?['⚠ 尚有 '+missing+' 条红线或共识未展示，执行前必须用 threadmind_get_handoff(criticalOnly:true) 按 nextOffset 补读。']:[]),
    ...sections.flat(),
    '… 表示节选。用 threadmind_get_handoff(full:true) 查看全部交接，threadmind_get_context 按任务检索，threadmind_search_evidence 按词查原话。'
  ].join('\n')
}

const recallTools = [
  {
    name: 'threadmind_get_context',
    description: '按任务检索，相关性不足时查看 lexicalAlternatives，先读 supplements，再按 coverage.remaining 补读。无命中时查原话。pending/review 仅供核对，history 不是当前决定。',
    annotations: { readOnlyHint: true },
    inputSchema: { type: 'object', additionalProperties: false, properties: {
      project: { type: 'string', description: '稳定 ID 或唯一完整项目名' },
      offset: offsetSchema, full: fullSchema,
      since: { type: 'string', maxLength: 64, description: '同一任务上次的 receipt。仅保留完整上文时传入' },
      inherited: { type: 'boolean', description: '已保留上次上下文才可设 true。全新对话不要启用' },
      autoRead: { type: 'boolean', default: true, description: '自动补读至多两张关键卡，超限见 coverage.remaining' },
      semantic: { type: 'boolean', description: '本机 Ollama 混合检索，默认遵循项目开关。false 只按词查。' },
      includeEvidence: { type: 'boolean', description: '附每卡最多三条本地原话摘录，默认关闭' },
      branch_id: { type: 'string', maxLength: 64, description: '可选：暂存分支名（默认 main）。查询时返回 main + 当前分支，隔离其他未合并分支。' },
      includeStale: { type: 'boolean', description: '可选：是否包含已过期（stale / 待复核）的记忆卡片，默认过滤。' },
      task: { type: 'string', minLength: 1, maxLength: 500 },
      limit: { type: 'integer', minimum: 1, maximum: 50, description: '省略时任务自动取 3/6/10 条' },
    }, required: ['project', 'task'] },
  },
]

const aliases=[['画布','canvas'],['配色','颜色','色彩'],['二维','2d'],['三维','3d'],['隐私','保密'],['同步','增量采集'],['导入','import']]
const genericTerms=new Set(['包含','之间','其他','结果','问题','意思'])
const genericBoundary=new RegExp([...genericTerms].join('|'),'g')
function keywords(task){
  const text=task.normalize('NFKC').toLowerCase().replace(/重新设计|重新|继续|优化|帮我|请帮忙|一下|关于|如何|这个|我们的|需要|改进|调整|修改|设计一下|哪些|怎么|之前|判断|什么|能否|是否|可以|改得|更好|应该|对应的|还是|在哪|怎么办|的时候|内容|查看|增加|修复|一个/g,' ')
  const terms=new Set()
  // Separate generic terms before forming bigrams, so 普查结果 cannot match 检查结果 via 查结.
  const separated=text.replace(genericBoundary,' $& ')
  for(const token of separated.match(/[a-z0-9_]+|[\p{Script=Han}]+/gu)||[]){
    if(/^[a-z0-9_]/.test(token)||token.length===1)terms.add(token)
    else for(let i=0;i<token.length-1;i++)terms.add(token.slice(i,i+2))
  }
  if(!terms.size&&task.trim().length<=8)terms.add(normText(task.trim()))
  for(const group of aliases)if(group.some(x=>text.includes(x)))for(const word of group)terms.add(word)
  return [...terms].slice(0,64)
}

// Local, one-way expansion. Do not recursively expand suggestions or treat them as decisions.
function taskLimit(task){
  if(/架构|迁移|重构|发布|隐私|删除|全局|同步|安全/.test(task))return 10
  if(/错别字|拼写|改名|字号|标点/.test(task))return 3
  return 6
}
const concepts=[
  ['工作台 界面 ui 改版 视觉', '布局 配色 颜色 背景 点阵 高饱和 疲劳 状态标签 界面 ui 偏好'],
  ['操作体验 易用 新手 上手 文案 术语','简化 复杂 专业名词 通俗 易懂'],
  ['配色 色彩 颜色 背景色 底色 色块','颜色 色彩 配色 底色 图例 标签'],
  ['含义 意思 含意 寓意','含义 说明 解释'],
  ['案例 例子 实例','案例 实例 示例'],
  ['跨平台 多平台','多平台 跨平台'],
  ['摘要 概要 简报','摘要 概要 总结'],
  ['交接包 接手包','交接包 接手包'],
  ['容错 拖累 连累 一条失败 部分失败','容错 逐条 降级 隔离'],
  ['手势 触控 滚轮 放大 缩小 缩放','缩放 双指 长按 滚轮'],
  ['排列 方向 排版 布局','横向 纵向 上下 左右 布局'],
  ['层次 层级 父子 从属','祖先 层级 归属 分支'],
  ['翻页 下一页 上一页 分页','翻页 页码 分页'],
  ['性能 提速 卡顿 延迟 加速','开销 性能 缓存 重建 耗时 优化'],
  ['立体 三维 3d','空间 三维 3d 旋转 遮挡'],
  ['撤销 撤回 恢复 回退 重做','撤销 撤回 重做 恢复'],
  ['影响 波及 连带 牵连','影响 关联 连带'],
  ['证据 来源 原话 出处 追溯 聊天记录','原话 出处 引用 溯源 对照'],
  ['历史 最初 缘由 为何 初衷','缘起 最初 原因 来由 初始'],
  ['交接 继承 接手 接力','交接 停点 接手 接力'],
  ['同步 增量 自动采集','同步 增量 采集 绑定'],
  ['分层 提炼 分级','分层 三级 提炼'],
  ['隐私 保密 云端 上云 上传 外发 云同步','隐私 离线 本地 上传 外发 脱敏 授权'],
  ['失败 报错 异常 错误','容错 校验 失败 降级 重试'],
  ['比赛 参赛 答辩 路演','参赛 比赛 答辩 演示 案例'],
  ['重连 重新连接 重启','重启 刷新 重新连接 重连'],
  ['助手 智能体 agent','agent 助手 智能体'],
].map(([triggers,words])=>[triggers.split(' '),words.split(' ')])
const normText=s=>String(s??'').normalize('NFKC').toLowerCase()
const caution=/禁止|不要|不得|必须|只能|不允许|不再|否决|拒绝|避免|不能上传/
const identifierPattern=/^[a-z][a-z0-9_]{2,}$/
function rankTask(p,byId,fixed,task,fixedHits){
  const query=normText(task)
  const terms=new Map()
  for(const word of keywords(task)){
    if((word.length===1&&query.length>1) || /^(怎么|什么|能否|可以|哪些|是否|一下|继续|这个|那个|之前|我们|思绪|时候|还是|是不是|为什么)$/.test(word))continue
    if(word.startsWith('的') && word.length===2 && query.length>2)continue
    const generic=genericTerms.has(word)
    terms.set(word,generic && query.length>word.length ? .25 : query.includes(word) ? 1 : .65)
  }
  for(const [triggers,words] of concepts){
    if(!triggers.some(w=>query.includes(w)))continue
    for(const w of words)if(!terms.has(w))terms.set(w,.72)
  }
  if(/交接|接手|接力/.test(query) && /摘要|概要|简报|总结/.test(query)){
    for(const word of ['交接包','接手包'])if(!terms.has(word))terms.set(word,.72)
  }
  // Keywords are normalized ASCII tokens. Avoid matching names like "git" in "digital".
  const identifiers=new Map([...terms.keys()].filter(w=>identifierPattern.test(w)).map(w=>[w,new RegExp('\\b'+w+'\\b')]))
  const latest=new Map()
  for(const [index,event] of (p.history||[]).entries()){
    for(const change of event.changes||[])latest.set(change.key,index+1)
  }
  const hits=new Map(),freq=new Map()
  for(const [id,e] of byId){
    const fields=[e.card.title,e.card.summary,e.topic].map(normText)
    const matches=[]
    for(const [word,weight] of terms){
      const pattern=identifiers.get(word)
      const pos=fields.findIndex(f=>pattern ? pattern.test(f) : f.includes(word))
      if(pos<0)continue
      if(fixed.has(id)){
        if(weight===1 && pos!==2)fixedHits.add(id)
        continue
      }
      freq.set(word,(freq.get(word)||0)+1)
      matches.push({word,weight,pos})
    }
    if(matches.some(m=>m.weight>.25))hits.set(id,matches)
  }
  const ranks=new Map()
  for(const [id,matches] of hits){
    const {card,bucket}=byId.get(id)
    for(const m of matches){
      const rarity=Math.log(1+(byId.size+1)/(1+freq.get(m.word)))
      // Explicit technical identifiers distinguish similar actions on different tools.
      const identifier=m.weight===1 && identifiers.has(m.word)
      m.points=m.weight*[1,.68,.32][m.pos]*rarity*(identifier ? 1.8 : 1)
    }
    matches.sort((a,b)=>b.points-a.points)
    const isTrial = normalizeCardState(card?.state) === '试用中'
    const importance=bucket==='consensus'?1.55:isTrial?0.82:bucket==='history'?1.25:
      /决策|约束|决定|经验|要求|偏好/.test(card.type)?1.28:1
    const bonus=caution.test(card.title+' '+card.summary)?1.12:1
    // Reward a named tool next to the requested action, even in reverse order.
    const direct=matches.filter(m=>m.weight===1 && m.pos!==2)
    const names=direct.filter(m=>identifiers.has(m.word))
    let adjacent=false
    if(names.length){
      const fields=[card.title,card.summary].map(s=>normText(s).replace(/\s+/g,''))
      adjacent=names.some(({word})=>direct.some(m=>m.word!==word &&
        fields.some(s=>s.includes(word+m.word)||s.includes(m.word+word))))
    }
    // Auto-excerpts often have inferred types and a repeated title. Prefer curated
    // records on close scores, without suppressing unique matches in raw notes.
    const raw=id.startsWith('inc_')&&bucket!=='consensus'&&!card.locked
    const lengthPenalty=Math.max(1,Math.sqrt(String(card.summary||'').length/125))*(raw?1.55:1)
    const score=matches.slice(0,7).reduce((total,m,i)=>total+m.points/(1+i*.25),0)
    ranks.set(id,{score:score*importance*bonus*(adjacent ? 1.35 : 1)/lengthPenalty,recent:latest.get(id)||0,
      matched:matches.map(m=>m.word),direct:direct.length>0})
  }
  return ranks
}

// Group only identical pending cards after semantic boosts and graph expansion.
// Preserve individual IDs for paging, including separate evidence references.
function orderCandidates(ranks,byId,compare){
  const seen=new Set()
  const unique=[],copies=[]
  for(const row of [...ranks].sort(compare)){
    const [id,r]=row
    const {card,bucket}=byId.get(id)
    if(!card.locked && bucket==='pending' && card.summary?.trim()){
      const key=duplicateKey(card)
      if(seen.has(key)&&!r.reviewEdge){copies.push(row);continue}
      seen.add(key)
    }
    unique.push(row)
  }
  return unique.concat(copies)
}

function recallReason(entry,lockedTitles){
  if(entry.bucket==='history')return '历史，核对是否已否决或替代'
  if(entry.bucket==='consensus')return '现行共识'
  const c=entry.card
  if(c.locked||lockedTitles.has(normText(c.title).trim()))return '锁定冲突，需核对'
  if((!entry.id.startsWith('inc_')&&/约束|要求|偏好/.test(c.type))||caution.test(c.title+' '+c.summary))return '可能有约束，尚未确认'
  return ''
}

// Coverage refers to retrieved candidates only, never to everything the user may have said.
function addCoverage(result,ranked,byId,limit){
  const locked=new Set([...byId.values()].filter(e=>e.card.locked).map(e=>normText(e.card.title).trim()).filter(Boolean))
  const checks=[]
  const minimum=(ranked[0]?.[1].score||0)*.35
  for(const [i,[id,rank]] of ranked.entries()){
    const entry=byId.get(id)
    const reason=rank.reviewEdge?'冲突、否决或替代关系，需核对':recallReason(entry,locked)
    if(!reason)continue
    const priority=reason.startsWith('锁定')||rank.reviewEdge?3:
      entry.bucket==='history'||entry.bucket==='consensus'?2:1
    if(priority<3 && (i>=Math.max(8,limit)||rank.score<minimum))continue
    if(priority===1 && id.startsWith('inc_') && (!rank.direct||i>1))continue
    checks.push({id,reason,priority,title:brief(entry.card.title,32),index:i})
  }
  checks.sort((a,b)=>b.priority-a.priority)
  result.coverage={limit,direct:ranked.filter(([,r])=>r.direct).length,checks}
}

function explainPage(result,data){
  const visible=new Map(result.matches.map(m=>[m.id,m]))
  const {direct,checks,limit}=data.coverage
  const followUp=[]
  const clipped=m=>m.summary?.endsWith('…')||m.summary?.startsWith('…')||m.title?.endsWith('…')
  const conflicts=checks.filter(c=>c.priority===3).length
  const start=Math.max(0,(result.page?.offset??0)-data.constraints.length)
  for(const {id,priority,reason,title,index} of checks){
    if(index<start&&!visible.has(id))continue
    const m=visible.get(id)
    if(!m||clipped(m)||priority===3)followUp.push({id,reason,...(!m?{title}:{})})
    if(followUp.length===3)break
  }
  const first=result.matches[0]
  if(!followUp.length&&first&&clipped(first)&&limit>3)
    followUp.push({id:first.id,reason:'首条为节选，依赖该信息时补读'})
  const advice=conflicts?'有冲突或替代关系，先按 ID 核对，必要时翻页。':!data.total?'无匹配，换项目术语或用 search_evidence 查原话，不能推断不存在。':
    !direct?'仅间接匹配，先核对原话。':followUp.length?'有未展示或需核对的候选，用 threadmind_get_context(full:true) 或 threadmind_get_handoff(full:true) 补读。':'仅统计检索命中，不能证明没有遗漏。'
  result.coverage={limit,direct,conflicts,shown:visible.size,otherCandidates:data.total-visible.size,followUp,advice}
}

// Optional local embeddings. Only loopback requests. Persist derived vectors for opted-in projects.
const embedModel='qwen3-embedding:0.6b'
function enabledFor(project) {
  try {
    const file=path.join(path.dirname(defaultDbPath()),'semantic-projects.json')
    const config=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''))
    return Array.isArray(config.projects)&&config.projects.includes(project.id||project.name)
  }catch{return false}
}

async function localEmbeddings(input,signal){
  const response=await fetch('http://127.0.0.1:11434/api/embed',{
    method:'POST',redirect:'error',signal,headers:{'content-type':'application/json'},
    body:JSON.stringify({model:embedModel,input,truncate:false,keep_alive:'5m'})
  })
  if(!response.ok)throw Error('embed unavailable')
  return (await response.json()).embeddings
}

function unitVector(values){
  if(!Array.isArray(values)||values.length!==1024||!values.every(Number.isFinite))throw Error('invalid embedding')
  const length=Math.sqrt(values.reduce((sum,n)=>sum+n*n,0))
  if(!Number.isFinite(length)||!length)throw Error('invalid norm')
  return Float32Array.from(values,v=>v/length)
}

// Cache records contain only SHA-256 hashes and 1024 float32 components.
// A corrupt or missing file is never authoritative and can be rebuilt.
function loadVectors(file){
  if(!file)return new Map()
  try{
    const bytes=fs.readFileSync(file)
    const index=new Map()
    if(bytes.length%4128)return index
    for(let i=0;i<bytes.length;i+=4128){
      const hash=bytes.toString('hex',i,i+32)
      const vector=new Float32Array(bytes.buffer.slice(bytes.byteOffset+i+32,bytes.byteOffset+i+4128))
      const norm=vector.reduce((sum,n)=>sum+n*n,0)
      if(Math.abs(norm-1)<.001)index.set(hash,vector)
    }
    return index
  }catch{return new Map()}
}
function saveVectors(file,index){
  if(!file)return
  const temp=file+'.'+crypto.randomUUID()+'.tmp'
  try{
    fs.mkdirSync(path.dirname(file),{recursive:true})
    const chunks=[]
    for(const [hash,vec] of index)chunks.push(Buffer.from(hash,'hex'),Buffer.from(vec.buffer))
    fs.writeFileSync(temp,Buffer.concat(chunks),{flag:'wx',mode:0o600})
    fs.renameSync(temp,file)
  }catch{
    try{fs.unlinkSync(temp)}catch{}
  }
}

export function createLocalIndex(embed=localEmbeddings,cacheDir){
  // Retain one project in RAM. Check text on every request, including edited and removed cards.
  let owner,cache=new Map()
  return async function lookup(project,task){
    let model=embedModel
    if(embed===localEmbeddings){
      const response=await fetch('http://127.0.0.1:11434/api/tags',{redirect:'error',signal:AbortSignal.timeout(1500)})
      const local=(await response.json()).models.find(m=>m.name===embedModel&&!m.remote_model&&!m.remote_host)
      if(!local?.digest)throw Error('missing local model')
      model=local.digest
    }
    const key=crypto.createHash('sha256').update(JSON.stringify([model,project.id||project.name])).digest('hex')
    const file=cacheDir?path.join(cacheDir,key+'.vec'):null
    const previous=owner===key?cache:loadVectors(file)
    const rows=new Map(),missing=new Map()
    for(const [id,c] of Object.entries(project.cards||{})){
      if(isSourceOnlyCard(c))continue
      const text=brief(c.title,120)+'\n'+brief(c.summary,420)
      const hash=crypto.createHash('sha256').update(text).digest('hex')
      rows.set(id,hash)
      if(!previous.has(hash))missing.set(hash,text)
    }
    if(!rows.size){
      if(previous.size)saveVectors(file,new Map())
      owner=key
      cache=new Map()
      return new Map()
    }
    const signal=AbortSignal.timeout(missing.size?22000:4500)
    const next=new Map()
    const todo=[...missing]
    for(let i=0;i<todo.length;i+=24){
      const batch=todo.slice(i,i+24)
      const vectors=await embed(batch.map(([,text])=>text),signal)
      if(vectors.length!==batch.length)throw Error('incomplete batch')
      for(const [j,[hash]] of batch.entries())next.set(hash,unitVector(vectors[j]))
    }
    const [query]=await embed([task],signal)
    const q=unitVector(query)
    const scores=new Map()
    for(const [id,hash] of rows){
      const vector=next.get(hash)||previous.get(hash)
      next.set(hash,vector)
      let score=0
      for(let i=0;i<q.length;i++)score+=q[i]*vector[i]
      scores.set(id,score)
    }
    if(missing.size||previous.size!==next.size)saveVectors(file,next)
    cache=next
    owner=key
    return scores
  }
}
const localIndex=createLocalIndex()
const cachedIndex=createLocalIndex(localEmbeddings,path.join(path.dirname(defaultDbPath()),'semantic-cache'))

function mergeSemantic(ranks,byId,fixed,scores){
  const candidates=[...scores].filter(([id])=>byId.has(id)&&!fixed.has(id))
    .sort((a,b)=>b[1]-a[1])
  const best=candidates[0]?.[1]||0
  if(best<.5)return
  let scale=0
  for(const r of ranks.values())scale=Math.max(scale,r.score)
  if(!scale)scale=1
  const seen=new Set()
  let n=0
  for(const [id,similarity] of candidates){
    if(similarity<Math.max(.5,best-.12)||n>=12)break
    const entry=byId.get(id)
    const key=JSON.stringify([entry.card.title,entry.card.summary,entry.card.state])
    if(seen.has(key))continue
    seen.add(key)
    const rank=ranks.get(id)||{score:0}
    // Raw excerpts are useful leads but should not dominate recorded decisions.
    const curated=!id.startsWith('inc_')||entry.card.locked||entry.bucket==='consensus'
    const boost=scale*(curated ? .94 : .55)/(1+n*.32)
    rank.score+=boost
    rank.semantic=true
    ranks.set(id,rank)
    n++
  }
}

// Calls enter through the stdio dispatcher. Writes keep the original synchronous path.
export async function callToolAsync(db,name,args={},lookup,snapshot){
  const standard=()=>callTool(db,name,args,snapshot?{state:snapshot}:undefined)
  if(name!=='threadmind_get_context'||args.semantic===false||typeof args.task!=='string'||
    !args.task.trim()||args.task.length>500||typeof args.project!=='string')return standard()
  const state=snapshot??readWorkspace(db)
  if(!state)return standard()
  const selected=resolveProject(state,args.project,{strict:true})
  if(!selected.ok)return standard()
  const enabled=enabledFor(selected.project)
  if(!enabled&&args.semantic!==true)return standard()
  lookup??=enabled?cachedIndex:localIndex
  if((args.offset!==undefined&&(!Number.isSafeInteger(args.offset)||args.offset<0))||
    (args.limit!==undefined&&(!Number.isInteger(args.limit)||args.limit<1||args.limit>50))||
    (args.includeEvidence!==undefined&&typeof args.includeEvidence!=='boolean'))return standard()
  let scores
  try{scores=await lookup(selected.project,args.task)}catch{scores=null}
  return callTool(db,name,args,{state,scores})
}

const digest=value=>crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex')
const receiptTTL=7*24*60*60*1000
function openHistory(directory){
  const db=new DatabaseSync(path.join(directory,'recall-history.db'))
  db.exec(`PRAGMA busy_timeout=700;
    CREATE TABLE IF NOT EXISTS receipts(token TEXT PRIMARY KEY,scope TEXT,at INTEGER,items TEXT);
    CREATE TABLE IF NOT EXISTS reads(at INTEGER,project TEXT,kind TEXT,chars INTEGER,tokens INTEGER,
      supplements INTEGER,remaining INTEGER,delta INTEGER,saved INTEGER,fallback INTEGER);
    CREATE INDEX IF NOT EXISTS reads_project ON reads(project,at)`)
  return db
}

// A receipt describes only the first page the caller actually received.
// The client must explicitly attest that it still holds the previous context.
function incremental(history,p,args,body,now){
  if(args.full||args.offset||!body.coverage||!Array.isArray(body.matches))return body
  const scope=digest([p.id||p.name,args.task,args.limit??null,!!args.includeEvidence,
    args.autoRead!==false,args.semantic??null,body.retrieval||'lexical','0.8.0'])
  const entries=body.matches.map(m=>[m.id,digest([p.cards[m.id],m])])
  const receipt=crypto.randomUUID()
  let result={...body,receipt}
  if(args.since&&args.inherited===true){
    const row=history.prepare('SELECT items FROM receipts WHERE token=? AND scope=? AND at>=?')
      .get(args.since,scope,now-receiptTTL)
    if(row){
      const previous=new Map(JSON.parse(row.items)), current=new Map(entries)
      const important=new Set([...(body.coverage.followUp||[]),...(body.supplements||[])].map(x=>x.id))
      const keep=body.matches.filter(m=>m.locked||m.reviewRequired||m.bucket==='consensus'||m.bucket==='history'||
        important.has(m.id)||/约束|要求/.test(m.type)||caution.test(m.title+' '+m.summary)||
        previous.get(m.id)!==current.get(m.id))
      const omitted=entries.length-keep.length
      const leftPage=[...previous.keys()].filter(id=>!current.has(id))
      const candidate={...result,matches:keep,delta:{omitted,leftPage,
        note:'仅省略已继承的相同匹配。leftPage 项已退出本页，请勿沿用旧状态。'}}
      if(omitted&&JSON.stringify(candidate).length<JSON.stringify(result).length){
        result=candidate
        result.coverage={...body.coverage,shown:keep.length}
      }else result.delta={omitted:0,leftPage}
    }else result.reset='凭据过期或不匹配，返回普通首批。'
  }else if(args.since)result.reset='未确认继承上文，返回普通首批。'
  if(JSON.stringify(result).length>6000)return body
  history.prepare('INSERT INTO receipts VALUES(?,?,?,?)').run(receipt,scope,now,JSON.stringify(entries))
  history.prepare('DELETE FROM receipts WHERE at<?').run(now-receiptTTL)
  history.prepare('DELETE FROM receipts WHERE rowid IN (SELECT rowid FROM receipts ORDER BY rowid DESC LIMIT -1 OFFSET 512)').run()
  return result
}

// Report estimates separately from the exact number of returned Unicode characters.
function estimate(text){
  let ascii=0,other=0
  for(const ch of text)ch.codePointAt(0)<128?ascii++:other++
  return {chars:ascii+other,tokens:Math.ceil(ascii/3+other*.85)}
}
export function semanticCacheStats(directory){
  if(!directory)return {fileCount:0,totalBytes:0}
  const cacheDir=path.join(directory,'semantic-cache')
  if(!fs.existsSync(cacheDir))return {fileCount:0,totalBytes:0}
  let fileCount=0,totalBytes=0
  try{
    for(const entry of fs.readdirSync(cacheDir,{withFileTypes:true})){
      if(!entry.isFile()||!/\.(vec|tmp)$/i.test(entry.name))continue
      try{
        totalBytes+=fs.statSync(path.join(cacheDir,entry.name)).size
        fileCount++
      }catch{}
    }
  }catch{}
  return {fileCount,totalBytes}
}
export function clearSemanticCache(directory){
  if(!directory)return {ok:true,removedCount:0,freedBytes:0}
  const cacheDir=path.join(directory,'semantic-cache')
  if(!fs.existsSync(cacheDir))return {ok:true,removedCount:0,freedBytes:0}
  let removedCount=0,freedBytes=0
  for(const entry of fs.readdirSync(cacheDir,{withFileTypes:true})){
    if(!entry.isFile()||!/\.(vec|tmp)$/i.test(entry.name))continue
    const full=path.join(cacheDir,entry.name)
    try{
      const size=fs.statSync(full).size
      fs.unlinkSync(full)
      removedCount++
      freedBytes+=size
    }catch{}
  }
  return {ok:true,removedCount,freedBytes}
}
function historyKey(p){return digest([p.id||p.name])}
const day=86400000
// Called only after the desktop successfully persisted a legacy upgrade.
// Ambiguous names must never transfer a semantic opt-in to another project.
export function migrateLocalProjectKeys(directory,before,after) {
  const changes = new Map()
  for (const [index,old] of before.entries()) {
    const p = after[index]
    if (old.id?.trim() || !old.name || !p?.id || p.name!==old.name) continue
    if (before.filter(item=>item.name===old.name).length!==1 ||
        before.some(item=>item.id===old.name || item.id===p.id)) continue
    changes.set(old.name,p.id)
  }
  if (!changes.size) return
  const file=path.join(directory,'semantic-projects.json')
  if (fs.existsSync(file)) {
    const config=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''))
    if (config.projects.some(key=>changes.has(key))) {
      config.projects=[...new Set(config.projects.map(key=>changes.get(key)??key))]
      const tmp=file+'.'+crypto.randomUUID()+'.tmp'
      fs.writeFileSync(tmp,JSON.stringify(config),{flag:'wx'})
      fs.renameSync(tmp,file)
    }
  }
  if (!fs.existsSync(path.join(directory,'recall-history.db'))) return
  const db=openHistory(directory)
  try {
    const move=db.prepare('UPDATE reads SET project=? WHERE project=?')
    for (const [name,id] of changes) move.run(historyKey({id}),historyKey({name}))
  } finally { db.close() }
}

export function memoryReport(db,project,directory,enabled){
  const selected=resolveProject(readWorkspace(db),project,{strict:true})
  if(!selected.ok)throw Error('请先选择唯一的已保存项目')
  const p=selected.project
  const key=historyKey(p)
  const configFile=path.join(directory,'semantic-projects.json')
  const projectKey=p.id||p.name
  let config={projects:[]}
  if(fs.existsSync(configFile))config=JSON.parse(fs.readFileSync(configFile,'utf8').replace(/^\uFEFF/,''))
  if(!Array.isArray(config.projects))throw Error('语义检索配置无效')
  if(typeof enabled==='boolean'){
    const projects=new Set(config.projects)
    if(enabled)projects.add(projectKey)
    else projects.delete(projectKey)
    config.projects=[...projects]
    const tmp=configFile+'.'+crypto.randomUUID()+'.tmp'
    fs.writeFileSync(tmp,JSON.stringify(config),{flag:'wx'})
    fs.renameSync(tmp,configFile)
  }
  const report={...auditMemory(p),semantic:config.projects.includes(projectKey),cache:semanticCacheStats(directory),days:[],version:'1.0.0-rc.3'}
  let history
  try{
    history=openHistory(directory)
    const start=new Date()
    start.setHours(0,0,0,0)
    start.setDate(start.getDate()-6)
    const date=new Date(start)
    for(let i=0;i<7;i++){
      const from=date.getTime(),label=(date.getMonth()+1)+'/'+date.getDate()
      date.setDate(date.getDate()+1)
      const stats=history.prepare(`SELECT count(*) calls,coalesce(sum(chars),0) chars,
        coalesce(sum(tokens),0) tokens,coalesce(sum(supplements),0) supplements,
        coalesce(sum(remaining),0) remaining,coalesce(sum(delta),0) delta,
        coalesce(sum(saved),0) saved,coalesce(sum(fallback),0) fallback
        FROM reads WHERE project=? AND at>=? AND at<?`).get(key,from,date.getTime())
      report.days.push({label,...stats})
    }
    report.latest=history.prepare('SELECT at,kind,chars,tokens,supplements,remaining,saved FROM reads WHERE project=? ORDER BY rowid DESC LIMIT 8').all(key)
  }catch{report.unavailable=true}
  finally{history?.close()}
  return report
}

export async function trackedRead(db,name,args={},directory){
  const context=name==='threadmind_get_context'
  if(!directory||!['threadmind_get_context','threadmind_get_handoff','threadmind_search_evidence'].includes(name))return callToolAsync(db,name,args)
  const state=readWorkspace(db)
  const selected=state&&resolveProject(state,args.project,{strict:context})
  if(!selected?.ok)return callToolAsync(db,name,args)
  const response=context ? await callToolAsync(db,name,args,undefined,state) : callTool(db,name,args,{state})
  if(response.isError)return response
  let history
  try{
    const original=response.content[0].text
    const body=context?JSON.parse(original):{}
    history=openHistory(directory)
    const now=Date.now()
    const data=context?incremental(history,selected.project,args,body,now):body
    const text=context?JSON.stringify(data):original
    const {chars,tokens}=estimate(text)
    const saved=data.delta?.omitted?Math.max(0,estimate(original).tokens-tokens):0
    history.prepare('INSERT INTO reads VALUES(?,?,?,?,?,?,?,?,?,?)').run(now,historyKey(selected.project),
      name.slice(11),chars,tokens,data.supplements?.length||0,data.coverage?.remaining?.length||0,
      data.delta?.omitted||0,saved,Number(data.retrieval==='lexical-fallback'))
    history.prepare('DELETE FROM reads WHERE at<?').run(now-30*day)
    return reply(text)
  }catch{return response}
  finally{history?.close()}
}

function recall(db,p,name,args,semantic){
  const {task,includeEvidence=false}=args
  const limit=args.limit===undefined?(typeof task==='string'?taskLimit(task):10):args.limit
  const context=true
  const valid=s=>typeof s==='string'&&s.trim()&&s.length<=500
  if(!Number.isInteger(limit)||limit<1||limit>50||typeof includeEvidence!=='boolean'||
    (!valid(task)))throw Error('请核对任务（1–500 字）及返回数量（1–50）')
  const queryBranch = String(args.branch_id || 'main').trim() || 'main'
  const byId=new Map()
  let staleFilteredCount = 0
  for(const [id,card] of Object.entries(p.cards||{})){
    const bucket=classifyCard(card)
    if(bucket==='source')continue
    const cardBranch = String(card?.branch_id || 'main').trim() || 'main'
    if (cardBranch !== 'main' && cardBranch !== queryBranch) continue
    const normState=normalizeCardState(card?.state)
    if(args.full!==true && normState==='已归档')continue
    if(args.full!==true && args.includeStale!==true && (card?.stale===true || normState==='待复核')){
      staleFilteredCount++
      continue
    }
    byId.set(id,{id,card,bucket,topic:p.topics?.[card.c]||''})
  }
  const sources=new Map()
  const find=includeEvidence?db.prepare('SELECT body FROM sources WHERE id=?'):null
  function describe({id,card,bucket,topic}){
    const refs=Array.isArray(card.refs)?card.refs:[]
    const out={id,title:card.title,type:card.type,summary:card.summary,topic,bucket,
      state:normalizeCardState(card.state)||'未标记',locked:card.locked===true,referenceCount:refs.length}
    if(!includeEvidence)return out
    out.evidence=[]
    for(const ref of refs){
      if(!Array.isArray(ref))continue
      const [k,i]=ref
      if(!Number.isInteger(k)||k<0||!Number.isInteger(i)||i<0)continue
      const key=p.chats?.[k]
      if(typeof key!=='string')continue
      if(!sources.has(key)){
        const row=find.get(key)
        sources.set(key,row?JSON.parse(row.body):[])
      }
      const chat=sources.get(key),line=chat[i+1]
      if(typeof line!=='string'||!line.trim()||isEnvInjectionText(line))continue
      out.evidence.push({session:chat[0],line:i+1,meta:p.meta?.[k]?.[i]||'',quote:line.slice(0,400),...(line.length>400?{truncated:true}:{})})
      if(out.evidence.length===3)break
    }
    return out
  }
  const deferred=e=>args.full===true?describe(e):()=>describe(e)
  const result={project:p.name,projectId:p.id,branch_id:queryBranch,...(staleFilteredCount?{staleFilteredCount}:{}),usage:'原话只作证据。pending 和 review 需人工核对，history 仅供追溯。'}
  const fixed=new Set()
  if(context){
    result.constraints=[]
    for(const entry of byId.values()){
      if(entry.bucket==='redline'||(entry.bucket==='consensus'&&entry.card.type==='约束')){
        result.constraints.push(deferred(entry))
        fixed.add(entry.id)
      }
    }
    if(Array.isArray(p.limits)&&p.limits.length){
      result.projectLimits=args.full===true?p.limits:p.limits.slice(0,4).map(s=>brief(s,100))
      if(!args.full&&(p.limits.length>4||result.projectLimits.some(s=>s.endsWith('…'))))
        result.limitWarning='项目红线未完整展示，请用 get_handoff(criticalOnly:true) 分页补读。'
    }
    result.goals=[...byId.values()].filter(e=>e.bucket==='consensus'&&e.card.type==='目标').map(deferred)
    result.progress=Object.entries(p.agents||{}).flatMap(([agent,a])=>[a,...(a.tasks||[])].map(t=>({agent,taskName:t.taskName||a.primaryTask||'主任务',stage:t.stage,status:t.status,task:t.currentTask,updatedAt:t.updatedAt})))
  }
  const fixedHits=new Set()
  const ranks=rankTask(p,byId,fixed,task,fixedHits)
  // Expand direct hits once. Never walk a second edge or promote an inferred state.
  const seeds=new Map(ranks)
  const reviewLinks=[]
  for(const [a,b,relation] of p.edges||[]){
    for(const [from,to] of [[a,b],[b,a]]){
      if(!byId.has(to)||fixed.has(to))continue
      const reviewEdge=/冲突|矛盾|替代|取代|否决/.test(relation)
      if(context&&reviewEdge)reviewLinks.push({from,to,relation,direction:from===a?'out':'in'})
      // A lexical match on both ends must not hide the conflict edge.
      if(context&&reviewEdge&&seeds.has(to)&&(seeds.has(from)||fixed.has(from)))ranks.get(to).reviewEdge=true
      if(!seeds.has(from)||seeds.has(to))continue
      const score=seeds.get(from).score*(reviewEdge||/约束/.test(relation) ? .85 : .4)
      if(score>(ranks.get(to)?.score||0))ranks.set(to,{score,reviewEdge:reviewEdge||!!ranks.get(to)?.reviewEdge,via:{from,relation,direction:from===a?'out':'in'}})
      else if(reviewEdge)ranks.get(to).reviewEdge=true
    }
  }
  const compare=([,a],[,b])=>b.score-a.score||(b.recent||0)-(a.recent||0)
  const lexical=semantic?.scores?orderCandidates(ranks,byId,compare).slice(0,limit).map(([id])=>id):[]
  if(context&&semantic&&'scores' in semantic){
    if(semantic.scores)mergeSemantic(ranks,byId,fixed,semantic.scores)
    result.retrieval=semantic.scores?'local-hybrid':'lexical-fallback'
  }
  // Fixed constraints are rendered separately. Semantic hits arrive after the
  // lexical pass. Expose their review links without following inferred hops.
  for(const {from,to,relation,direction} of reviewLinks){
    const source=ranks.get(from)
    if(!fixedHits.has(from)&&!source?.semantic&&!(fixed.has(from)&&ranks.get(to)?.semantic))continue
    if(ranks.has(to))ranks.get(to).reviewEdge=true
    else ranks.set(to,{score:(source?.score||1)*.85,reviewEdge:true,via:{from,relation,direction}})
  }
  result.total=ranks.size
  const ranked=context?orderCandidates(ranks,byId,compare):[...ranks].sort(compare)
  if(lexical.length&&!args.offset){
    const shown=new Set(ranked.slice(0,limit).map(([id])=>id))
    const overflow=lexical.filter(id=>!shown.has(id))
    if(overflow.length)result.lexicalAlternatives=overflow.slice(0,3).map(id=>({id,title:brief(byId.get(id).card.title,24)}))
  }
  if(context)addCoverage(result,ranked,byId,limit)
  const reviewIds=new Set(result.coverage?.checks.filter(c=>c.priority===3).map(c=>c.id))
  result.matches=ranked.slice(0,args.full===true?limit:undefined)
    .map(([id,{via,matched,semantic}])=>{
      const render=()=>({...describe(byId.get(id)),via,matched,...(semantic?{semantic:true}:{}),
        ...(reviewIds.has(id)?{reviewRequired:true}:{})})
      return args.full===true?render():render
    })
  return result
}

const memoryTypes=['目标','想法','决策','约束','问题','经验','进展','待办']
const TRUST_TIERS=['user_explicit','verified','agent_inferred']
const normGov=s=>String(s||'').normalize('NFKC').replace(/[\r\n\s]+/g,' ').replace(/[。.!！?？；;，,、：:\s]+$/g,'').trim().toLowerCase()
function bigramSim(a,b){
  const sa=normGov(a).replace(/\s/g,''), sb=normGov(b).replace(/\s/g,'')
  if(sa.length<2||sb.length<2)return sa===sb&&sa.length>0?1:0
  const ga=new Set(), gb=new Set()
  for(let i=0;i<sa.length-1;i++)ga.add(sa.slice(i,i+2))
  for(let i=0;i<sb.length-1;i++)gb.add(sb.slice(i,i+2))
  let n=0
  for(const g of ga)if(gb.has(g))n++
  return n<2?0:(2*n)/(ga.size+gb.size)
}

function detectGovernanceConflict(p, item, targetBranch = null, excludeId = null) {
  const nt = normGov(item.title), ns = normGov(item.summary)
  const hasOverrideVerb = /改为|弃用|替换|不再|取消|禁止|推翻|改用/.test(item.summary)
  for (const [id, c] of Object.entries(p.cards || {})) {
    if (!c || typeof c !== 'object' || id === excludeId) continue
    if (targetBranch && (c.branch_id || 'main') !== targetBranch) continue
    const bucket = classifyCard(c)
    if (bucket === 'source' || bucket === 'history') continue
    const ct = normGov(c.title), cs = normGov(c.summary)
    if (ct === nt && cs === ns) continue
    const sameTitle = nt && ct === nt
    if (bucket === 'redline' || c.locked === true) {
      if ((sameTitle && cs !== ns) || (bigramSim(nt + ' ' + ns, ct + ' ' + cs) >= 0.55 && cs !== ns)) {
        return { kind: 'redline', targetId: id, targetTitle: c.title }
      }
    }
    if (bucket === 'consensus') {
      if ((sameTitle && cs !== ns) || (hasOverrideVerb && ct.length >= 3 && (ns.includes(ct) || nt.includes(ct)) && cs !== ns)) {
        return { kind: 'confirmed', targetId: id, targetTitle: c.title }
      }
    }
  }
  return null
}

export function runMemoryGC(p, nowMs = Date.now()) {
  const archivedIds = []
  const nowIso = new Date(nowMs).toISOString()
  const dayMs = 86400 * 1000
  for (const [id, c] of Object.entries(p?.cards || {})) {
    if (!c || typeof c !== 'object' || c.locked === true) continue
    const st = normalizeCardState(c.state)
    if (st === '已归档' || st === '已否决' || st === '已替代') continue
    const hits = Number(c.hit_count || 0)
    if (hits > 0) continue
    const ts = Date.parse(c.valid_from || c.createdAt || '')
    if (!Number.isFinite(ts)) continue
    const ageMs = nowMs - ts
    if (st === '试用中' && ageMs > 7 * dayMs) {
      c.state = '已归档'
      c.archived_at = nowIso
      c.valid_to = nowIso
      archivedIds.push(id)
    } else if ((st === '待确认' || st === '探索中') && c.trust_tier !== 'user_explicit' && ageMs > 30 * dayMs) {
      c.state = '已归档'
      c.archived_at = nowIso
      c.valid_to = nowIso
      archivedIds.push(id)
    }
  }
  return archivedIds
}

function checkpointMemories(p,entry,items) {
  if(!Array.isArray(items)||items.length>8)throw Error('每次交接最多提交 8 条候选记忆')
  const sources=[]
  const touchedCardIds=[]
  entry.memoryIds=[]
  entry.confirmedIds=[]
  entry.trialIds=[]
  entry.promotedIds=[]
  entry.conflictIds=[]
  p.cards??={}
  p.edges??=[]
  const branchId=entry.branchId||entry.branch_id||'main'
  for(const item of items){
    const {title,summary,type,topic='',quote='',trustTier='',evidenceVerified=false,locked=false}=item||{}
    if(!memoryTypes.includes(type)||[title,summary].some(s=>typeof s!=='string'||!s.trim()||isEnvInjectionText(s))||
      title.length>80||summary.length>500||typeof topic!=='string'||topic.length>60||
      typeof quote!=='string'||quote.length>800||isEnvInjectionText(quote))throw Error('候选记忆的类型、标题、摘要或摘录无效，未保存本次交接')
    if(trustTier && !TRUST_TIERS.includes(trustTier))throw Error('候选记忆的 trustTier 无效')
    const tTrim=title.trim(), sTrim=summary.trim()
    const nt=normGov(tTrim), ns=normGov(sTrim)
    const exact=Object.entries(p.cards).find(([,c])=>(c.branch_id||'main')===branchId&&c.type===type&&normGov(c.title)===nt&&normGov(c.summary)===ns)
    if(exact){
      const [eid, ec]=exact
      if(normalizeCardState(ec.state)==='试用中' && (ec.checkpoint!==entry.id || ec.origin!==entry.agent)){
        ec.state='已确认'
        ec.trust_tier='verified'
        ec.confirmed_at=entry.at
        ec.hit_count=(Number(ec.hit_count)||0)+1
        ec.corroborations=(Number(ec.corroborations)||1)+1
        entry.promotedIds.push(eid)
        touchedCardIds.push(eid)
      }
      continue
    }
    const trialMatch=Object.entries(p.cards).find(([,c])=>{
      if((c.branch_id||'main')!==branchId)return false
      if(normalizeCardState(c.state)!=='试用中')return false
      if(c.checkpoint===entry.id && c.origin===entry.agent)return false
      return (c.type===type && normGov(c.title)===nt) || (normGov(c.summary)===ns && ns.length>=8)
    })
    if(trialMatch){
      const [tid, tc]=trialMatch
      tc.state='已确认'
      tc.trust_tier='verified'
      tc.confirmed_at=entry.at
      tc.hit_count=(Number(tc.hit_count)||0)+1
      tc.corroborations=(Number(tc.corroborations)||1)+1
      if(quote.trim()){
        const source=crypto.randomUUID()
        p.chats??=[]
        tc.refs??=[]
        tc.refs.push([p.chats.length,0])
        p.chats.push(source)
        sources.push([source,[entry.agentName+' · 印证摘录 · '+entry.at,quote.trim()]])
      }
      entry.promotedIds.push(tid)
      touchedCardIds.push(tid)
      continue
    }
    const conflict=detectGovernanceConflict(p,{title:tTrim,summary:sTrim,type})
    const id='mcp_'+crypto.randomUUID()
    const refs=[]
    if(quote.trim()){
      const source=crypto.randomUUID()
      p.chats??=[]
      refs.push([p.chats.length,0])
      p.chats.push(source)
      sources.push([source,[entry.agentName+' · 交接摘录 · '+entry.at,quote.trim()]])
    }
    if(conflict){
      p.cards[id]={
        title:tTrim,summary:sTrim,type,c:Math.max(0,(p.topics||[]).indexOf(topic)),
        origin:entry.agent,state:'待确认',locked:false,checkpoint:entry.id,refs,
        trust_tier:'agent_inferred',branch_id:branchId,valid_from:entry.at,valid_to:null,
        superseded_by:null,hit_count:0,last_used_at:null,confirmed_at:null,
        token_count:estimateTokens(tTrim+' '+sTrim),needsReview:true,
        conflict_with:conflict.targetId,conflict_kind:conflict.kind
      }
      p.edges.push([id,conflict.targetId,'冲突'])
      entry.conflictIds.push(id)
    } else {
      const hasObjEvidence=evidenceVerified===true||(Array.isArray(entry.verified)&&entry.verified.length>0&&Array.isArray(entry.changedFiles)&&entry.changedFiles.length>0)
      const tier=trustTier==='user_explicit'?'user_explicit':(trustTier==='verified'||hasObjEvidence)?'verified':'agent_inferred'
      const autoConfirm=tier==='user_explicit'||tier==='verified'
      p.cards[id]={
        title:tTrim,summary:sTrim,type,c:Math.max(0,(p.topics||[]).indexOf(topic)),
        origin:entry.agent,state:autoConfirm?'已确认':'试用中',
        locked:tier==='user_explicit'&&locked===true,
        checkpoint:entry.id,refs,trust_tier:tier,branch_id:branchId,
        valid_from:entry.at,valid_to:null,superseded_by:null,
        hit_count:0,last_used_at:null,confirmed_at:autoConfirm?entry.at:null,
        token_count:estimateTokens(tTrim+' '+sTrim)
      }
      if(autoConfirm)entry.confirmedIds.push(id)
      else entry.trialIds.push(id)
    }
    entry.memoryIds.push(id)
    touchedCardIds.push(id)
  }
  return {sources,touchedCardIds}
}

const TOOLS = [
  ...recallTools,
  {
    name: 'threadmind_list_projects',
    description: '列出思绪（ThreadMind）本地共享记忆仓库中的所有项目及其已连接的 Agent 状态。',
    inputSchema: { type: 'object', properties: {offset:offsetSchema,full:fullSchema} },
  },
  {
    name: 'threadmind_get_handoff',
    description: '默认轻量接手，含红线、共识、停点与待核对索引。提示缺少关键项时须补读。',
    inputSchema: {
      type: 'object',
      properties: {
        full:fullSchema,offset:offsetSchema,
        criticalOnly:{type:'boolean',description:'仅分页读取红线和共识，超出默认预算时必须补读'},
        project: { type: 'string', description: '项目名称或 ID（留空则返回当前激活项目）' },
      },
    },
  },
  {
    name: 'threadmind_search_evidence',
    description: '按关键词查原话与卡片，最新原话优先。可按来源和本机日期筛选。默认合并相同原话，full:true 保留所有出处。',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string', description: '项目名称或 ID（留空则搜当前项目）' },
        offset:offsetSchema,full:fullSchema,
        query: { type: 'string', description: '检索关键词' },
        agent: {type:'string',description:'来源 Agent 名称或 ID，例如反重力、WorkBuddy、Codex'},
        range: {type:'string',enum:['today','yesterday','last7days'],description:'今天、昨天或含今天的近七个自然日。排除无可靠日期的记录。'},
      },
      required: ['query'],
    },
  },
  {
    name: 'threadmind_save_checkpoint',
    description: '保存当前 Agent 的工作进度与接力停点（状态、工作目录、正在做什么、已完成、下一步），供下一个 Agent 无缝接手。',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string', description: '项目名称或 ID' },
        agent: { type: 'string', description: 'Agent 标识，如 codex、antigravity、workbuddy、claude-code' },
        status: { type: 'string', enum: ['active', 'handoff', 'synced', 'standby'], description: '当前状态颜色' },
        stage: { type: 'string', description: '可选：当前阶段或版本号，如 0.4.5' },
        workspacePath: { type: 'string', description: '当前本地项目目录路径' },
        taskName: { type: 'string', maxLength: 64, description: '任务路径，用 / 分隔层级，如产品开发/界面设计。省略更新主任务。不同任务保持相同 agent 标识。' },
        branch_id: { type: 'string', maxLength: 64, description: '可选：暂存分支名（默认 main）。多 Agent 并行时写入各自暂存分支。' },
        mergeBranch: { type: 'object', additionalProperties: false, required: ['sourceBranch'], properties: {
          sourceBranch: { type: 'string' },
          targetBranch: { type: 'string' },
          outcome: { type: 'string', enum: ['verified', 'failed'] },
        }, description: '可选：将暂存分支合入目标分支（verified 转正合入；failed 仅提炼避坑经验并归档其余卡片）。' },
        currentTask: { type: 'string', description: '当前正在做的事' },
        completed: { type: 'array', items: { type: 'string' }, description: '已完成事项' },
        changedFiles: { type: 'array', items: { type: 'string' }, description: '可选：本棒改了哪些文件及说明' },
        pitfalls: { type: 'array', items: { type: 'string' }, description: '可选：本棒踩过的坑与解决方法' },
        verified: { type: 'array', items: { type: 'string' }, description: '可选：已通过的测试/验证' },
        memories:{type:'array',maxItems:8,description:'可选。直接复用本阶段理解，提炼新增且有长期价值的决定、要求、经验或待办。分级自动入库：用户显式/有客观证据自动确认，纯推理标为试用中，仅冲突时拦截待人工拍板。',items:{
          type:'object',required:['type','title','summary'],additionalProperties:false,properties:{
            type:{type:'string',enum:memoryTypes},title:{type:'string',maxLength:80},summary:{type:'string',maxLength:500},
            topic:{type:'string',maxLength:60},quote:{type:'string',maxLength:800},
            trustTier:{type:'string',enum:TRUST_TIERS},evidenceVerified:{type:'boolean'},locked:{type:'boolean'}
          }}},
        nextSteps: { type: 'array', items: { type: 'string' }, description: '下一步待办' },
      },
      required: ['agent', 'currentTask'],
    },
  },

]

function evidenceWindow(range) {
  if (!range) return [-Infinity,Infinity]
  if (!['today','yesterday','last7days'].includes(range)) return null
  const start=new Date(), end=new Date(start)
  start.setHours(0,0,0,0)
  end.setHours(0,0,0,0)
  start.setDate(start.getDate()-(range==='last7days'?6:range==='yesterday'?1:0))
  if(range!=='yesterday') end.setDate(end.getDate()+1)
  return [start.getTime(),end.getTime()]
}

function searchEvidence(db,p,args) {
  const q=String(args.query||'').trim().toLowerCase()
  if(!q) return reply('请提供检索关键词。')
  const window=evidenceWindow(args.range)
  if(!window) return {isError:true,...reply('时间范围应为 today、yesterday 或 last7days。')}
  const [start,end]=window
  const normalize=value=>String(value||'').trim().toLowerCase().replace(/^反重力$/,'antigravity')
  const wanted=normalize(args.agent)
  const names=new Set([wanted])
  for(const [id,a] of Object.entries(p.agents||{})){
    const keys=[id,a.id,a.name].map(normalize).filter(Boolean)
    if(keys.includes(wanted)) for(const key of keys) names.add(key)
  }
  const matches=({agent,time})=>(!wanted||names.has(normalize(agent))) && time>=start && time<end
  // Imported message metadata is zero-based, while a quote's line includes the chat title.
  function source(k,i){
    const [tag,at,step]=String(p.meta?.[k]?.[i]||'').split(' · ')
    const t=/^\d{4}-\d\d-\d\d/.test(at)?Date.parse(at):NaN
    return {agent:step?tag:'',time:Number.isFinite(t)?t:-Infinity}
  }
  const full=args.full===true
  const cards=[],quotes=[]
  const checkpoints=new Map((p.handoffs||[]).filter(h=>h?.id).map(h=>[h.id,h.at]))
  // MCP excerpts have a card owner but no imported message metadata.
  const excerpts=new Map()
  for(const [id,c] of Object.entries(p.cards||{})){
    if(!id.startsWith('mcp_') || !c.origin || !Array.isArray(c.refs))continue
    for(const ref of c.refs)if(Array.isArray(ref)&&ref[1]===0)excerpts.set(ref[0],c.origin)
  }
  for(const [id,c] of Object.entries(p.cards||{})){
    if(![c.title,c.summary,c.type].join(' ').toLowerCase().includes(q)) continue
    const date=Date.parse(checkpoints.get(c.checkpoint)||c.createdAt)
    const refs=(Array.isArray(c.refs)?c.refs:[]).filter(Array.isArray).map(([k,i])=>source(k,i))
    refs.push({agent:c.origin,time:Number.isFinite(date)?date:-Infinity})
    const best=refs.filter(matches).sort((a,b)=>b.time-a.time)[0]
    if(best) cards.push({...best,id,c})
  }
  const findSrc=db.prepare('SELECT body FROM sources WHERE id=?')
  for(const [idx,id] of (p.chats||[]).entries()){
    const row=typeof id==='string'?findSrc.get(id):null
    const chat=row?JSON.parse(row.body):id
    if(!Array.isArray(chat))continue
    for(let i=1;i<chat.length;i++){
      const line=String(chat[i])
      const pos=line.toLowerCase().indexOf(q)
      if(pos<0)continue
      const meta=source(idx,i-1)
      if(i===1 && !meta.agent && excerpts.has(idx)){
        meta.agent=excerpts.get(idx)
        const stamp=Date.parse(String(chat[0]).split(' · 交接摘录 · ')[1])
        if(Number.isFinite(stamp))meta.time=stamp
      }
      if(matches(meta)) quotes.push({...meta,idx,i,line,pos,title:chat[0]||'会话 '+(idx+1)})
    }
  }
  // Stable ties preserve original source order. Deduplicate only after filtering.
  const newest=(a,b)=>b.time-a.time
  cards.sort(newest)
  quotes.sort(newest)
  const seen=new Map(),rows=[]
  let ci=0,n=0
  for(const hit of quotes){
    if(!full){
      const previous=seen.get(hit.line)
      if(previous){previous.copies=(previous.copies||1)+1;continue}
      seen.set(hit.line,hit)
    }
    rows.push(hit)
    if(++n%4===0 && ci<cards.length)rows.push(cards[ci++])
  }
  while(ci<cards.length)rows.push(cards[ci++])
  function render({agent,time,c,id,idx,i,line,pos,title,copies}){
    const meta={...(agent?{agent:brief(agent,64)}:{}),...(Number.isFinite(time)?{at:new Date(time).toISOString()}:{})}
    if(c)return {kind:'card',id,...meta,title:full?c.title:brief(c.title,72),state:c.state||'未标记',
      locked:!!c.locked,summary:full?c.summary:brief(c.summary,240)}
    const from=Math.max(0,pos-80)
    return {kind:'quote',chat:full?title:brief(title,72),chatIndex:idx,line:i,...meta,
      ...(copies?{copies}:{}),text:full?line:(from?'…':'')+brief(line.slice(from),260)}
  }
  const offset=args.offset||0
  const page=pageRows(rows,offset,full?Infinity:5600,full?Infinity:15,render)
  if(page.nextOffset||page.overflow)return reply({...page,hint:'按 nextOffset 续读。copies 含本条，full:true 从头查全部出处。'})
  if(!page.items.length)return reply('未找到相关证据。')
  return reply(offset?page:page.items)
}

export function callTool(db, name, args = {}, semantic) {
  const write = name === 'threadmind_save_checkpoint' || name === 'merge_branch'
  if (!write) return runTool(db, name, args, semantic, false)
  // Reserve the writer before reading the shared document. Always load a fresh
  // snapshot under the lock, even if the caller already has a read snapshot.
  let active = false
  try {
    db.exec('BEGIN IMMEDIATE')
    active = true
    const result = runTool(db, name, args, undefined, true)
    db.exec(result.isError ? 'ROLLBACK' : 'COMMIT')
    return result
  } catch (err) {
    if (active && db.isTransaction) db.exec('ROLLBACK')
    if (err.errcode===5 || err.errcode===6) {
      return {isError:true,content:[{type:'text',text:'共享仓库正在写入，本次未保存，请稍后重试。'}]}
    }
    throw err
  }
}

function runTool(db, name, args, semantic, isWriteTool) {
  if(args.offset!==undefined && (!Number.isSafeInteger(args.offset)||args.offset<0)){
    return {...reply('offset 必须为非负整数'),isError:true}
  }
  const state = semantic?.state??readWorkspace(db)
  if (!state) {
    return { isError: true, content: [{ type: 'text', text: '思绪本地仓库尚未初始化，请先打开一次 ThreadMind 桌面端。' }] }
  }

  if (name === 'threadmind_list_projects') {
    const list = (state.data?.projects || []).map((p, idx) => ({
      id: p.id || '',
      name: p.name,
      isCurrent: idx === (state.v?.p ?? 0),
      workspaces: projectWorkspaces(p),
      cardCount: Object.keys(p.cards || {}).length,
      chatCount: (p.chats || []).length,
      agents: Object.entries(p.agents || {}).map(([k, a]) => ({
        id: k,
        name: a.name || k,
        status: statusLabel(a.status),
        workspacePath: a.workspacePath || '',
        currentTask: a.currentTask || '',
        primaryTask:a.primaryTask||'主任务',tasks:(a.tasks||[]).map(({taskName,currentTask,status})=>({taskName,currentTask,status})),
      })),
    }))
    if(args.full===true)return reply(list)
    const rows=list.map(p=>({...p,name:brief(p.name,80),workspaces:p.workspaces.slice(0,3).map(w=>brief(w,150)),
      agentCount:p.agents.length,workspaceCount:p.workspaces.length,
      agents:p.agents.slice(0,4).map(a=>({...a,name:brief(a.name,64),primaryTask:brief(a.primaryTask,80),currentTask:brief(a.currentTask),workspacePath:brief(a.workspacePath),taskCount:a.tasks.length,tasks:undefined}))}))
    const page=pageRows(rows,args.offset||0,5600)
    return reply(page.nextOffset||page.overflow||args.offset?page:page.items)
  }

  if(recallTools.some(t=>t.name===name)){
    try{
      const selected=resolveProject(state,args.project,{strict:true})
      if(typeof args.project!=='string'||!selected.ok)throw Error('请指定唯一完整项目名或项目 ID')
      const sp=selected.project
      const data=recall(db,sp,name,args,semantic)
      const compact=compactRecall(data,args)
      const payload=supplementContext(compact,sp,args)
      const injectedTokens=estimateTokens(JSON.stringify(payload))
      const baselineTokens=estimateProjectBaselineTokens(sp)
      const allCards=Object.values(sp.cards||{})
      const archivedCount=allCards.filter(c=>normalizeCardState(c?.state)==='已归档').length
      const qBranch=String(args.branch_id||'main').trim()||'main'
      const otherBranchCount=allCards.filter(c=>{const b=String(c?.branch_id||'main').trim()||'main';return b!=='main'&&b!==qBranch}).length
      const filteredCount=(data.staleFilteredCount||0)+archivedCount+otherBranchCount
      const cardIds=(payload.matches||[]).map(m=>m.id).filter(Boolean)
      recordRecallTrace(db,{projectId:sp.id||sp.name,toolName:name,queryText:args.task||'',branchId:qBranch,
        injectedTokens,filteredCount,savedTokens:Math.max(0,baselineTokens-injectedTokens),cardIds})
      return reply(payload)
    }catch(err){return {isError:true,content:[{type:'text',text:err.message}]}}
  }
  const resolved = resolveProject(state, args.project, { strict: isWriteTool })
  if (!resolved.ok) {
    return { isError: true, content: [{ type: 'text', text: isWriteTool?resolved.error:brief(resolved.error,1200) }] }
  }
  const p = resolved.project

  if (name === 'threadmind_get_handoff') {
    const topics = Array.isArray(p.topics) ? p.topics : []
    const buckets = classifyCards(p.cards || {})
    const agents = Object.entries(p.agents || {})
    const handoffs = Array.isArray(p.handoffs) ? p.handoffs.slice().reverse() : []

    const fmtAgent = ([k, a]) => {
      const stageTag = a.stage ? ` · 阶段：${a.stage}` : ''
      const out = [`- **${a.name || k}** [${statusLabel(a.status)}]${stageTag} · 目录：\`${a.workspacePath || '未记录'}\` · 当前：${a.primaryTask?a.primaryTask+' · ':''}${a.currentTask || '暂无'}`]
      if (Array.isArray(a.completed) && a.completed.length) out.push(`  - 已完成：${a.completed.join('；')}`)
      if (Array.isArray(a.nextSteps) && a.nextSteps.length) out.push(`  - 下一步：${a.nextSteps.join('；')}`)
      for(const t of a.tasks||[]) out.push('  - '+t.taskName+' · '+t.currentTask+(t.nextSteps?.length?'（下一步：'+t.nextSteps.join('；')+'）':''))
      return out.join('\n')
    }

    const fmtHandoff = (h) => {
      const head = `- **${h.agentName || h.agent}**${h.taskName?' · '+h.taskName:''}${h.stage ? ` · ${h.stage}` : ''}（${(h.at || '').slice(0, 16).replace('T', ' ')}）：${h.currentTask || ''}`
      const out = [head]
      if (Array.isArray(h.changedFiles) && h.changedFiles.length) out.push(`  - 改动文件：${h.changedFiles.join('；')}`)
      if (Array.isArray(h.pitfalls) && h.pitfalls.length) out.push(`  - 踩坑与解法：${h.pitfalls.join('；')}`)
      if (Array.isArray(h.verified) && h.verified.length) out.push(`  - 已验证：${h.verified.join('；')}`)
      if (Array.isArray(h.nextSteps) && h.nextSteps.length) out.push(`  - 下一步：${h.nextSteps.join('；')}`)
      return out.join('\n')
    }

    if(args.full!==true||args.criticalOnly===true){
      const text=compactHandoff(p,buckets,agents,fmtAgent,fmtHandoff,args)
      const injectedTokens=estimateTokens(text)
      const baselineTokens=estimateProjectBaselineTokens(p)
      recordRecallTrace(db,{projectId:p.id||p.name,toolName:name,queryText:'handoff',branchId:'main',
        injectedTokens,filteredCount:buckets.history.length+buckets.source.length,
        savedTokens:Math.max(0,baselineTokens-injectedTokens),cardIds:[]})
      return reply(text)
    }
    const topicOf = (c) => (topics[c.c] ? `${topics[c.c]}·` : '')
    const ids=new Map(Object.entries(p.cards||{}).map(([id,c])=>[c,id]))
    const evidenceTag = (c) => ' ['+ids.get(c)+']'+(!Array.isArray(c.refs) || !c.refs.length ? ' [依据待补]' : '')

    const lines = [
      `# 思绪（ThreadMind）无缝接手包 · ${p.name}`,
      '',
      '## 1. Agent 停点与最近变更',
      ...(agents.length ? agents.map(fmtAgent) : ['- 暂无已登记的 Agent']),
      ...(handoffs.length ? ['', '### 最近接力变更记录', ...handoffs.map(fmtHandoff)] : []),
      '',
      '## 2. 锁定红线（明确锁定且有效）',
      ...(p.limits || []).map((l) => `- [红线] ${l}`),
      ...buckets.redlines.map(({ card: c, state: st }) => `- [锁定·${st}·${c.type}] **${c.title}**：${c.summary}${evidenceTag(c)}`),
      ...(!buckets.redlines.length && !(p.limits || []).length ? ['- 暂无锁定红线'] : []),
      '',
      '## 3. 已确认决定（现行共识）',
      ...(buckets.consensus.length
        ? buckets.consensus.map(({ card: c, state: st }) => `- [${topicOf(c)}${st}·${c.type}] **${c.title}**：${c.summary}${evidenceTag(c)}`)
        : ['- 暂无已确认决定']),
      '',
      '## 4. 待确认 / 待人工复核',
      ...buckets.pending.map(({ card: c, state: st }) => `- [${st}${c.locked ? '·锁定冲突' : ''}] **${c.title}**：${c.summary}${evidenceTag(c)}`),
      ...buckets.review.map(({ card: c }) => `- [旧卡待复核${c.locked ? '·已锁定' : ''}] **${c.title}**：${c.summary}${evidenceTag(c)}`),
      ...(!buckets.pending.length && !buckets.review.length ? ['- 暂无'] : []),
      '',
      '## 5. 历史（已否决 / 暂缓 / 已替代）',
      ...(buckets.history.length
        ? buckets.history.map(({ card: c, state: st }) => `- [${c.locked ? '锁定·' : ''}${st}] **${c.title}**：${c.summary}${evidenceTag(c)}`)
        : ['- 暂无']),
      '',
      '> 原话证据按需通过 `threadmind_search_evidence` 检索；会话入口与工具环境注入已从默认交接中隐藏。',
    ]
    return { content: [{ type: 'text', text: lines.join('\n') }] }
  }

  if (name === 'threadmind_search_evidence') return searchEvidence(db,p,args)

  if (name === 'merge_branch') {
    try {
      const merged = mergeBranch(db, state, p, args)
      return reply(merged)
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: err.message }] }
    }
  }

  if (name === 'threadmind_save_checkpoint') {
    const raw = String(args.agent || '').trim().toLowerCase()
    const alias = !p.agents?.[raw] && p.taskAliases?.[raw]
    const key = alias?.agent || raw
    if (!key) return { isError: true, content: [{ type: 'text', text: '缺少 agent 参数' }] }
    p.agents = p.agents || {}
    const owner = p.agents[key] || {}
    const primary = owner.primaryTask || '主任务'
    const taskName = alias?.taskName || String(args.taskName ?? '').trim().split('/').map(s=>s.trim()).join('/') || primary
    if(taskName.length>64 || taskName.split('/').some(x=>!x) || /[\r\n]/.test(taskName))return {isError:true,content:[{type:'text',text:'任务名应为 1 至 64 字的单行文本'}]}
    const tasks = Array.isArray(owner.tasks)?owner.tasks:[]
    const main = taskName===primary
    const prev = main ? owner : tasks.find(t=>t.taskName===taskName)||{}
    const now = new Date().toISOString()
    const nextAgent = {
      ...owner,
      id: key,
      name: owner.name || (key === 'codex' ? 'Codex' : key === 'antigravity' ? 'Antigravity' : key === 'workbuddy' ? 'WorkBuddy' : args.agent),
      platform: owner.platform || key,
      status: args.status || prev.status || 'active',
      stage: args.stage || prev.stage || '',
      workspacePath: args.workspacePath || owner.workspacePath || '',
      currentTask: args.currentTask,
      completed: Array.isArray(args.completed) ? args.completed : (prev.completed || []),
      changedFiles: Array.isArray(args.changedFiles) ? args.changedFiles : (prev.changedFiles || []),
      pitfalls: Array.isArray(args.pitfalls) ? args.pitfalls : (prev.pitfalls || []),
      verified: Array.isArray(args.verified) ? args.verified : (prev.verified || []),
      nextSteps: Array.isArray(args.nextSteps) ? args.nextSteps : (prev.nextSteps || []),
      updatedAt: now,
    }
    if(main) p.agents[key] = nextAgent
    else {
      const {id,name,platform,workspacePath}=nextAgent
      const task={taskName}
      for(const field of ['status','stage','currentTask','completed','changedFiles','pitfalls','verified','nextSteps','updatedAt']) task[field]=nextAgent[field]
      const index=tasks.findIndex(t=>t.taskName===taskName)
      const updated=tasks.slice()
      updated[index<0?tasks.length:index]=task
      p.agents[key]={id,name,platform,workspacePath,status:'standby',currentTask:'',...owner,tasks:updated}
    }
    const branchId = String(args.branch_id || 'main').trim() || 'main'
    const handoffEntry = {
      id: 'hf_' + crypto.randomBytes(4).toString('hex'),
      at: now,
      agent: key,
      agentName: nextAgent.name,
      taskName,
      branchId,
      stage: args.stage || nextAgent.stage || '',
      status: nextAgent.status,
      workspacePath: nextAgent.workspacePath,
      currentTask: nextAgent.currentTask,
      completed: Array.isArray(args.completed) ? args.completed : [],
      changedFiles: Array.isArray(args.changedFiles) ? args.changedFiles : [],
      pitfalls: Array.isArray(args.pitfalls) ? args.pitfalls : [],
      verified: Array.isArray(args.verified) ? args.verified : [],
      nextSteps: Array.isArray(args.nextSteps) ? args.nextSteps : [],
    }
    let memResult
    try{ memResult=checkpointMemories(p,handoffEntry,args.memories??[]) }
    catch(error){return {isError:true,content:[{type:'text',text:error.message}]}}
    const archivedIds=runMemoryGC(p,Date.parse(now)||Date.now())
    p.handoffs = [...(Array.isArray(p.handoffs) ? p.handoffs : []), handoffEntry].slice(-30)
    const newSourcesMap=new Map(memResult.sources)
    const pid=upsertProjectRow(db,p,now)
    for(const cid of new Set([...memResult.touchedCardIds,...archivedIds])){
      upsertCardRow(db,pid,cid,p.cards[cid])
    }
    const anchoredCount=anchorChangedFiles(db,pid,p,memResult.touchedCardIds,handoffEntry.changedFiles,nextAgent.workspacePath,now)
    let mergeSummary=''
    if(args.mergeBranch && args.mergeBranch.sourceBranch){
      try{
        const m=mergeBranch(db,null,p,args.mergeBranch)
        mergeSummary=`，已合并分支 ${m.sourceBranch}（合入 ${m.mergedIds.length}、避坑 ${m.pitfallIds.length}、冲突 ${m.conflictedIds.length}、归档 ${m.discardedIds.length}）`
      }catch(err){return {isError:true,content:[{type:'text',text:err.message}]}}
    }
    writeWorkspace(db, state, memResult.sources)
    insertHandoffRow(db,pid,handoffEntry,now)
    for(const cid of new Set([...memResult.touchedCardIds,...archivedIds])){
      if(anchoredCount>0) upsertCardRow(db,pid,cid,p.cards[cid])
      syncEvidenceLinks(db,pid,cid,p.cards[cid],p,newSourcesMap)
    }
    const parts=[]
    if(handoffEntry.confirmedIds.length)parts.push(`自动确认 ${handoffEntry.confirmedIds.length} 条`)
    if(handoffEntry.trialIds.length)parts.push(`试用中 ${handoffEntry.trialIds.length} 条`)
    if(handoffEntry.promotedIds.length)parts.push(`跨棒印证转正 ${handoffEntry.promotedIds.length} 条`)
    if(handoffEntry.conflictIds.length)parts.push(`⚠ 冲突待人工拍板 ${handoffEntry.conflictIds.length} 条`)
    if(anchoredCount)parts.push(`绑定文件锚点 ${anchoredCount} 处`)
    if(archivedIds.length)parts.push(`自动冷归档 ${archivedIds.length} 条`)
    const memMsg=parts.length?parts.join('，'):`新增 ${handoffEntry.memoryIds.length} 条记忆`
    return {
      content: [{ type: 'text', text: `已保存 ${nextAgent.name}「${taskName}」在「${p.name}」的接力停点与变更记录（状态：${statusLabel(nextAgent.status)}，分支：${branchId}，累计 ${p.handoffs.length} 棒）。${memMsg}${mergeSummary}。` }],
    }
  }

  return { isError: true, content: [{ type: 'text', text: `未知工具：${name}` }] }
}

export function handleRpc(db, msg) {
  if (!msg || typeof msg !== 'object') return null
  const { id, method, params } = msg
  if (method === 'notifications/initialized') return null
  if (method === 'ping') return { jsonrpc: '2.0', id, result: {} }
  if (method === 'initialize') {
    let instructions = ''
    try {
      const state = readWorkspace(db)
      if (state) {
        const cwd = process.cwd()
        const project = findProjectByPaths(state, [cwd]) || state.data?.projects?.[state.v?.p ?? 0] || null
        instructions = autoBriefing(state, project, process.env.THREADMIND_AGENT || 'agent')
      }
    } catch {}
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'threadmind-mcp', version: '1.0.0-rc.3' },
        ...(instructions ? { instructions } : {}),
      },
    }
  }
  if (method === 'tools/list') {
    return { jsonrpc: '2.0', id, result: { tools: TOOLS } }
  }
  if (method === 'tools/call') {
    const result = callTool(db, params?.name, params?.arguments || {})
    return { jsonrpc: '2.0', id, result }
  }
  if (id !== undefined) {
    return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } }
  }
  return null
}

async function startStdio() {
  const db = openWarehouse()
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity })
  for await(const line of rl){
    if (!line.trim()) continue
    try {
      const msg = JSON.parse(line)
      const resp = msg?.method==='tools/call'
        ? {jsonrpc:'2.0',id:msg.id,result:await trackedRead(db,msg.params?.name,msg.params?.arguments||{},defaultDbPath()===':memory:'?null:path.dirname(defaultDbPath()))}
        : handleRpc(db, msg)
      if (resp) process.stdout.write(JSON.stringify(resp) + '\n')
    } catch (err) {
      process.stderr.write(`threadmind-mcp error: ${err.message}\n`)
    }
  }
  db.close()
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  startStdio()
}
