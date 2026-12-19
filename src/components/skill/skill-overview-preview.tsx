'use client'

import { Suspense, type ComponentType } from 'react'
import useSWR from 'swr'
import { authFetcher } from '@/lib/client'
import { Skeleton } from '@/components/ui/feedback'

/* 「查看文档」弹窗底部嵌入该 skill 一个已完成任务的**效果示例**，让用户开跑前先看到产出长什么样。

   两轨：
   - **富概览轨**：skill 在 `OVERVIEW_MAP` 里 → 渲染任务详情页「概览」tab 的同款图表组件
     （各自按 taskId 自取数）。lazy 加载，避免 skill 表单页预载所有图表库。
     做了富概览组件（`<XxxOverview taskId>`）就要在这里登记，两处同步。
   - **通用兜底轨**：不在 map 里 → `GenericArtifactPreview`（产物清单 + summary 关键数字）。
     新 skill 什么都不用做就有兜底示例。

   唯一无预览：纯前端、无产物的 skill（登记进 NO_PREVIEW_SKILLS，
   与任务详情页 NO_ARTIFACT_SKILLS 同口径）。 */

type OverviewComp = ComponentType<{ taskId: string }>

const OVERVIEW_MAP: Record<string, OverviewComp> = {
  // 示例（做了富概览组件后按此登记）：
  // my_skill: lazy(() =>
  //   import('@/components/task/my-skill-overview').then((m) => ({ default: m.MySkillOverview })),
  // ) as OverviewComp,
}

/* 纯前端、无下载产物 → 连通用兜底也没得展示（与任务详情页 NO_ARTIFACT_SKILLS 同口径）。 */
const NO_PREVIEW_SKILLS = new Set<string>([])

export function hasOverviewPreview(skill: string): boolean {
  // 富概览 or 通用产物兜底——除 NO_PREVIEW_SKILLS 外全部有效果示例
  return !NO_PREVIEW_SKILLS.has(skill)
}

function fmtBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return ''
  if (n >= 1 << 20) return `${(n / (1 << 20)).toFixed(1)} MB`
  if (n >= 1 << 10) return `${(n / (1 << 10)).toFixed(0)} KB`
  return `${n} B`
}

/* summary 里挑「人能读」的标量做 KPI 卡：数字优先，短字符串次之；下划线/私有键跳过。 */
function pickKpis(summary: Record<string, unknown> | null | undefined): Array<[string, string]> {
  if (!summary) return []
  const out: Array<[string, string]> = []
  for (const [k, v] of Object.entries(summary)) {
    if (k.startsWith('_')) continue
    if (typeof v === 'number' && Number.isFinite(v)) out.push([k, String(v)])
    else if (typeof v === 'string' && v && v.length <= 40) out.push([k, v])
    if (out.length >= 8) break
  }
  return out
}

/** 通用效果示例（无富概览 skill 的兜底）：产物清单 + summary 关键数字。自取数。 */
function GenericArtifactPreview({ taskId }: { taskId: string }) {
  const { data } = useSWR<{ files: Array<{ filename: string; size: number }>; summary: Record<string, unknown> | null }>(
    `/api/tasks/${taskId}/outputs`, authFetcher, { revalidateOnFocus: false },
  )
  if (!data) return <Skeleton height={160} />
  const files = data.files ?? []
  const kpis = pickKpis(data.summary)
  if (files.length === 0 && kpis.length === 0) return null
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {kpis.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 10 }}>
          {kpis.map(([k, v]) => (
            <div key={k} style={{
              padding: '10px 12px', background: 'var(--surface-2)',
              border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)',
            }}>
              <div style={{ fontSize: 10.5, color: 'var(--text-muted)', letterSpacing: '0.03em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{k}</div>
              <div className="mono" style={{ fontSize: 18, fontWeight: 700, marginTop: 3, color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{v}</div>
            </div>
          ))}
        </div>
      )}
      {files.length > 0 && (
        <div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', borderBottom: '1px solid var(--border)', paddingBottom: 4, marginBottom: 4 }}>
            交付产物（{files.length} 个）
          </div>
          {files.slice(0, 8).map((f) => (
            <div key={f.filename} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 12, lineHeight: '22px' }}>
              <span className="mono" style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.filename}</span>
              <span style={{ flexShrink: 0, color: 'var(--text-subtle)', fontVariantNumeric: 'tabular-nums' }}>{fmtBytes(f.size)}</span>
            </div>
          ))}
          {files.length > 8 && (
            <div style={{ fontSize: 11, color: 'var(--text-subtle)', marginTop: 2 }}>… 其余 {files.length - 8} 个见任务详情页</div>
          )}
        </div>
      )}
    </div>
  )
}

export function SkillOverviewPreview({ skill, taskId }: { skill: string; taskId: string }) {
  if (NO_PREVIEW_SKILLS.has(skill)) return null
  const Comp = OVERVIEW_MAP[skill]
  if (!Comp) return <GenericArtifactPreview taskId={taskId} />
  return (
    <Suspense fallback={<Skeleton height={260} />}>
      <Comp taskId={taskId} />
    </Suspense>
  )
}
