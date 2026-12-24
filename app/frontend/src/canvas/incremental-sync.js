import {filterRows,mapIdeas} from './local-filter.js'
import { inspectSession, ingest, getPendingRange, isAgentSessionTopic } from './agent-import.js'
import { isEnvInjectionText, sensitiveLines } from './memory.js'

export function defaultSyncConfig(project) {
  const cur = project?.syncConfig && typeof project.syncConfig === 'object' ? project.syncConfig : {}
  return {
    enabled: cur.enabled === true,
    intervalSec: Math.max(30, Number(cur.intervalSec) || 60),
    autoOrganize: cur.autoOrganize !== false,
    extraWorkspaces: Array.isArray(cur.extraWorkspaces)
      ? [...new Set(cur.extraWorkspaces.map((s) => String(s || '').trim()).filter(Boolean))]
      : [],
    lastMatchedCount: Number(cur.lastMatchedCount) || 0,
    lastRunAt: typeof cur.lastRunAt === 'string' ? cur.lastRunAt : '',
    lastSummary: typeof cur.lastSummary === 'string' ? cur.lastSummary : '',
    lastError: typeof cur.lastError === 'string' ? cur.lastError : '',
  }
}

export function ensureSyncConfig(project) {
  project.syncConfig = defaultSyncConfig(project)
  return project.syncConfig
}

export function getBoundWorkspaces(project, provider) {
  const ws = new Set()
  const agents = project?.agents || {}
  for (const a of Object.values(agents)) {
    if (!a?.workspacePath) continue
    if (a.platform === provider || a.id === provider) ws.add(String(a.workspacePath).trim())
  }
  if (provider === 'antigravity' && project?.agWorkspace) ws.add(String(project.agWorkspace).trim())
  const extra = project?.syncConfig?.extraWorkspaces
  if (Array.isArray(extra)) {
    for (const dir of extra) {
      const cleaned = String(dir || '').trim()
      if (cleaned) ws.add(cleaned)
    }
  }
  const map = ['codex', 'antigravity', 'workbuddy'].includes(provider)
    ? project?.[provider]
    : project?.customSessions?.[provider]
  const sessionIds = Object.keys(map || {})
  return { workspacePaths: [...ws].filter(Boolean), sessionIds }
}

export function planIncrementalSessions(project, sessions, provider) {
  const plans = []
  for (const session of sessions || []) {
    if (!session || session.error || !Array.isArray(session.messages) || !session.messages.length) continue
    const plan = inspectSession(project, session, provider)
    if (!plan.added) continue
    const startIndex = plan.kind === '追加' ? Math.max(0, session.messages.length - plan.added) : 0
    plans.push({
      session,
      provider,
      kind: plan.kind,
      added: plan.added,
      chat: plan.chat,
      startIndex,
      deltaMessages: session.messages.slice(startIndex),
    })
  }
  return plans
}

const TRIVIAL_RE = /^(?:好|好的|可以|行|嗯|收到|谢谢|没问题|继续|开始|改吧|现在就改|下一步|就这么设计|记录进思绪|存进思绪|读取思绪|实现这个功能(?:[，,\s]*开始)?|ok|okay|yes|no|sure|done|thanks|继续吧|开始吧)[。.!！?？\s]*$/i

