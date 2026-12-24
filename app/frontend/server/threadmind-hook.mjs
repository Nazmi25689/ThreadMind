#!/usr/bin/env node
// ThreadMind lifecycle hook for MCP clients that support lifecycle hooks
// (Antigravity ~/.gemini/config/hooks.json, Codex ~/.codex/hooks.json,
//  WorkBuddy/CodeBuddy ~/.codebuddy/settings.json).
//
// Usage: node threadmind-hook.mjs <session-start|stop> [--host antigravity|codex|workbuddy|claude-code] [--agent <id>]
// Reads the hook event JSON from stdin, writes host-compatible JSON to stdout.
// Always exits 0 (fail-open): any error simply produces "{}".
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { autoBriefing, defaultDbPath, findProjectByPaths, openWarehouse, scanProjectAnchors } from './mcp-server.mjs'

function argValue(name) {
  const i = process.argv.indexOf(name)
  return i >= 0 ? String(process.argv[i + 1] || '') : ''
}

async function readStdin() {
  if (process.stdin.isTTY) return {}
  let raw = ''
  process.stdin.setEncoding('utf8')
  for await (const chunk of process.stdin) raw += chunk
  try { return JSON.parse(raw || '{}') } catch { return {} }
}

function readState(dbPath) {
  if (!dbPath || !fs.existsSync(dbPath)) return null
  let db
  try {
    db = new DatabaseSync(dbPath, { readOnly: true })
    const row = db.prepare('SELECT body FROM workspace WHERE id=1').get()
    return row ? JSON.parse(row.body) : null
  } catch {
    return null
  } finally {
    try { db?.close() } catch {}
  }
}

function detectHost(payload, explicit) {
  if (explicit) return explicit
  if (payload.workspacePaths || payload.rootConversationId || payload.conversationId) return 'antigravity'
  const transcript = String(payload.transcript_path || payload.transcriptPath || '')
  if (/[\\/]\.codex[\\/]/i.test(transcript)) return 'codex'
  if (/workbuddy|codebuddy/i.test(transcript)) return 'workbuddy'
  if (/[\\/]\.claude[\\/]/i.test(transcript)) return 'claude-code'
  if (payload.session_id || payload.sessionId) return 'workbuddy'
  return 'generic'
}

function detectAgent(payload, host, explicit) {
  if (explicit) return explicit
  if (host === 'antigravity') return 'antigravity'
  if (host === 'codex') return 'codex'
  if (host === 'workbuddy') return 'workbuddy'
  if (host === 'claude-code') return 'claude-code'
  return 'agent'
}

function payloadPaths(payload) {
  const list = []
  if (payload.cwd) list.push(payload.cwd)
  for (const w of Array.isArray(payload.workspacePaths) ? payload.workspacePaths : []) list.push(w)
  return list.filter(Boolean)
}

function sessionKey(payload, host) {
  const id = payload.conversationId || payload.session_id || payload.sessionId ||
    payload.transcriptPath || payload.transcript_path || payload.cwd || 'unknown'
  return `${host}:${id}`
}

function loadHookState(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (data && typeof data === 'object' && data.sessions && typeof data.sessions === 'object') return data
  } catch {}
  return { sessions: {} }
}

function saveHookState(file, state) {
  try {
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000
    const entries = Object.entries(state.sessions)
      .filter(([, v]) => v && Date.parse(v.startedAt) >= cutoff)
      .sort((a, b) => Date.parse(b[1].startedAt) - Date.parse(a[1].startedAt))
      .slice(0, 80)
    const pruned = { sessions: Object.fromEntries(entries) }
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = file + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify(pruned), 'utf8')
    fs.renameSync(tmp, file)
    state.sessions = pruned.sessions
  } catch {}
}

function lastHandoffAt(project) {
  const list = Array.isArray(project?.handoffs) ? project.handoffs : []
  const last = list[list.length - 1]
  return String(last?.at || '')
}

function sessionStartOutput(host, briefing) {
  if (host === 'antigravity') {
    return { injectSteps: [{ systemMessage: { systemMessage: briefing } }] }
  }
  return { continue: true, hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: briefing } }
}

