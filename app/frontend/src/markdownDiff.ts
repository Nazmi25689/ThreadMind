export type MarkdownDiffType = 'same' | 'added' | 'removed' | 'collapsed'

export interface MarkdownDiffLine {
  type: MarkdownDiffType
  text: string
  omitted?: number
}

export interface MarkdownDiffResult {
  lines: MarkdownDiffLine[]
  added: number
  removed: number
  unchanged: number
}

const GENERATED_TIME_PATTERN = /(生成时间\s+)[^·\r\n]+?(?=\s+·|$)/g

interface ComparableLine {
  raw: string
  comparison: string
}

export function normalizeComparisonLine(line: string): string {
  return line.trimEnd().replace(GENERATED_TIME_PATTERN, '$1<忽略>')
}

function toComparableLines(markdown: string): ComparableLine[] {
  return markdown
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((raw) => ({
      raw: raw.trimEnd(),
      comparison: normalizeComparisonLine(raw),
    }))
    .filter((line) => line.comparison.trim().length > 0)
}

function collectOperations(before: ComparableLine[], after: ComparableLine[]): MarkdownDiffLine[] {
  const table = Array.from({ length: before.length + 1 }, () => new Uint32Array(after.length + 1))
  for (let i = before.length - 1; i >= 0; i -= 1) {
    for (let j = after.length - 1; j >= 0; j -= 1) {
      table[i][j] = before[i].comparison === after[j].comparison
        ? table[i + 1][j + 1] + 1
        : Math.max(table[i + 1][j], table[i][j + 1])
    }
  }

  const operations: MarkdownDiffLine[] = []
  let i = 0
  let j = 0
  while (i < before.length && j < after.length) {
    if (before[i].comparison === after[j].comparison) {
      operations.push({ type: 'same', text: after[j].raw })
      i += 1
      j += 1
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      operations.push({ type: 'removed', text: before[i].raw })
      i += 1
    } else {
      operations.push({ type: 'added', text: after[j].raw })
      j += 1
    }
  }
  while (i < before.length) {
    operations.push({ type: 'removed', text: before[i].raw })
    i += 1
  }
  while (j < after.length) {
    operations.push({ type: 'added', text: after[j].raw })
    j += 1
  }
  return operations
}

export function diffMarkdown(beforeMarkdown: string, afterMarkdown: string, context = 2): MarkdownDiffResult {
  const before = toComparableLines(beforeMarkdown || '')
  const after = toComparableLines(afterMarkdown || '')
  const operations = collectOperations(before, after)
  const added = operations.filter((operation) => operation.type === 'added').length
  const removed = operations.filter((operation) => operation.type === 'removed').length

  if (added === 0 && removed === 0) {
    return { lines: [], added: 0, removed: 0, unchanged: operations.length }
  }

  const keep = new Uint8Array(operations.length)
  operations.forEach((operation, index) => {
    if (operation.type === 'same') return
    const start = Math.max(0, index - context)
    const end = Math.min(operations.length - 1, index + context)
    for (let cursor = start; cursor <= end; cursor += 1) keep[cursor] = 1
  })

  const lines: MarkdownDiffLine[] = []
  let cursor = 0
  while (cursor < operations.length) {
    if (keep[cursor]) {
      lines.push(operations[cursor])
      cursor += 1
      continue
    }
    let end = cursor
    while (end < operations.length && !keep[end]) end += 1
    lines.push({ type: 'collapsed', text: '', omitted: end - cursor })
    cursor = end
  }

  return {
    lines,
    added,
    removed,
    unchanged: operations.length - added - removed,
  }
}

export function isSameMarkdown(beforeMarkdown: string, afterMarkdown: string): boolean {
  const result = diffMarkdown(beforeMarkdown, afterMarkdown, 0)
  return result.added === 0 && result.removed === 0
}