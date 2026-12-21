import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { blankProject, inspectSession, ingest } from '../src/canvas/agent-import.js'

const require = createRequire(import.meta.url)
const { catalog, readSelected } = require('../desktop/codex.cjs')

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-codex-test-'))
const sessDir = path.join(tmpDir, 'sessions', '2026', '12', '19')
fs.mkdirSync(sessDir, { recursive: true })

const id = '11111111-1111-1111-1111-111111111111'
fs.writeFileSync(
  path.join(tmpDir, 'session_index.jsonl'),
  JSON.stringify({ id, thread_name: 'Codex 接手测试', updated_at: '2026-12-19T20:00:00Z' }) + '\n'
)

const rows = [
  { type: 'session_meta', payload: { id, cwd: 'D:\\Projects\\Demo', timestamp: '2026-12-19T19:50:00Z', base_instructions: 'x'.repeat(32768) } },
  { type: 'response_item', timestamp: '2026-12-19T19:51:00Z', payload: { type: 'message', role: 'developer', content: [{ type: 'input_text', text: 'SYSTEM_HIDDEN' }] } },
  { type: 'response_item', timestamp: '2026-12-19T19:51:30Z', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '# AGENTS.md instructions for D:\\Projects\\Demo\n<INSTRUCTIONS>\nINJECTED_HIDDEN\n</INSTRUCTIONS>' }] } },
  { type: 'response_item', timestamp: '2026-12-19T19:51:45Z', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '<environment_context>\n<cwd>D:\\Projects\\Demo</cwd>\n</environment_context>' }] } },
  { type: 'response_item', timestamp: '2026-12-19T19:52:00Z', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '请帮我把接口改成离线优先，并把 AGENTS.md 改成项目级规则' }] } },
  { type: 'response_item', timestamp: '2026-12-19T19:53:00Z', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '好的，已改为本地 SQLite。' }] } },
]
const rolloutFile = path.join(sessDir, `rollout-2026-12-19-${id}.jsonl`)
fs.writeFileSync(rolloutFile, rows.map((r) => JSON.stringify(r)).join('\n'))

try {
  const groups = catalog(tmpDir)
  assert.equal(groups.length, 1)
  assert.equal(groups[0].location, 'D:/Projects/Demo')
  assert.equal(groups[0].sessions[0].title, 'Codex 接手测试')

  const sessions = await readSelected(tmpDir, 'D:/Projects/Demo', [id])
  assert.equal(sessions[0].messages.length, 2)
  const serialized = JSON.stringify(sessions)
  assert.ok(!serialized.includes('SYSTEM_HIDDEN'))
  assert.ok(!serialized.includes('INJECTED_HIDDEN'))
  assert.ok(!serialized.includes('<environment_context>'))
  assert.ok(serialized.includes('AGENTS.md 改成项目级规则'))

  const p = blankProject('Demo', 'p1')
  assert.equal(inspectSession(p, sessions[0], 'codex').kind, '新增')
  ingest(p, sessions, undefined, 'codex', 'D:/Projects/Demo')
  assert.equal(inspectSession(p, sessions[0], 'codex').kind, '已导入')
  assert.equal(p.agents.codex.workspacePath, 'D:/Projects/Demo')

  console.log('Codex adapter: catalog, rollout parse, dedup & agent registration OK')
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
