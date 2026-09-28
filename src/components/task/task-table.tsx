'use client'

import type { CSSProperties, MouseEvent, ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { Avatar } from '@/components/ui/avatar'
import { StatusPill } from '@/components/ui/badge'
import { Button, IconButton } from '@/components/ui/button'
import { Progress } from '@/components/ui/data-viz'
import { Checkbox } from '@/components/ui/forms'
import { Dropdown, type DropdownItem } from '@/components/ui/overlay'
import { extractWorkload } from '@/lib/task-eta'
import { fmt, formatDuration } from '@/lib/format'
import { getTaskEmoji } from '@/lib/ui-constants'
import { getSopBySkill, taskViewHref, type SopDef } from '@/lib/sops-registry'
import type { SkillDefinition, Task, TaskProgress } from '@/types'

export interface TaskWithUser extends Task {
  username?: string
  /* v1.8.0 — submitter 称谓; preferred over username when non-empty. */
  name?: string | null
}

interface TaskTableProps {
  tasks: TaskWithUser[]
  selected?: Set<string>
  onSelectChange?: (next: Set<string>) => void
  skills: SkillDefinition[]
  onAction?: (taskId: string, action: 'retry' | 'retry-failed' | 'cancel' | 'delete' | 'download') => void
}

/* F — duration cell color rules. Customer asked for visual at-a-glance:
     <30s 绿（快） / 30s-5min 默认灰 / 5-10min 橙 / >10min 红（异常长）。
   完成耗时反映系统健康，慢任务一眼就能挑出来。 */
function durationColor(sec: number | null): string {
  if (sec == null) return 'var(--text-muted)'
  if (sec < 30) return 'var(--success)'
  if (sec < 300) return 'var(--text-muted)'
  if (sec < 600) return 'var(--warning)'
  return 'var(--danger)'
}

/* A — row tint logic. failed → 浅红整行 + 红边线；
     partial-completed → 浅黄整行 + 黄边线。 */
function rowAccent(status: string, isPartial: boolean): { borderLeft: string; bg: string; hoverBg: string } {
  if (status === 'failed') {
    return {
      borderLeft: '3px solid var(--danger)',
      bg: 'color-mix(in oklch, var(--danger-soft) 50%, transparent)',
      hoverBg: 'var(--danger-soft)',
    }
  }
  if (isPartial) {
    return {
      borderLeft: '3px solid var(--warning)',
      bg: 'color-mix(in oklch, var(--warning-soft) 40%, transparent)',
      hoverBg: 'var(--warning-soft)',
    }
  }
  return {
    borderLeft: '3px solid transparent',
    bg: 'transparent',
    hoverBg: 'var(--surface-2)',
  }
}

function deriveTitle(task: TaskWithUser, skill?: SkillDefinition, sop?: SopDef): string {
  /* P5: prefer task.title (DB column) */
  if (task.title && task.title.trim()) return task.title
  const batchName = (task.inputParams as { batch_name?: unknown } | null)?.batch_name
  if (typeof batchName === 'string' && batchName.trim()) return batchName
  if (skill?.displayName) return skill.displayName
  if (sop?.displayName) return sop.displayName
  return task.skill
}

function durationSeconds(task: TaskWithUser): number | null {
  if (!task.startedAt || !task.finishedAt) return null
  const start = new Date(task.startedAt).getTime()
  const end = new Date(task.finishedAt).getTime()
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return null
  return Math.round((end - start) / 1000)
}

function progressPercent(progress: TaskProgress | null): number {
  if (!progress) return 0
  if (typeof progress.percent === 'number') return Math.max(0, Math.min(100, progress.percent))
  if (progress.total > 0) return Math.round((progress.step / progress.total) * 100)
  return 0
}

/* 体量列 fallback 的单位标签：workload key → 业务单位（与 ETA 先验同一 extractWorkload
   口径——体量列、ETA、进度计数三处的「处理量」语义对齐） */
const WORKLOAD_UNIT: Record<string, string> = {
  asins: 'ASIN', asin: 'ASIN', asin_list: 'ASIN',
  keywords: '词', keyword: '词', keyword_list: '词',
  sellers: '卖家', seller_ids: '卖家', urls: 'URL', skus: 'SKU', seeds: '种子',
}

function workloadUnit(key: string): string {
  return WORKLOAD_UNIT[key.toLowerCase()] ?? '项'
}

/* 体量列例外集：这些 skill 的 progress.itemTotal 写的是「步数 / 输出数」而非输入处理量
   （典型症状：顶层 itemTotal 变成了「步数」或「文件数」，而不是任务处理量）
   文件数），体量列对它们改用 extractWorkload 取输入列表处理量（如 285 ASIN）。其余 skill 的
   itemTotal 本就 = 处理量的 skill 走默认（itemTotal 优先），保持原样
   ）。长期根治看 worker 端 ProgressReporter 的 tick/subtask 口径。 */
const VOLUME_PREFER_INPUT = new Set<string>([])

export function TaskTable({ tasks, selected, onSelectChange, skills, onAction }: TaskTableProps) {
  const router = useRouter()
  const skillMap = new Map(skills.map(s => [s.name, s]))

  const allSelected = !!selected && tasks.length > 0 && tasks.every(t => selected.has(t.id))
  const someSelected = !!selected && tasks.some(t => selected.has(t.id))

  const toggle = (id: string) => {
    if (!onSelectChange || !selected) return
    const ns = new Set(selected)
    if (ns.has(id)) ns.delete(id)
    else ns.add(id)
    onSelectChange(ns)
  }

  const toggleAll = () => {
    if (!onSelectChange) return
    if (allSelected) onSelectChange(new Set())
    else onSelectChange(new Set(tasks.map(t => t.id)))
  }

  return (
    <div className="app-table-scroll">
    <table style={{ width: '100%', minWidth: 1280, borderCollapse: 'collapse', fontSize: 13 }}>
      {/* v2.6.33 — sticky thead 配合 /tasks 页面外层 overflow-y:auto 容器，
         滚动表体时表头保持视野。background + zIndex 防止行内容透过去。 */}
      <thead style={{ position: 'sticky', top: 0, zIndex: 2 }}>
        <tr style={{ background: 'var(--surface-2)' }}>
          {selected && (
            <Th style={{ width: 36, paddingLeft: 16 }}>
              <Checkbox checked={allSelected} indeterminate={!allSelected && someSelected} onChange={toggleAll} />
            </Th>
          )}
          <Th style={{ minWidth: 200 }}>任务名</Th>
          <Th style={{ width: 130 }}>任务 ID</Th>
          <Th style={{ width: 150 }}>Skill</Th>
          <Th style={{ width: 100 }}>状态</Th>
          <Th style={{ width: 130 }}>进度</Th>
          <Th style={{ width: 100 }}>结果</Th>
          <Th style={{ width: 90 }}>体量</Th>
          <Th style={{ width: 110 }}>提交者</Th>
          <Th style={{ width: 110 }}>提交时间</Th>
          <Th style={{ width: 70, textAlign: 'right' }}>耗时</Th>
          <Th style={{ width: 90 }}>{''}</Th>
        </tr>
      </thead>
      <tbody>
        {tasks.map(task => {
          const skill = skillMap.get(task.skill)
          /* SOP runs carry the internal pipeline skill name (absent from
             skillMap by design); fall back to the SopDef so they brand as
             显示 SOP 的中文名 + emoji，而不是内部 skill 名。 */
          const sop = skill ? undefined : getSopBySkill(task.skill)
          const title = deriveTitle(task, skill, sop)
          /* v1.8.0 — name (称谓) > username > 用户#<id> fallback. Trimmed
             so leading/trailing whitespace doesn't smuggle through. */
          const ownerName = task.name?.trim() || task.username || `用户#${task.userId}`
          const durSec = durationSeconds(task)
          const progress = task.progress as TaskProgress | null
          const pct = progressPercent(progress)

          const isActive = task.status === 'queued' || task.status === 'processing'
          const canRetry = task.status === 'failed' || task.status === 'cancelled'
          const canDownload = task.status === 'completed'

          const items: DropdownItem[] = [
            { label: '查看详情', icon: 'eye', onClick: () => router.push(taskViewHref(task)) },
          ]
          if (canRetry) items.push({ label: '重新运行', icon: 'refresh', onClick: () => onAction?.(task.id, 'retry') })
          if (canDownload) items.push({ label: '下载产物', icon: 'download', onClick: () => onAction?.(task.id, 'download') })
          if (isActive) {
            items.push({ divider: true })
            items.push({ label: '取消', icon: 'x', danger: true, onClick: () => onAction?.(task.id, 'cancel') })
          }
          items.push({ divider: true })
          items.push({ label: '删除', icon: 'trash', danger: true, onClick: () => onAction?.(task.id, 'delete') })

          /* 元素级计数（批量下载类 skill）——展示
           * '已下载 30/100' that customers asked for. Two states matter:
           *   processing → live counter beside the progress bar.
           *   completed + failures → 'partial complete' label so a row with 2
           *     failed ASINs out of 100 doesn't look identical to a clean run. */
          const itemDone = progress?.itemDone
          const itemTotal = progress?.itemTotal
          const itemFailed = progress?.itemFailed ?? 0
          const itemLabel = progress?.itemLabel ?? '项'
          const hasItemCounter = typeof itemDone === 'number' && typeof itemTotal === 'number' && itemTotal > 0
          const isPartial = task.status === 'completed' && itemFailed > 0
          const accent = rowAccent(task.status, isPartial)
          /* E — failed tasks get a hover tooltip with the error preview so users
             don't have to drill into the detail page just to see the cause. */
          const errorTooltip = task.status === 'failed' && task.error
            ? (task.error.length > 200 ? task.error.slice(0, 200) + '…' : task.error)
            : undefined
          /* B — inline retry-failed shortcut: only on partial-completed rows where
             we have a clear failed subset to rerun. Hidden otherwise. */
          const showRetryFailed = isPartial && itemFailed > 0
          return (
            <tr
              key={task.id}
              title={errorTooltip}
              style={{
                borderTop: '1px solid var(--border-subtle)',
                borderLeft: accent.borderLeft,
                background: accent.bg,
                cursor: 'pointer',
                transition: 'background 120ms',
              }}
              onClick={() => router.push(taskViewHref(task))}
              onMouseEnter={(e) => { e.currentTarget.style.background = accent.hoverBg }}
              onMouseLeave={(e) => { e.currentTarget.style.background = accent.bg }}
            >
              {selected && (
                <Td
                  style={{ paddingLeft: 16 }}
                  onClick={(e: MouseEvent) => { e.stopPropagation(); toggle(task.id) }}
                >
                  <Checkbox checked={selected.has(task.id)} onChange={() => toggle(task.id)} />
                </Td>
              )}
              <Td>
                <div style={{ fontWeight: 500 }}>{title}</div>
              </Td>
              <Td>
                <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-subtle)', whiteSpace: 'nowrap' }}>{task.id}</span>
              </Td>
              <Td>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontSize: 18, lineHeight: 1, flexShrink: 0 }}>{getTaskEmoji(task.skill)}</span>
                  <span style={{ fontSize: 12 }}>{skill?.displayName ?? sop?.displayName ?? task.skill}</span>
                  {sop && (
                    <span style={{
                      fontSize: 9.5, fontWeight: 700, letterSpacing: '0.04em',
                      padding: '1px 5px', borderRadius: 'var(--radius-xs)',
                      color: '#f97316', background: 'color-mix(in oklch, #f97316 14%, transparent)',
                      flexShrink: 0,
                    }}>SOP</span>
                  )}
                </div>
              </Td>
              <Td>
                <StatusPill status={task.status} size="sm" />
              </Td>

              {/* 进度列 — running: bar+计数 / completed: 仅计数 / 其他: — */}
              <Td>
                {task.status === 'processing' ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
                    <Progress value={pct} max={100} animated color="var(--info)" height={4} />
                    <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                      {hasItemCounter ? `${itemDone}/${itemTotal}` : `${pct}%`}
                    </span>
                  </div>
                ) : task.status === 'completed' && hasItemCounter ? (
                  <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{itemDone}/{itemTotal}</span>
                ) : task.status === 'completed' ? (
                  <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>100%</span>
                ) : (
                  <span style={{ color: 'var(--text-subtle)' }}>—</span>
                )}
              </Td>

              {/* 结果列 — completed/failed/cancelled 才显示 */}
              <Td>
                {task.status === 'completed' && isPartial && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5, color: 'var(--warning)', fontWeight: 600 }}>
                    ⚠ {itemTotal! - itemFailed}/{itemTotal}
                  </span>
                )}
                {task.status === 'completed' && !isPartial && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5, color: 'var(--success)', fontWeight: 500 }}>
                    ✓ 全部
                  </span>
                )}
                {task.status === 'failed' && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5, color: 'var(--danger)', fontWeight: 500 }}>
                    ✗ 失败
                  </span>
                )}
                {task.status === 'cancelled' && (
                  <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>已取消</span>
                )}
                {(task.status === 'queued' || task.status === 'processing') && (
                  <span style={{ color: 'var(--text-subtle)' }}>—</span>
                )}
              </Td>

              {/* 体量列 — 默认 itemTotal 优先（per-element skill 的 itemTotal 本就=处理量，
                 元素级计数正常的 skill 保持原样）；
                 仅 VOLUME_PREFER_INPUT 里的 skill（itemTotal 是步数/输出数）改用 extractWorkload
                 取输入处理量。无 itemTotal 时统一退
                 extractWorkload / inputFiles 数。 */}
              <Td>
                {(() => {
                  if (VOLUME_PREFER_INPUT.has(task.skill)) {
                    // summary 模式 inputParams 已裁剪 → 用服务端预计算的 workload；全量模式回退本地算
                    const wi = task.workload ?? extractWorkload(task.inputParams as Record<string, unknown> | null)
                    if (wi) {
                      return (
                        <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }} title={`来自参数 ${wi.key}`}>
                          {wi.n} {workloadUnit(wi.key)}
                        </span>
                      )
                    }
                  }
                  if (hasItemCounter) {
                    return <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{itemTotal} {itemLabel}</span>
                  }
                  const w = task.workload ?? extractWorkload(task.inputParams as Record<string, unknown> | null)
                  if (w) {
                    return (
                      <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }} title={`来自参数 ${w.key}`}>
                        {w.n} {workloadUnit(w.key)}
                      </span>
                    )
                  }
                  if (task.inputFileCount != null && task.inputFileCount > 0) {
                    return <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{task.inputFileCount} 文件</span>
                  }
                  const inputFiles = task.inputFiles as Record<string, unknown> | null
                  if (inputFiles) {
                    let count = 0
                    for (const v of Object.values(inputFiles)) {
                      if (Array.isArray(v)) count += v.length
                      else if (v) count += 1
                    }
                    if (count > 0) return <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{count} 文件</span>
                  }
                  return <span style={{ color: 'var(--text-subtle)' }}>—</span>
                })()}
              </Td>

              <Td>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Avatar
                    user={{
                      username: task.username ?? `u${task.userId}`,
                      name: task.name?.trim() || undefined,
                    }}
                    size={20}
                  />
                  <span style={{ fontSize: 12 }}>{ownerName}</span>
                </div>
              </Td>
              <Td><span style={{ color: 'var(--text-muted)' }}>{fmt(task.createdAt)}</span></Td>
              <Td style={{ textAlign: 'right' }}>
                <span className="mono" style={{ fontSize: 12, color: durationColor(durSec), fontWeight: durSec != null && durSec >= 300 ? 600 : 400 }}>
                  {durSec != null ? formatDuration(durSec) : '—'}
                </span>
              </Td>
              <Td onClick={(e: MouseEvent) => e.stopPropagation()}>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  {showRetryFailed && (
                    <Button
                      variant="danger-soft"
                      size="sm"
                      icon="refresh"
                      onClick={(e) => { e.stopPropagation(); onAction?.(task.id, 'retry-failed') }}
                      title={`重跑失败的 ${itemFailed} 个 ASIN`}
                    >
                      重跑 {itemFailed}
                    </Button>
                  )}
                  <Dropdown
                    align="right"
                    trigger={<IconButton icon="more" size={26} />}
                    items={items}
                  />
                </div>
              </Td>
            </tr>
          )
        })}
      </tbody>
    </table>
    </div>
  )
}

interface CellProps {
  children?: ReactNode
  style?: CSSProperties
  onClick?: (e: MouseEvent<HTMLTableCellElement>) => void
}

function Th({ children, style }: CellProps) {
  return (
    <th
      style={{
        fontSize: 11,
        fontWeight: 600,
        color: 'var(--text-muted)',
        textTransform: 'uppercase',
        letterSpacing: '0.04em',
        textAlign: 'left',
        padding: '10px 12px',
        ...style,
      }}
    >
      {children}
    </th>
  )
}

function Td({ children, style, onClick }: CellProps) {
  return (
    <td style={{ padding: '12px', verticalAlign: 'middle', ...style }} onClick={onClick}>
      {children}
    </td>
  )
}
