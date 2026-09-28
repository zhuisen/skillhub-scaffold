'use client'

import { useEffect, useState } from 'react'
import useSWR from 'swr'
import { authFetcher } from '@/lib/client'
import { stageProgressFraction, type EtaPrior } from '@/lib/task-eta'
import { Card } from '@/components/ui/card'
import { Progress } from '@/components/ui/data-viz'
import { Icon } from '@/components/icons'
import type { Task, TaskProgress, TaskSubProgress } from '@/types'

/* 第二份真值源：必须与 worker 的 `STEP_LABELS`（`worker/tasks/<skill>.py`）
 * **步数完全一致**。缺条目时 ProgressSteps 退化成单步 ['处理中']（见下方
 * `?? ['处理中']`），把整条流程隐藏。新增/改 skill 必须同步这里 +
 * worker/tests/test_skill_step_coverage.py 守这条不变量。 */
const SKILL_STEPS: Record<string, string[]> = {
  example_export: ['解析输入', '逐条处理', '生成表格'],
}

/* v2.6.0 — staleness 阈值 (秒). LLM-class skills 给更宽容的窗口因为单次调用耗时长. */
const SKILL_STALENESS_OVERRIDE: Record<string, [number, number]> = {
  // 单次调用特别慢的 skill 在这里放宽，避免被误报「卡住」。例：
  // my_llm_skill: [90, 180],
}
const DEFAULT_STALENESS: [number, number] = [30, 60]

function formatNum(n: number): string {
  return n.toLocaleString('en-US')
}

