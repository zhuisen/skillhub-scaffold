'use client'

/* SOP 头部当前载入任务的元信息行（id · 由 X 提交于 time），朴素副标题样式，
   与任务详情页头部副标题（tasks/[taskId] 的 headerSubtitle）逐字一致；作为
   PageHeader 的 subtitle 渲染（在 <p> 内，故用 <span> 保持 inline 合法）。
   点击历史任务 resume 进来 / 新建任务后，SOP 标题下方显示是哪个任务、谁何时提交。
   给「点击 = 在向导内 resume」的 SOP 用；点击直接跳任务详情页的 SOP 不需要
   （详情页本来就有这一行）。 */

import { fullFmt } from '@/lib/format'
import { EditableTaskName } from '@/components/task/editable-task-name'

export function SopTaskMetaLine({ taskId, createdAt, submitter, title, fallbackName, onRenamed }: {
  taskId: string
  createdAt: string | null
  submitter?: string | null
  /* 2026-07-31 用户定稿：SOP 头部可点击改任务名——传 onRenamed 即启用行内编辑 */
  title?: string | null
  fallbackName?: string
  onRenamed?: () => void
}): React.ReactElement {
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap',
      fontSize: 12, color: 'var(--text-muted)',
    }}>
      {onRenamed && (
        <>
          <span style={{ color: 'var(--text)', fontWeight: 500 }}>
            <EditableTaskName size="sm" taskId={taskId}
              currentName={(title ?? '').trim() || fallbackName || taskId}
              currentTitle={title ?? null} skillDisplay={fallbackName ?? ''} onSaved={onRenamed} />
          </span>
          <span style={{ color: 'var(--text-subtle)' }}>·</span>
        </>
      )}
      <span className="mono" style={{ fontSize: 12 }}>{taskId}</span>
      <span style={{ color: 'var(--text-subtle)' }}>·</span>
      <span>{submitter ? `由 ${submitter} ` : ''}提交于 {fullFmt(createdAt)}</span>
    </span>
  )
}
