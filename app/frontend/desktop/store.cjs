const { DatabaseSync } = require('node:sqlite')
const crypto = require('node:crypto')

function openStore(path) {
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY, path TEXT UNIQUE NOT NULL);
    CREATE TABLE IF NOT EXISTS sources(id TEXT PRIMARY KEY, body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS workspace(id INTEGER PRIMARY KEY CHECK(id=1), body TEXT NOT NULL);
  `)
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
      const row = db.prepare('SELECT body FROM workspace WHERE id=1').get()
      if (!row) return null
      const state = JSON.parse(row.body)
      current = ids(state)
      return {state, sources:[...current].map(id=>[id, JSON.parse(find.get(id).body)])}
    },
    write({state,sources}, expectedFp = '') {
      const next = ids(state)
      db.exec('BEGIN IMMEDIATE')
      try {
        if (expectedFp) {
          const curRow = db.prepare('SELECT body FROM workspace WHERE id=1').get()
          const curFp = curRow?.body ? crypto.createHash('sha1').update(curRow.body).digest('hex') : ''
          if (curFp !== expectedFp) {
            const conflict = Error('外部写入冲突')
            conflict.code = 'TM_CONFLICT'
            throw conflict
          }
        }
        for (const [id,lines] of sources) {
          if (!next.has(id)) throw Error('来源不在项目内')
          insert.run(id, JSON.stringify(lines))
        }
        for (const id of next) {
          if (!current.has(id) && !find.get(id)) throw Error('缺少原始对话')
        }
        put.run(JSON.stringify(state))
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
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
    fingerprint() {
      const row = db.prepare('SELECT body FROM workspace WHERE id=1').get()
      if (!row?.body) return ''
      return crypto.createHash('sha1').update(row.body).digest('hex')
    },
    close:()=>db.close()
  }
}
module.exports = {openStore}