async function runSessionStart(payload, host, agent, dbPath, stateFile) {
  let state = null
  let project = null
  let staleCount = 0
  let db = null
  try {
    if (dbPath && fs.existsSync(dbPath)) {
      db = openWarehouse(dbPath)
      const row = db.prepare('SELECT body FROM workspace WHERE id=1').get()
      state = row ? JSON.parse(row.body) : null
      if (state) {
        project = findProjectByPaths(state, payloadPaths(payload))
        if (project) {
          const scan = scanProjectAnchors(db, project, { state, persist: false })
          if (scan.staledIds.length > 0) {
            try {
              db.exec('BEGIN IMMEDIATE')
              db.prepare('INSERT OR REPLACE INTO workspace VALUES(1,?)').run(JSON.stringify(state))
              db.exec('COMMIT')
            } catch {
              try { if (db.isTransaction) db.exec('ROLLBACK') } catch {}
            }
          }
          staleCount = Object.values(project.cards || {}).filter((c) => c && (c.stale === true || c.state === '待复核')).length
        }
      }
    }
  } catch {
    state = readState(dbPath)
    project = state ? findProjectByPaths(state, payloadPaths(payload)) : null
    if (project) {
      staleCount = Object.values(project.cards || {}).filter((c) => c && (c.stale === true || c.state === '待复核')).length
    }
  } finally {
    try { db?.close() } catch {}
  }
  if (!state || !project) return {}
  let briefing = autoBriefing(state, project, agent)
  if (staleCount > 0) {
    briefing += `\n⚠ 代码变更检测：${staleCount} 张关联代码文件的记忆已标为「待复核 (stale)」，已从默认热召回过滤。`
  }
  const hookState = loadHookState(stateFile)
  hookState.sessions[sessionKey(payload, host)] = {
    startedAt: new Date().toISOString(),
    project: project.name,
    projectId: project.id || '',
    agent,
    latestAt: lastHandoffAt(project),
    prompted: false,
  }
  saveHookState(stateFile, hookState)
  return sessionStartOutput(host, briefing)
}

async function runStop(payload, host, agent, dbPath, stateFile) {
  // Antigravity uses continuationActive; Claude Code uses stop_hook_active.
  if (payload.continuationActive === true || payload.stop_hook_active === true) return {}
  // Codex Stop output schema differs from Claude Code/WorkBuddy; keep Codex on SessionStart only.
  if (host === 'codex' || host === 'generic') return {}
  const hookState = loadHookState(stateFile)
  const key = sessionKey(payload, host)
  const session = hookState.sessions[key]
  if (!session || session.prompted) return {}
  const minMs = Number.isFinite(Number(process.env.THREADMIND_HOOK_MIN_MS)) ? Number(process.env.THREADMIND_HOOK_MIN_MS) : 60000
  if (Date.now() - Date.parse(session.startedAt) < minMs) return {}
  const state = readState(dbPath)
  if (!state) return {}
  const project = findProjectByPaths(state, payloadPaths(payload)) ||
    (state.data?.projects || []).find((p) => (session.projectId && p.id === session.projectId) || p.name === session.project)
  if (!project) return {}
  // A checkpoint written after this session started counts as saved.
  if (lastHandoffAt(project) >= session.startedAt) {
    session.prompted = true
    saveHookState(stateFile, hookState)
    return {}
  }
  session.prompted = true
  saveHookState(stateFile, hookState)
  const reason = `本轮尚未向思绪写入停点。结束前请先调用 threadmind_save_checkpoint（project: "${project.name}", agent: "${session.agent}"），用 1-3 句话写清本次当前任务、已完成与下一步（没有实质改动也写一句进展），然后再结束。`
  if (host === 'antigravity') return { decision: 'continue', reason }
  return { decision: 'block', reason }
}

async function main() {
  const payload = await readStdin()
  const host = detectHost(payload, argValue('--host'))
  const agent = detectAgent(payload, host, argValue('--agent'))
  const eventArg = String(process.argv[2] || '').toLowerCase()
  const eventName = String(payload.hookEventName || payload.hook_event_name || '').toLowerCase()
  const event = eventArg === 'stop' || eventName === 'stop'
    ? 'stop'
    : eventArg === 'session-start' || eventName === 'sessionstart'
      ? 'session-start'
      : ''
  if (!event) return '{}'
  const dbPath = defaultDbPath()
  const stateFile = path.join(path.dirname(dbPath), 'hook-state.json')
  const result = event === 'session-start'
    ? await runSessionStart(payload, host, agent, dbPath, stateFile)
    : await runStop(payload, host, agent, dbPath, stateFile)
  return JSON.stringify(result)
}

try {
  const output = await main()
  process.stdout.write((output || '{}') + '\n')
} catch {
  process.stdout.write('{}\n')
}
process.exitCode = 0
