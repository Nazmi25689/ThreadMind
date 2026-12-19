import { Check, ChevronRight, GitMerge, MessagesSquare, ClipboardCheck } from 'lucide-react'
import type { PageKey, ProjectState } from '../types'
import { cn } from '../utils'

interface StepRailProps {
  state: ProjectState
  page: PageKey
  onNavigate: (page: PageKey) => void
}

export function StepRail({ state, page, onNavigate }: StepRailProps) {
  const conflictCount = state.review?.conflicts.length || 0
  const unresolved = state.review?.conflicts.filter((c) => c.status !== 'resolved').length || 0
  const pending = state.merge.pending_steps.length
  const inputDone = Boolean(state.review)
  const mergeDone = state.merge.valid
  const handoffDone = state.snapshots.length > 0
  const activeStep = page === 'workbench' ? 1 : page === 'review' ? 2 : page === 'handoff' ? 3 : 0

  const steps: Array<{
    number: number
    title: string
    detail: string
    page: PageKey
    done: boolean
    current: boolean
    icon: typeof MessagesSquare
  }> = [
    {
      number: 1,
      title: '梳理两路探索',
      detail: inputDone ? `${state.baseline.constraints.length} 条共同约束` : '粘贴两栏材料',
      page: 'workbench',
      done: inputDone,
      current: activeStep === 1 && !mergeDone,
      icon: MessagesSquare,
    },
    {
      number: 2,
      title: '裁决与确认',
      detail: mergeDone ? '合并已通过' : unresolved > 0 ? `${unresolved} 项待裁决` : pending > 0 ? `${pending} 项待确认` : inputDone ? '等待确认' : '先运行复核',
      page: 'review',
      done: mergeDone,
      current: activeStep === 2 || (activeStep === 1 && inputDone && !mergeDone),
      icon: GitMerge,
    },
    {
      number: 3,
      title: '上下文交接',
      detail: handoffDone ? `${state.snapshots.length} 个历史版本` : state.merge.valid ? '可生成执行稿' : '当前仅为草稿',
      page: 'handoff',
      done: handoffDone,
      current: activeStep === 3,
      icon: ClipboardCheck,
    },
  ]

  return (
    <div className="step-rail" aria-label="工作流程">
      {steps.map((step, index) => {
        const Icon = step.icon
        return (
          <div className="step-rail-item" key={step.number}>
            <button
              className={cn('step-button', step.current && 'is-current', step.done && 'is-done')}
              onClick={() => onNavigate(step.page)}
              aria-current={step.current ? 'step' : undefined}
            >
              <span className="step-icon">
                {step.done ? <Check size={16} strokeWidth={2.6} /> : <Icon size={16} />}
              </span>
              <span className="step-copy">
                <span className="step-title">
                  <span className="step-number">0{step.number}</span>
                  {step.title}
                </span>
                <span className="step-detail">{step.detail}</span>
              </span>
              {index < steps.length - 1 ? <ChevronRight className="step-arrow" size={16} /> : null}
            </button>
            {index < steps.length - 1 ? <span className={cn('step-line', step.done && 'is-done')} /> : null}
          </div>
        )
      })}
    </div>
  )
}