function cleanTitleText(text) {
  const stripped = String(text || '')
    .replace(/^(?:\s*[#>*\-`~]+\s*)+/g, '')
    .replace(/\*{2,}|__|`/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  const firstClause = stripped.split(/[\r\n]/)[0]?.trim() || stripped
  return (firstClause || stripped).slice(0, 28)
}

function normDedupeText(text) {
  return String(text || '')
    .normalize('NFKC')
    .replace(/\*{2,}|__|`/g, '')
    .replace(/[\r\n\s]+/g, ' ')
    .replace(/[。.!！；;，,、：:\s]+$/g, '')
    .trim()
}

export function extractOfflineCandidates(deltaLines, topicIndex = 0) {
  const items = []
  for (let i = 0; i < (deltaLines || []).length; i++) {
    const raw = String(deltaLines[i] || '').trim()
    if (!raw || isEnvInjectionText(raw)) continue
    const isUser = /^(用户|user)\s*[：:]/i.test(raw)
    const body = raw.replace(/^(?:用户|AI|user|assistant)\s*[：:]\s*/i, '').trim()
    if (!body || TRIVIAL_RE.test(body)) continue
    // In offline incremental mode, prioritize user statements or explicit decisions/constraints
    if (!isUser && !/(?:决定|确定|必须|严禁|不能|不要|改为|采用|否决|暂缓)/.test(body)) continue
    // Keep each speaker's row until card deduplication can merge the references.

    let type = '想法'
    const question = /[?？]\s*$/.test(body) || /^(?:请问|是否|能否|可不可以|要不要|为什么|怎么才能)/.test(body)
    const tentative = /(?:尚未|还没|没有|未曾|暂未|并未|暂不|还不|不太|不能|无法|并不|未|不)(?:最终|完全|正式)?(?:确定|决定|拍板)|(?:是否|要不要|考虑|可能|假设|打算|建议)(?:先|再|考虑)?(?:采用|改为|定为|确认)/.test(body) || /^(?:建议|可以考虑|假如|如果|先试试|暂不确定|还没决定|尚未决定|我在考虑)/.test(body)
    if (question) type = '问题'
    else if (!isUser) type = '想法'
    else if (/(?:待办|下一步|还需要|待验证|待确认|尚未确认|未经确认)/.test(body)) type = '待办'
    else if (tentative) type = '想法'
    else if (/(?:严禁|必须|红线|不能|不要|不可|绝不|不得|禁止)/.test(body)) type = '约束'
    else if (/(?:决定|确定|确认|改为|采用|定为|拍板|否决|暂缓)/.test(body)) type = '决策'

    const title = cleanTitleText(body)
    if (!title) continue
    items.push({
      topic: topicIndex,
      type,
      title:isUser ? title : "AI 提议 · "+title,
      speaker:isUser?"用户":"AI",
      summary: body.slice(0, 220),
      lines: [i + 1],
    })
    if (items.length >= 24) break
  }
  return items
}

function findSessionOrigin(project, k) {
  for (const [id, info] of Object.entries(project.codex || {})) {
    if (info?.chat === k) return { provider: 'codex', sessionId: id }
  }
  for (const [id, info] of Object.entries(project.antigravity || {})) {
    if (info?.chat === k) return { provider: 'antigravity', sessionId: id }
  }
  for (const [id, info] of Object.entries(project.workbuddy || {})) {
    if (info?.chat === k) return { provider: 'workbuddy', sessionId: id }
  }
  for (const [cid, cmap] of Object.entries(project.customSessions || {})) {
    for (const [id, info] of Object.entries(cmap || {})) {
      if (info?.chat === k) return { provider: cid, sessionId: id }
    }
  }
  return { provider: 'import', sessionId: '' }
}

// Similar sentences may change just one digit, unit or negation. Never use
// fuzzy overlap for destructive deduplication. Preserve ambiguous candidates.
function findDuplicateCard(cards, title, summary, type, topic, speaker) {
  const titleKey = normDedupeText(title)
  const sumKey = normDedupeText(summary)
  if (!sumKey || summary.length >= 220) return null
  for (const [id, c] of Object.entries(cards || {})) {
    if (!c || (c.speaker||"用户")!==speaker || c.type!==type || c.c!==topic || /已否决|已替代|暂缓/.test(c.state || '')) continue
    if (normDedupeText(c.summary)!==sumKey) continue
    const sameTitle = normDedupeText(c.title)===titleKey
    if (sameTitle || (!c.locked && sumKey.length>=12 && id.startsWith('inc_'))) {
      return {id, card:c, locked:c.locked===true}
    }
  }
  return null
}

function buildChunks(rows, startIdx) {
  const chunks = []
  let size = 0
  for (let i = startIdx; i < rows.length; i++) {
    const line = String(rows[i] || '')
    if (!chunks.length || size + line.length + 1 > 24000 || chunks.at(-1).indices.length >= 24) {
      chunks.push({ indices: [], lines: [] })
      size = 0
    }
    chunks.at(-1).indices.push(i)
    chunks.at(-1).lines.push(line)
    size += line.length + 1
  }
  return chunks
}

/**
 * Incrementally ingest new messages from bound sessions and organize ONLY
 * unprocessed trailing slices (organized[k] .. total-1).
 *
 * Guarantees:
 * - Appending 3 messages sends/processes ONLY those 3 messages.
 * - If organize fails on a batch, organized[k] is NOT advanced so the next run resumes safely.
 * - Every extracted candidate enters as state='待确认', locked=false (never overwrites locked cards).
 */
export async function runIncrementalSync(
  project,
  {
    codexSessions = [],
    antigravitySessions = [],
    workbuddySessions = [],
    customSessions = {},
    organizeFn = null,
    aiEnabled = false,
    uuid = () => crypto.randomUUID(),
    now = () => new Date().toISOString(),
  } = {}
) {
  const cfg = ensureSyncConfig(project)
  if (!Array.isArray(project.topics) || !project.topics.length) project.topics = ['未分类']
  project.organized = { ...(project.organized || {}) }
  project.cards = project.cards || {}

  let newMessages = 0
  const ingestedChats = []
  const sessionEntries = [
    ['codex', codexSessions, ''],
    ['antigravity', antigravitySessions, ''],
    ['workbuddy', workbuddySessions, ''],
    ...Object.entries(customSessions || {}).map(([id, entry]) => [
      id,
      Array.isArray(entry) ? entry : entry?.sessions || [],
      Array.isArray(entry) ? id : entry?.name || id,
    ]),
  ]

  for (const [provider, sessions, displayName] of sessionEntries) {
    const plans = planIncrementalSessions(project, sessions, provider)
    if (!plans.length) continue
    newMessages += plans.reduce((s, p) => s + p.added, 0)
    const changed = ingest(
      project,
      plans.map((p) => p.session),
      uuid,
      provider,
      '',
      displayName
    )
    for (const k of changed) if (!ingestedChats.includes(k)) ingestedChats.push(k)
  }


  // Gather ALL bound session chats that have pending unorganized messages (includes prior failures!)
  const candidateChatIndices = new Set(ingestedChats)
  for (const mapKey of ['codex', 'antigravity', 'workbuddy']) {
    for (const info of Object.values(project[mapKey] || {})) {
      if (Number.isInteger(info?.chat)) candidateChatIndices.add(info.chat)
    }
  }
  for (const cmap of Object.values(project.customSessions || {})) {
    for (const info of Object.values(cmap || {})) {
      if (Number.isInteger(info?.chat)) candidateChatIndices.add(info.chat)
    }
  }

  let filteredMessages = 0
  let processedMessages = 0
  let createdCards = 0
  let skippedDuplicates = 0
  const failed = []

  if (cfg.autoOrganize) {
    for (const k of [...candidateChatIndices].sort((a, b) => a - b)) {
      const chat = project.chats?.[k]
      if (!Array.isArray(chat) || chat.length <= 1) continue
      const { total, done, pending } = getPendingRange(project, k)
      if (pending <= 0) continue

      const title = chat[0] || `会话 ${k + 1}`
      const rows = chat.slice(1)
      const { provider } = findSessionOrigin(project, k)
      const chunks = buildChunks(rows, done)

      for (const chunk of chunks) {
        try {
          const filtered=filterRows(chunk.lines)
          const canUseAi =
            Boolean(aiEnabled && !project.localOnly && typeof organizeFn === 'function') &&
            sensitiveLines([...filtered.lines,...project.topics]).length === 0
          const ideas = !filtered.lines.length ? [] : canUseAi
            ? await organizeFn(filtered.lines, project.topics)
            : extractOfflineCandidates(filtered.lines, 0)
          const rawIdeas=mapIdeas(ideas,filtered.groups)
          filteredMessages+=chunk.lines.length-filtered.lines.length

          for (const item of rawIdeas || []) {
            const itemTitle = String(item?.title || '').trim()
            const itemSummary = String(item?.summary || '').trim()
            if (!itemTitle || !itemSummary) continue
            const businessTopics = (project.topics || [])
              .map((t, idx) => ({ t: String(t || '').trim(), idx }))
              .filter(({ t }) => t && !isAgentSessionTopic(t))
            const pickTopicByText = (text) => {
              if (!businessTopics.length) return 0
              const low = String(text || '').toLowerCase()
              let bestIdx = businessTopics[0].idx
              let bestScore = 0
              for (const { t, idx } of businessTopics) {
                let score = 0
                const tl = t.toLowerCase()
                if (low.includes(tl)) score += 6
                const grams = tl.replace(/\s+/g, '')
                for (let g = 0; g + 2 <= grams.length; g++) {
                  const sub = grams.slice(g, g + 2)
                  if (low.includes(sub)) score += 2
                }
                const words = tl.match(/[a-z0-9]{2,}/g) || []
                for (const w of words) if (low.includes(w)) score += 3
                if (score > bestScore) {
                  bestScore = score
                  bestIdx = idx
                }
              }
              return bestIdx
            }
            const defaultTopicIdx = businessTopics.length ? businessTopics[0].idx : 0
            let topicIdx = defaultTopicIdx
            if (Number.isInteger(item.topic) && project.topics[item.topic] && !isAgentSessionTopic(project.topics[item.topic])) {
              topicIdx = item.topic
            } else if (typeof item.topic === 'string' && item.topic.trim() && !isAgentSessionTopic(item.topic)) {
              const found = businessTopics.find(({ t }) => t.toLowerCase() === item.topic.trim().toLowerCase())
              topicIdx = found ? found.idx : pickTopicByText(`${itemTitle} ${itemSummary}`)
            } else {
              topicIdx = pickTopicByText(`${itemTitle} ${itemSummary}`)
            }

            const refs = (Array.isArray(item.lines) ? item.lines : [1])
              .map((n) => chunk.indices[n - 1])
              .filter((idx) => Number.isInteger(idx) && idx >= 0 && idx < total)
              .map((idx) => [k, idx])

            const roles=new Set(refs.map(([chat,row])=>/^(AI|assistant)\s*[：:]/i.test(project.chats[chat]?.[row+1])?'AI':'用户'))
            const speaker=roles.size>1?'混合':[...roles][0]||'未知'
            const type=speaker==='AI' && ['决策','约束'].includes(item.type) ? '想法' : item.type || '想法'
            // An exact assistant echo of an already quoted user line in this
            // conversation is additional evidence, never a new decision.
            const echo = speaker==='AI' && !canUseAi && Object.values(project.cards).find(c=>
              c.speaker==='用户' && !c.locked && c.c===topicIdx && c.summary===itemSummary &&
              c.refs?.some(([chat,row])=>chat===k && /^用户[：:]/.test(project.chats[chat][row+1]) &&
                project.chats[chat][row+1].slice(3).trim()===itemSummary))
            const dup = echo ? {card:echo} : findDuplicateCard(project.cards,itemTitle,itemSummary,type,topicIdx,speaker)
            if (dup) {
              skippedDuplicates++
              if (!dup.locked && refs.length) {
                const nextRefs = [...(Array.isArray(dup.card.refs) ? dup.card.refs : [])]
                for (const [rk, ri] of refs) {
                  if (!nextRefs.some(([x, y]) => x === rk && y === ri)) nextRefs.push([rk, ri])
                }
                dup.card.refs = nextRefs
              }
              continue
            }

            const cid = 'inc_' + uuid().replace(/-/g, '').slice(0, 12)
            const nowIso = new Date().toISOString()
            project.cards[cid] = {
              c: topicIdx,
              type,speaker,
              title: itemTitle,
              summary: itemSummary,
              refs,
              origin: provider,
              state: '试用中',
              trust_tier: 'agent_inferred',
              valid_from: nowIso,
              hit_count: 0,
              locked: false,
              sourceSession: title,
              ...(refs.length ? { sourceLine: refs[0][1] + 1 } : {}),
            }
            createdCards++
          }

          // Advance cursor ONLY after this chunk succeeds!
          const nextCursor = (chunk.indices.at(-1) ?? done - 1) + 1
          project.organized[k] = Math.max(project.organized[k] || 0, nextCursor)
          processedMessages += chunk.indices.length
        } catch (err) {
          failed.push({ chat: k, title, error: err?.message || '增量整理失败' })
          break // Stop this session's remaining chunks; next run resumes from project.organized[k]
        }
      }
    }
  }

  cfg.lastRunAt = now()
  cfg.lastError = failed.map(item=>`${item.title}：${item.error}`).join('。')
  if (newMessages === 0 && processedMessages === 0 && !failed.length) {
    cfg.lastSummary = '无新增消息'
  } else {
    const parts = []
    if (newMessages > 0) parts.push(`新增 ${newMessages} 条`)
    if (processedMessages > 0) parts.push(`整理 ${processedMessages} 条`)
    if (filteredMessages) parts.push(`本地过滤 ${filteredMessages} 条`)
    if (createdCards > 0) parts.push(`已保存 ${createdCards} 条摘录`)
    if (skippedDuplicates > 0) parts.push(`去重 ${skippedDuplicates} 条`)
    if (failed.length > 0) parts.push(`${failed.length} 段待重试`)
    cfg.lastSummary = parts.join(' · ') || '已同步'
  }

  return {
    ok: failed.length === 0,
    ingestedChats,
    newMessages,
    processedMessages,
    filteredMessages,
    createdCards,
    skippedDuplicates,
    failed,
    summary: cfg.lastSummary,
  }
}
