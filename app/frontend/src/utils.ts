export function cn(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(' ')
}

export function formatTime(value?: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date)
}

export function formatNumber(value: number | null | undefined): string {
  return new Intl.NumberFormat('zh-CN').format(value || 0)
}

export function formatDuration(ms: number | null | undefined): string {
  if (!ms) return '0 ms'
  if (ms < 1000) return `${ms} ms`
  return `${(ms / 1000).toFixed(1)} s`
}

export const typeLabel: Record<string, string> = {
  Constraint: '约束',
  Fact: '事实',
  Proposal: '建议',
  Decision: '决定',
}

export const actionLabel: Record<string, string> = {
  keep: '保留原步骤',
  exclude: '排除',
  modify: '修改步骤',
  defer: '暂缓',
  adopt: '确认采纳',
}

export const purposeLabel: Record<string, string> = {
  semantic_review: '语义复核',
  semantic_review_retry: '复核重试',
  smoke: '连通性校验',
  chat: '对话',
}

export const modeLabel: Record<string, string> = {
  platform: '盐城平台',
  mock: '模拟模式',
  local: '本地规则',
  rule_fallback: '平台回退',
}

export function branchTone(branch: string): string {
  return branch === 'A' ? 'branch-a' : 'branch-b'
}

export function referenceReplacement(conflict: {
  constraint_text: string
  title?: string
  proposed_text: string
}): string {
  const basis = `${conflict.constraint_text} ${conflict.title || ''}`
  if (/原图|票据图片|原始票据/.test(basis)) {
    return '断网时使用本地 OCR 识别，低置信度票据由店员人工核对；票据原图仅保存在门店电脑，网络恢复后也不上传原图。'
  }
  if (/短信/.test(basis) || /落库/.test(basis)) {
    return '预约请求成功落库后再发送确认短信；短信发送失败时重试，并沿用原订单号。'
  }
  if (/客户.*请求|重复提交|请求编号/.test(basis)) {
    return '两个入口共享同一预约表，提交时按客户与请求编号去重，同一预约请求只生成一个订单。'
  }
  if (/技师.*时段|同一时段|共享名额|预约表/.test(basis)) {
    return '两个入口共用同一预约表，对技师与时段的有效占用执行原子校验并写入，确保同一时段至多一笔有效预约。'
  }
  if (/支付|收款|付款/.test(basis)) {
    return `本轮不引入在线收款：${conflict.proposed_text}`
  }
  return `在满足「${conflict.constraint_text}」的前提下：${conflict.proposed_text}`
}

export async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text)
    return
  }
  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.style.position = 'fixed'
  textarea.style.opacity = '0'
  document.body.appendChild(textarea)
  textarea.select()
  document.execCommand('copy')
  document.body.removeChild(textarea)
}

export function downloadText(filename: string, text: string): void {
  const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}