function formatDuration(seconds: number): string {
  if (seconds < 0) seconds = 0
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${m}:${String(s).padStart(2, '0')}`
}

interface StalenessProps {
  lastUpdate: string
  serverNow?: string
  thresholds: [number, number]
}

/* v2.6.0 — Render staleness indicator using server-provided clocks
   (worker.lastUpdate + api.serverNow) so Windows desktop clock skew doesn't
   flag healthy tasks or hide stuck ones. setInterval re-evaluates per second
   so the "等待 N 秒" counter ticks live. */
function StalenessIndicator({ lastUpdate, serverNow, thresholds }: StalenessProps) {
  const [nowMs, setNowMs] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])

  // serverNow + monotonic browser delta → effective "now" without trusting wall clock
  const baseDeltaMs = (() => {
    if (!serverNow) return 0
    return nowMs - new Date(serverNow).getTime()
  })()
  const lastUpdateMs = new Date(lastUpdate).getTime()
  const elapsedMs = nowMs - baseDeltaMs - lastUpdateMs
  const elapsedSec = Math.max(0, Math.round(elapsedMs / 1000))
  const [warnSec, errSec] = thresholds

  if (elapsedSec < warnSec) {
    return null  // healthy, don't clutter UI
  }

  const isCritical = elapsedSec >= errSec
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 4,
      padding: '2px 8px', borderRadius: 'var(--radius-xs)',
      fontSize: 11, fontWeight: 500,
      color: isCritical ? 'var(--text-subtle)' : 'var(--warning)',
      background: isCritical ? 'var(--surface-3)' : 'color-mix(in oklch, var(--warning) 12%, transparent)',
      border: `1px solid ${isCritical ? 'var(--border)' : 'var(--warning)'}`,
    }}>
      <Icon name={isCritical ? 'alert-triangle' : 'clock'} size={10} />
      {isCritical
        ? `静默 ${formatDuration(elapsedSec)}（可能卡死）`
        : `等待 ${elapsedSec}s`}
    </span>
  )
}

const SUBTASK_COLORS: Record<string, string> = {
  sales: 'var(--primary)',
  keepa: 'var(--info)',
}

function subTaskColor(name: string): string {
  return SUBTASK_COLORS[name] ?? 'var(--info)'
}

function subTaskAccent(status?: string): string {
  if (status === 'failed') return 'var(--danger)'
  if (status === 'completed') return 'var(--success)'
  return 'var(--info)'
}

interface DualProgressBarProps {
  subTasks: TaskSubProgress[]
}

/* 扇出型任务：每个子任务渲染一条进度条。
 * Lives inline so existing single-bar tasks render zero extra DOM. */
function DualProgressBar({ subTasks }: DualProgressBarProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 8 }}>
      {subTasks.map((sub) => {
        const total = sub.itemTotal || 0
        const done = sub.itemDone || 0
        const failed = sub.itemFailed ?? 0
        const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0
        const animated = sub.status === 'processing'
        const color = sub.status === 'failed'
          ? 'var(--danger)'
          : sub.status === 'completed'
            ? 'var(--success)'
            : subTaskColor(sub.name)
        return (
          <div key={sub.name}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 500 }}>
                <span style={{
                  width: 6, height: 6, borderRadius: '50%',
                  background: subTaskAccent(sub.status),
                }} />
                {sub.label ?? sub.name}
                <span style={{ color: 'var(--text-subtle)', fontWeight: 400 }}>· {sub.status ?? 'queued'}</span>
              </span>
              <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                {formatNum(done)}/{formatNum(total)}
                {failed > 0 && (
                  <span style={{ color: 'var(--danger)', marginLeft: 6 }}>· {formatNum(failed)} 失败</span>
                )}
                <span style={{ marginLeft: 8 }}>{pct}%</span>
              </span>
            </div>
            <Progress value={pct} max={100} animated={animated} color={color} height={5} />
          </div>
        )
      })}
    </div>
  )
}

const STAGE_LABELS: Record<string, string> = {
  preparing: '准备中',
  downloading: '并发下载中',
  merging: '合并产物',
  analyzing: '解析+打标',
  done: '完成',
}

type StepState = 'done' | 'running' | 'failed' | 'pending'

interface ProgressStepsProps {
  task: Task
}

/* 步数随参数变化的 skill 在这里推导步名。
 *
 * ⚠️ 必须**逐字镜像** worker 侧动态构造 `STEP_LABELS` 的逻辑 —— 静态列表会错位：
 * worker 的第 N 步会被错显成另一个名字（原项目实锤过）。
 *
 * 例：
 *   if (task.skill === 'my_skill') {
 *     const p = (task.inputParams ?? {}) as Record<string, unknown>
 *     const base = ['加载数据', '处理']
 *     if (p.extra_step) base.push('额外步骤')
 *     return [...base, '打包输出']
 *   }
 */
function dynamicStepNames(task: Task): string[] | null {
  void task
  return null
}

export function ProgressSteps({ task }: ProgressStepsProps) {
  const stepNames = dynamicStepNames(task) ?? SKILL_STEPS[task.skill] ?? ['处理中']
  const progress: TaskProgress | null = task.progress
  const total = progress?.total ?? stepNames.length
  const currentStep = progress?.step
    ?? (task.status === 'completed' ? total : task.status === 'failed' ? 1 : 0)
  const pct = progress?.percent
    ?? (task.status === 'completed' ? 100 : total > 0 ? Math.round((currentStep / total) * 100) : 0)
  const isProcessing = task.status === 'processing'
  const accent =
    task.status === 'failed' ? 'var(--danger)' :
    task.status === 'completed' ? 'var(--success)' :
    'var(--info)'

  /* 元素级实时计数（批量处理类 skill）。
   * Surfacing 'N/Total' alongside the % bar gives users the same instant feedback
   * they'd see in a Python `print` loop, which is the explicit ask. */
  const itemDone = progress?.itemDone
  const itemTotal = progress?.itemTotal
  const itemFailed = progress?.itemFailed ?? 0
  const itemLabel = progress?.itemLabel ?? '项'
  const showItemCounter = typeof itemDone === 'number' && typeof itemTotal === 'number' && itemTotal > 0

  /* 编排型 skill 会发 subTasks 描述每个
   * fan-out child's progress. When present, render a dual-bar block above the
   * step list so users see sales 30/100, keepa 28/100 simultaneously. */
  const subTasks = progress?.subTasks
  const showSubTasks = Array.isArray(subTasks) && subTasks.length > 0
  /* v2.2.3 — queued 状态也展示这个组件（提交即时反馈），用 stageLabel 占位
     "排队中" 让用户知道 worker 还没拾起，不是 UI 卡死。 */
  const stageLabel = progress?.stage ? STAGE_LABELS[progress.stage] ?? progress.stage
    : task.status === 'queued' ? '排队中…等待执行' : null

  /* v2.6.0 — schemaVersion=2 fields. ETA + staleness only render when worker
     emitted them (legacy tasks without these fields render unchanged).
     v2.6.44.9 — 给没用 ProgressReporter 的旧 skill 加一个 fallback ETA：
     基于 task.startedAt + 当前 step 线性外推。所有 skill 都能看到「剩余约 X」。 */
  const isV2 = progress?.schemaVersion === 2
  const backendEta = isV2 && typeof progress?.etaSeconds === 'number' && progress.etaSeconds > 0
    ? progress.etaSeconds : null
  // tick re-render: 每秒触发让 fallback ETA 跟着走（backend ETA 是写入 DB 后才更新，
  // fallback 是基于客户端时钟外推，需要按秒重算）
  const [etaNowMs, setEtaNowMs] = useState(() => Date.now())
  useEffect(() => {
    if (!isProcessing) return
    const id = setInterval(() => setEtaNowMs(Date.now()), 1000)
    return () => clearInterval(id)
  }, [isProcessing])
  const fallbackEta = (() => {
    if (backendEta != null) return null
    if (!isProcessing) return null
    if (etaNowMs == null) return null
    if (!task.startedAt || !progress?.step || !progress?.total) return null
    if (progress.step >= progress.total) return null
    const startedMs = new Date(task.startedAt).getTime()
    if (!Number.isFinite(startedMs)) return null
    const elapsedSec = (etaNowMs - startedMs) / 1000
    if (elapsedSec < 5) return null  // too early, unstable estimate
    /* 阶段加权外推：重活集中在少数步的 skill 不再按均匀
       step/total 外推；未登记权重的 skill 逐位回落 step/total（零回归）。 */
    const pct = stageProgressFraction(task.skill, progress.step, progress.total)
    if (pct <= 0 || pct >= 1) return null
    const remaining = Math.round(elapsedSec / pct - elapsedSec)
    return remaining > 0 && remaining < 86400 ? remaining : null  // cap 1d, 防离谱估值
  })()
  const etaSec = backendEta ?? fallbackEta
  const showEta = etaSec != null && isProcessing

  /* v2.10.2 — 第三层：历史先验 ETA（全局规则，所有 skill 适用）。queued 与
     processing 早期（worker 实时 ETA 和步进外推都还没有数据）的空窗期，用
     同 skill 历史完成任务预估：有处理量按「中位单位速率 × 本次处理量」，
     否则历史中位耗时。优先级 worker 实时 > 步进外推 > 历史先验——当前任务
     的实测数据永远好于历史。一次性获取（先验不随轮询变化），样本 <3 不显示。 */
  const wantPrior = task.status === 'queued' || isProcessing
  const { data: etaPriorData } = useSWR<{ etaPrior: EtaPrior | null; serverNow?: string }>(
    wantPrior ? `/api/tasks/${task.id}/eta` : null,
    authFetcher,
    { revalidateOnFocus: false, revalidateOnReconnect: false },
  )
  const etaPrior = etaPriorData?.etaPrior ?? null
  /* 一旦当前任务产生过自己的 ETA 信号（worker 实时/步进外推），先验退场且不再
     回归——否则最后一步 fallbackEta 归 null 时先验 pill 会以「已超历史预估」
     的姿态闪回，观感是 UI 来回横跳。state latch（React 编译器禁渲染期读写 ref）。 */
  const [hadOwnEta, setHadOwnEta] = useState(false)
  useEffect(() => {
    if (etaSec != null) setHadOwnEta(true)
  }, [etaSec])
  /* 服务端时钟锚定（与 StalenessIndicator 同一套补偿）：远端 Windows 客户端
     时钟偏移常见到分钟级，裸 Date.now() 对 startedAt 求 elapsed 会开局即负 */
  const priorDeltaMs = etaPriorData?.serverNow
    ? etaNowMs - new Date(etaPriorData.serverNow).getTime() : 0
  const showPrior = etaPrior != null && etaSec == null && wantPrior && !hadOwnEta
  const priorRemaining = (() => {
    if (!showPrior) return null
    if (task.status === 'queued' || !task.startedAt) return etaPrior!.seconds
    const elapsed = (etaNowMs - priorDeltaMs - new Date(task.startedAt).getTime()) / 1000
    if (!Number.isFinite(elapsed) || elapsed < 0) return etaPrior!.seconds
    return Math.round(etaPrior!.seconds - elapsed)
  })()
  const showStaleness = isV2 && progress?.lastUpdate && isProcessing
  const stalenessThresholds = SKILL_STALENESS_OVERRIDE[task.skill] ?? DEFAULT_STALENESS

  return (
    <Card padded>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, gap: 8, flexWrap: 'wrap' }}>
        <h3 style={{ fontSize: 14, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          执行进度
          {stageLabel && (
            <span style={{
              fontSize: 11, fontWeight: 500,
              padding: '2px 8px', borderRadius: 'var(--radius-xs)',
              color: 'var(--text-muted)', background: 'var(--surface-2)',
              border: '1px solid var(--border)',
            }}>
              {stageLabel}
            </span>
          )}
          {showStaleness && (
            <StalenessIndicator
              lastUpdate={progress!.lastUpdate!}
              serverNow={progress!.serverNow}
              thresholds={stalenessThresholds}
            />
          )}
        </h3>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {showEta && (
            <span style={{
              fontSize: 11, color: 'var(--text-muted)',
              padding: '2px 8px', borderRadius: 'var(--radius-xs)',
              background: 'var(--surface-2)',
              border: '1px solid var(--border)',
            }}>
              <Icon name="clock" size={10} style={{ marginRight: 4 }} />
              剩余约 {formatDuration(etaSec!)}
              {backendEta != null && typeof progress!.ratePerMin === 'number' && progress!.ratePerMin! > 0 && (
                <span style={{ marginLeft: 6, color: 'var(--text-subtle)' }}>· {formatNum(progress!.ratePerMin!)}/分</span>
              )}
              {backendEta == null && (
                <span style={{ marginLeft: 6, color: 'var(--text-subtle)' }} title="基于已用时间 / 已完成步骤线性外推，仅供参考">· 估</span>
              )}
            </span>
          )}
          {showPrior && (
            <span
              style={{
                fontSize: 11, color: 'var(--text-muted)',
                padding: '2px 8px', borderRadius: 'var(--radius-xs)',
                background: 'var(--surface-2)',
                border: '1px solid var(--border)',
              }}
              title={etaPrior!.method === 'per_unit'
                ? `基于近 ${etaPrior!.samples} 次同类任务的单位速率推算：${etaPrior!.secondsPerUnit}s/项 × ${etaPrior!.workload} 项`
                : `基于近 ${etaPrior!.samples} 次同类任务的中位耗时推算`}
            >
              <Icon name="clock" size={10} style={{ marginRight: 4 }} />
              {task.status === 'queued'
                ? `预计耗时 ~${formatDuration(etaPrior!.seconds)}`
                : priorRemaining != null && priorRemaining > 0
                  ? `预计还需 ~${formatDuration(priorRemaining)}`
                  : '已超历史预估'}
              <span style={{ marginLeft: 6, color: 'var(--text-subtle)' }}>· 近{etaPrior!.samples}次</span>
            </span>
          )}
          {showItemCounter && (
            <span className="mono" style={{ fontSize: 12, color: 'var(--text)', fontWeight: 600 }}>
              {formatNum(itemDone!)}/{formatNum(itemTotal!)} {itemLabel}
              {itemFailed > 0 && (
                <span style={{ color: 'var(--danger)', marginLeft: 6, fontWeight: 500 }}>
                  · {formatNum(itemFailed)} 失败
                </span>
              )}
            </span>
          )}
          <span className="mono" style={{ fontSize: 12, color: 'var(--text-muted)' }}>{pct}%</span>
        </span>
      </div>
      <Progress value={pct} max={100} animated={isProcessing} color={accent} height={6} />
      {showSubTasks && <DualProgressBar subTasks={subTasks!} />}

      {/* v2.6.44.10 — 顶部横向 mini stepper（视觉增强），用大圆点 + 连接线展示流程一览 */}
      {stepNames.length > 1 && (
        <div style={{
          marginTop: 16, display: 'flex', alignItems: 'center', gap: 0,
          padding: '4px 0',
        }}>
          {stepNames.map((name, i) => {
            const stepNum = i + 1
            const isDone = task.status === 'completed' || stepNum < currentStep
            const isRunning = isProcessing && stepNum === currentStep
            const isFailed = task.status === 'failed' && stepNum === currentStep
            const dotBg = isDone ? 'var(--success)'
              : isRunning ? 'var(--info)'
              : isFailed ? 'var(--danger)'
              : 'var(--surface-3)'
            return (
              <span key={i} style={{ display: 'flex', alignItems: 'center', flex: i < stepNames.length - 1 ? 1 : 0 }}>
                <span title={name} style={{
                  width: 22, height: 22, borderRadius: '50%',
                  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                  background: dotBg, color: '#fff',
                  fontSize: 11, fontWeight: 700,
                  flexShrink: 0,
                  boxShadow: isRunning ? '0 0 0 4px color-mix(in oklch, var(--info) 25%, transparent)' : 'none',
                  animation: isRunning ? 'mini-stepper-pulse 1.5s ease-in-out infinite' : undefined,
                  transition: 'all 200ms',
                }}>
                  {isDone ? '✓' : isFailed ? '✕' : stepNum}
                </span>
                {i < stepNames.length - 1 && (
                  <span style={{
                    flex: 1, height: 2,
                    background: stepNum < currentStep
                      ? 'var(--success)'
                      : 'var(--surface-3)',
                    transition: 'background 300ms',
                  }} />
                )}
              </span>
            )
          })}
          <style jsx>{`
            @keyframes mini-stepper-pulse {
              0%, 100% { transform: scale(1); }
              50% { transform: scale(1.12); }
            }
          `}</style>
        </div>
      )}

      <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 0 }}>
        {stepNames.map((name, i) => {
          const stepNum = i + 1
          let state: StepState
          if (task.status === 'completed') state = 'done'
          else if (stepNum < currentStep) state = 'done'
          else if (task.status === 'failed' && stepNum === currentStep) state = 'failed'
          else if (isProcessing && stepNum === currentStep) state = 'running'
          else state = 'pending'

          const dotBg =
            state === 'done' ? 'var(--success)' :
            state === 'running' ? 'var(--info)' :
            state === 'failed' ? 'var(--danger)' :
            'var(--surface-3)'
          const dotColor = state === 'pending' ? 'var(--text-subtle)' : '#fff'
          const labelColor =
            state === 'pending' ? 'var(--text-subtle)' :
            state === 'failed' ? 'var(--danger)' :
            state === 'running' ? 'var(--info)' :
            'var(--text)'
          const fontWeight = state === 'running' || state === 'failed' ? 500 : 400
          const isLast = i === stepNames.length - 1
          const connectorColor = stepNum < currentStep ? 'var(--success)' : 'var(--surface-3)'

          return (
            <div key={i} style={{ display: 'flex', alignItems: 'stretch', gap: 10, position: 'relative' }}>
              {/* 左侧：dot + 连接线 */}
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flexShrink: 0, width: 18 }}>
                <span style={{
                  width: 18, height: 18, borderRadius: '50%',
                  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                  background: dotBg, color: dotColor,
                  fontSize: 10, fontWeight: 600,
                  boxShadow: state === 'running' ? '0 0 0 3px color-mix(in oklch, var(--info) 20%, transparent)' : 'none',
                  transition: 'all 200ms',
                }}>
                  {state === 'done' ? <Icon name="check" size={10} strokeWidth={3} /> :
                   state === 'failed' ? <Icon name="x" size={10} strokeWidth={3} /> :
                   state === 'running' ? <Icon name="refresh" size={10} className="spin" /> :
                   stepNum}
                </span>
                {!isLast && (
                  <span style={{
                    flex: 1, width: 2, marginTop: 2, marginBottom: 2,
                    background: connectorColor,
                    minHeight: 8,
                    transition: 'background 300ms',
                  }} />
                )}
              </div>
              {/* 右侧：内容 */}
              <div style={{ flex: 1, minWidth: 0, padding: '0 0 10px' }}>
                <div style={{ fontSize: 13, color: labelColor, fontWeight }}>{name}</div>
                {(state === 'running' || state === 'failed') && progress?.detail && (
                  <div style={{
                    fontSize: 11.5, marginTop: 2,
                    color: state === 'failed' ? 'var(--danger)' : 'var(--text-muted)',
                  }}>
                    {progress.detail}
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </Card>
  )
}
