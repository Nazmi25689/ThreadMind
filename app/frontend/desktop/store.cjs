const { DatabaseSync } = require('node:sqlite')
const crypto = require('node:crypto')
const fs = require('node:fs')
const fingerprintOf = body => body ? crypto.createHash('sha1').update(body).digest('hex') : ''

const EST_TOKEN = s => {
  const str = String(s || '')
  let ascii = 0
  for (let i = 0; i < str.length; i++) if (str.charCodeAt(i) < 128) ascii++
  return Math.max(0, Math.ceil(ascii / 3 + (str.length - ascii) * 0.85))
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

function projectWorkspacesOf(p) {
  const set = new Set()
  for (const a of Object.values(p?.agents || {})) {
    if (a?.workspacePath && String(a.workspacePath).trim()) set.add(String(a.workspacePath).trim())
  }
  if (p?.agWorkspace && String(p.agWorkspace).trim()) set.add(String(p.agWorkspace).trim())
  if (p?.workspacePath && String(p.workspacePath).trim()) set.add(String(p.workspacePath).trim())
  for (const w of Array.isArray(p?.workspaces) ? p.workspaces : []) {
    if (typeof w === 'string' && w.trim()) set.add(w.trim())
  }
  return [...set]
}

function syncRelationalState(db, state) {
  const projects = Array.isArray(state?.data?.projects) ? state.data.projects : []
  const now = new Date().toISOString()
  const upsertProj = db.prepare(`INSERT INTO projects(id,name,workspaces_json,meta_json,updated_at)
    VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, workspaces_json=excluded.workspaces_json, meta_json=excluded.meta_json, updated_at=excluded.updated_at`)
  const upsertCard = db.prepare(`INSERT INTO memory_cards(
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
    archived_at=excluded.archived_at,raw_json=excluded.raw_json`)
  const upsertHandoff = db.prepare(`INSERT OR REPLACE INTO handoff_runs(
    id,project_id,agent,agent_name,task_name,branch_id,stage,status,workspace_path,current_task,payload_json,created_at
  ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`)
  let hasFts = false
  let delCardFts, insCardFts
  try {
    delCardFts = db.prepare('DELETE FROM memory_cards_fts WHERE card_id=?')
    insCardFts = db.prepare('INSERT INTO memory_cards_fts(card_id,project_id,title,summary,type) VALUES(?,?,?,?,?)')
    hasFts = true
  } catch {}
  for (const p of projects) {
    const pid = String(p.id || p.name || '').trim()
    if (!pid) continue
    upsertProj.run(pid, String(p.name || pid), JSON.stringify(projectWorkspacesOf(p)), JSON.stringify({ topics: p.topics || [], limits: p.limits || [] }), now)
    for (const [cid, c] of Object.entries(p.cards || {})) {
      if (!c || typeof c !== 'object') continue
      const title = String(c.title || '')
      const summary = String(c.summary || '')
      const type = String(c.type || '想法')
      const stateStr = String(c.state || '')
      const tier = c.trust_tier || (c.locked ? 'user_explicit' : (stateStr === '已确认' || stateStr === '执行中' || stateStr === '已完成' ? 'verified' : 'agent_inferred'))
      upsertCard.run(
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
        Number.isInteger(c.token_count) ? c.token_count : EST_TOKEN(title + ' ' + summary),
        c.stale ? 1 : 0,
        c.conflict_with || null,
        c.archived_at || null,
        JSON.stringify(c)
      )
      if (hasFts) {
        delCardFts.run(cid)
        insCardFts.run(cid, pid, title, summary, type)
      }
    }
    for (const h of Array.isArray(p.handoffs) ? p.handoffs : []) {
      if (!h || !h.id) continue
      upsertHandoff.run(
        String(h.id), pid, String(h.agent || ''), String(h.agentName || h.agent || ''),
        String(h.taskName || '主任务'), String(h.branchId || h.branch_id || 'main'),
        String(h.stage || ''), String(h.status || 'active'),
        String(h.workspacePath || ''), String(h.currentTask || ''),
        JSON.stringify(h), String(h.at || now)
      )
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

function openStore(path) {
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY, path TEXT UNIQUE NOT NULL);
    CREATE TABLE IF NOT EXISTS sources(id TEXT PRIMARY KEY, body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS workspace(id INTEGER PRIMARY KEY CHECK(id=1), body TEXT NOT NULL);
  `)
  initV11Schema(db)
  migrateV11IfNeeded(db, path)
  const insert = db.prepare('INSERT INTO sources VALUES(?,?)')
  const put = db.prepare('INSERT OR REPLACE INTO workspace VALUES(1,?)')
  const find = db.prepare('SELECT body FROM sources WHERE id=?')
  function ids(state) {
    const used = new Set()
    for (const frame of [state,...state.past,...state.future,...(state.milestones||[])]) {
      for (const project of frame.data.projects) {
        for (const id of project.chats) {
          if (typeof id !== 'string') throw Error('无效来源')
          used.add(id)
        }
      }
    }
    return used
  }
  let current = new Set()
  return {
    grant(path,id) {
      db.prepare('INSERT OR IGNORE INTO files VALUES(?,?)').run(id,path)
      return db.prepare('SELECT id FROM files WHERE path=?').get(path).id
    },
    lookup(id) { return db.prepare('SELECT path FROM files WHERE id=?').get(id)?.path },
    read() {
      // Fetch referenced rows in the same snapshot. Decode large chats after
      // releasing the read lock so other processes can finish their writes.
      let row, state, next, rows
      db.exec('BEGIN')
      try {
        row = db.prepare('SELECT body FROM workspace WHERE id=1').get()
        if (row) {
          state = JSON.parse(row.body)
          next = ids(state)
          rows = [...next].map(id=>[id,find.get(id)?.body])
        }
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
      if (!row) { current = new Set(); return null }
      const sources = rows.map(([id,body])=>{
        if (body===undefined) throw Error('缺少原始对话')
        return [id,JSON.parse(body)]
      })
      current = next
      return {state,sources,fingerprint:fingerprintOf(row.body)}
    },
    write({state,sources}, expectedFp, replaceWorkspace=false) {
      const next = ids(state)
      if (replaceWorkspace && expectedFp === undefined) throw Error('恢复需要核对当前版本')
      db.exec('BEGIN IMMEDIATE')
      try {
        if (expectedFp !== undefined) {
          const curRow = db.prepare('SELECT body FROM workspace WHERE id=1').get()
          const curFp = fingerprintOf(curRow?.body)
          if (curFp !== expectedFp) {
            const conflict = Error('外部写入冲突')
            conflict.code = 'TM_CONFLICT'
            throw conflict
          }
        }
        if (replaceWorkspace) db.exec('DELETE FROM sources')
        for (const [id,lines] of sources) {
          if (!next.has(id)) throw Error('来源不在项目内')
          insert.run(id, JSON.stringify(lines))
        }
        for (const id of next) {
          if ((replaceWorkspace || !current.has(id)) && !find.get(id)) throw Error('缺少原始对话')
        }
        const body = JSON.stringify(state)
        put.run(body)
        syncRelationalState(db, state)
        const remove = db.prepare('DELETE FROM sources WHERE id=?')
        for (const id of current) if (!next.has(id)) remove.run(id)
        const active = new Set()
        for (const frame of [state,...state.past,...state.future,...(state.milestones||[])])
          for (const p of frame.data.projects)
            for (const b of [...(p.bindings||[]),...(p.folders||[])]) active.add(b.id)
        for (const {id} of db.prepare('SELECT id FROM files').all())
          if (!active.has(id)) db.prepare('DELETE FROM files WHERE id=?').run(id)
        db.exec('COMMIT')
        current = next
        return fingerprintOf(body)
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
    fingerprint() {
      const row = db.prepare('SELECT body FROM workspace WHERE id=1').get()
      return fingerprintOf(row?.body)
    },
    governanceStats(projectId) {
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
    },
    close:()=>db.close()
  }
}
module.exports = {openStore}
