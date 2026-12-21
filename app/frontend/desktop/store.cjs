const { DatabaseSync } = require('node:sqlite')
const crypto = require('node:crypto')
const fingerprintOf = body => body ? crypto.createHash('sha1').update(body).digest('hex') : ''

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
    close:()=>db.close()
  }
}
module.exports = {openStore}
