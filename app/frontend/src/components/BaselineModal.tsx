import { useEffect, useState } from 'react'
import { AlertTriangle, LockKeyhole, Plus, Trash2 } from 'lucide-react'
import { api } from '../api'
import type { Constraint, ProjectState } from '../types'
import { Modal } from './Modal'

interface BaselineModalProps {
  open: boolean
  projectId: string
  constraints: Constraint[]
  nextVersion: number
  onClose: () => void
  onSaved: (state: ProjectState, message: string) => void
}

interface DraftConstraint extends Constraint {
  isNew?: boolean
}

function normalize(constraint: DraftConstraint): Constraint {
  return {
    id: constraint.id || '',
    code: constraint.code.trim(),
    text: constraint.text.trim(),
    quote: constraint.quote.trim() || constraint.text.trim(),
    scope: constraint.scope.trim() || '当前范围',
    locked: constraint.locked,
    rule: constraint.rule || 'generic',
  }
}

export function BaselineModal({ open, projectId, constraints, nextVersion, onClose, onSaved }: BaselineModalProps) {
  const [drafts, setDrafts] = useState<DraftConstraint[]>([])
  const [confirming, setConfirming] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (open) {
      setDrafts(constraints.map((c) => ({ ...c })))
      setConfirming(false)
      setError('')
    }
  }, [open, constraints])

  const hasLockedChange = constraints.some((original) => {
    if (!original.locked) return false
    const candidate = drafts.find((d) => d.id === original.id)
    if (!candidate) return true
    return (
      candidate.text.trim() !== original.text.trim() ||
      (candidate.scope || '').trim() !== (original.scope || '').trim() ||
      (candidate.code || '').trim() !== (original.code || '').trim() ||
      !candidate.locked
    )
  })

  const update = (index: number, patch: Partial<DraftConstraint>) => {
    setDrafts((current) => current.map((item, i) => (i === index ? { ...item, ...patch } : item)))
    setConfirming(false)
  }

  const addConstraint = () => {
    setDrafts((current) => [
      ...current,
      {
        id: '',
        code: `U${current.length + 1}`,
        text: '',
        quote: '',
        scope: '门店试点',
        locked: true,
        rule: 'generic',
        isNew: true,
      },
    ])
  }

  const remove = (index: number) => {
    setDrafts((current) => current.filter((_, i) => i !== index))
    setConfirming(false)
  }

  const submit = async () => {
    setError('')
    const cleaned = drafts.map(normalize).filter((c) => c.text)
    if (cleaned.length !== drafts.length) {
      setError('请填写所有要求内容，或删除空白条目。')
      return
    }
    if (cleaned.length === 0) {
      setError('至少保留一条已确认要求。')
      return
    }
    if (hasLockedChange && !confirming) {
      setConfirming(true)
      return
    }
    setSaving(true)
    try {
      const saved = await api.updateBaseline(projectId, cleaned, hasLockedChange)
      onSaved(saved, hasLockedChange ? `已保存第 ${saved.baseline.version} 版，请重新检查。` : '共同要求已更新。')
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      title="编辑共同要求"
      subtitle="两段对话都会按这些要求检查。修改或删除已锁定的要求后，需要重新检查和确认。"
      onClose={onClose}
      size="lg"
      footer={
        confirming ? (
          <>
            <div className="modal-confirm-note">
              <AlertTriangle size={17} />
              <span>保存为第 {nextVersion} 版后，之前的检查结果和选择将失效。</span>
            </div>
            <button className="btn btn-secondary" onClick={() => setConfirming(false)} disabled={saving}>
              返回检查
            </button>
            <button className="btn btn-danger" onClick={submit} disabled={saving}>
              {saving ? '正在生成…' : '确认并保存'}
            </button>
          </>
        ) : (
          <>
            <button className="btn btn-ghost" onClick={addConstraint}>
              <Plus size={16} /> 添加要求
            </button>
            <span className="modal-foot-spacer" />
            <button className="btn btn-secondary" onClick={onClose}>
              取消
            </button>
            <button className="btn btn-primary" onClick={submit} disabled={saving}>
              {saving ? '正在保存…' : '保存要求'}
            </button>
          </>
        )
      }
    >
      <div className="baseline-editor">
        <div className="baseline-editor-note">
          <LockKeyhole size={15} />
          <span>每行填一条要求，检查时会逐条对照。</span>
        </div>
        {drafts.map((constraint, index) => (
          <div className="baseline-edit-row" key={constraint.id || `new-${index}`}>
            <div className="baseline-edit-top">
              <div className="code-field">
                <label>编号</label>
                <input
                  value={constraint.code}
                  onChange={(event) => update(index, { code: event.target.value })}
                  placeholder="U1"
                />
              </div>
              <div className="scope-field">
                <label>适用范围</label>
                <input
                  value={constraint.scope}
                  onChange={(event) => update(index, { scope: event.target.value })}
                  placeholder="门店试点"
                />
              </div>
              <label className="lock-toggle">
                <input
                  type="checkbox"
                  checked={constraint.locked}
                  onChange={(event) => update(index, { locked: event.target.checked })}
                />
                <LockKeyhole size={14} /> 锁定
              </label>
              <button className="icon-button danger-hover" onClick={() => remove(index)} aria-label="删除要求">
                <Trash2 size={17} />
              </button>
            </div>
            <label className="field-stack">
              <span>要求原文</span>
              <textarea
                rows={2}
                value={constraint.text}
                onChange={(event) => update(index, { text: event.target.value })}
                placeholder="写明明确限制、数字或适用范围"
              />
            </label>
            <label className="field-stack subtle-field">
              <span>来源引文（可选）</span>
              <input
                value={constraint.quote}
                onChange={(event) => update(index, { quote: event.target.value })}
                placeholder="保留用户确认时的原句"
              />
            </label>
          </div>
        ))}
        {error ? <div className="inline-error">{error}</div> : null}
      </div>
    </Modal>
  )
}