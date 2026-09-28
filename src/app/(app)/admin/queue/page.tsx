'use client'

import { useMemo } from 'react'
import Link from 'next/link'
import useSWR from 'swr'
import { useTaskStream } from '@/components/task/use-task-stream'
import { Card, PageHeader } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Progress, KpiTile, Sparkline } from '@/components/ui/data-viz'
import { EmptyState } from '@/components/ui/feedback'
import { authFetcher } from '@/lib/client'
import type { Task } from '@/types'

/* ---------- API types ---------- */

interface Worker {
  id: string
  kind: 'python' | 'codex_cli' | 'claude_code'
  host: string
  cpu: number
  mem: number
  running: number
  capacity: number
  status: string
}

interface QueueResponse {
  workers: Worker[]
  activeTasks: Task[]
  queuedCount: number
  completedToday: number
  failedToday: number
}

/* ---------- badge maps ---------- */

const WORKER_KIND_BADGE: Record<Worker['kind'], { color: 'info' | 'teal' | 'primary'; label: string }> = {
  python: { color: 'info', label: 'Python' },
  codex_cli: { color: 'teal', label: 'Codex' },
  claude_code: { color: 'primary', label: 'Claude' },
}

const STATUS_BADGE: Record<string, { color: 'info' | 'success' | 'warning' | 'danger'; label: string }> = {
  running: { color: 'info', label: '运行中' },
  idle: { color: 'success', label: '空闲' },
  busy: { color: 'warning', label: '繁忙' },
  error: { color: 'danger', label: '错误' },
}

/* ---------- page ---------- */

export default function QueuePage() {
  /* v2.6.1 smart poll + v2.6.8 SSE 接入。SSE 推任务变化 → mutate('/api/admin/queue')。 */
  const queueKey = '/api/admin/queue'
  const { data, isLoading } = useSWR<QueueResponse>(queueKey, authFetcher, {
    refreshInterval: (latest) => {
      const active = (latest?.activeTasks?.length ?? 0) > 0 || (latest?.queuedCount ?? 0) > 0
      return active ? 2_000 : 30_000
    },
    dedupingInterval: 500,
  })
  useTaskStream({ mutateKeys: [queueKey], mutateDebounceMs: 1_500 })

  const workers = data?.workers ?? []
  const activeTasks = data?.activeTasks ?? []
  const queuedCount = data?.queuedCount ?? 0
  const completedToday = data?.completedToday ?? 0
  const failedToday = data?.failedToday ?? 0

  const activeWorkers = useMemo(() => workers.filter(w => w.status !== 'idle').length, [workers])
  const runningTasks = useMemo(() => workers.reduce((s, w) => s + w.running, 0), [workers])

  /* placeholder sparkline data for 24h throughput */
  const throughputData = useMemo(() => {
    const arr: number[] = []
    for (let i = 0; i < 24; i++) arr.push(Math.floor(Math.random() * 40) + 10)
    return arr
  }, [])

  if (isLoading) return <EmptyState icon="cpu" title="加载中..." />

  return (
    <div>
      <PageHeader
        title="任务队列"
        subtitle="实时监控执行节点负载、队列堆积与 LLM 配额"
        actions={
          <>
            <Button variant="secondary" icon="pause" disabled>暂停队列</Button>
            <Button variant="secondary" icon="refresh" disabled>重启执行</Button>
          </>
        }
      />

      {/* KPI tiles */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10, marginBottom: 16 }}>
        <KpiTile label="活跃执行节点" value={activeWorkers} unit={`/${workers.length}`} icon="cpu" accent="primary" />
        <KpiTile label="正在执行" value={runningTasks} icon="zap" accent="info" />
        <KpiTile label="排队中" value={queuedCount} icon="clock" accent="warning" />
        <KpiTile label="今日完成" value={completedToday} icon="check-circle" accent="success" />
      </div>

      {/* two-column layout */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 320px', gap: 16 }}>
        {/* LEFT: Worker table */}
        <Card padded={false}>
          <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--border)' }}>
            <h3 style={{ fontSize: 14, fontWeight: 600 }}>执行节点</h3>
          </div>
          {workers.length === 0 ? (
            <EmptyState icon="server" title="暂无执行节点" />
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ background: 'var(--surface-2)' }}>
                  <Th style={{ paddingLeft: 18 }}>节点</Th>
                  <Th>类型</Th>
                  <Th>负载</Th>
                  <Th>当前任务</Th>
                  <Th>CPU</Th>
                  <Th>内存</Th>
                  <Th>状态</Th>
                </tr>
              </thead>
              <tbody>
                {workers.map(w => {
                  const kindCfg = WORKER_KIND_BADGE[w.kind] ?? { color: 'info' as const, label: w.kind }
                  const statusCfg = STATUS_BADGE[w.status] ?? { color: 'neutral' as const, label: w.status }
                  /* find a task running on this worker (match by id prefix heuristic or first active) */
                  const currentTask = activeTasks.find(t => t.status === 'processing')

                  return (
                    <tr key={w.id} style={{ borderTop: '1px solid var(--border-subtle)' }}>
                      <Td style={{ paddingLeft: 18 }}>
                        <div style={{ fontSize: 13, fontWeight: 500 }} className="mono">{w.id}</div>
                        <div style={{ fontSize: 10.5, color: 'var(--text-subtle)' }}>{w.host}</div>
                      </Td>
                      <Td>
                        <Badge color={kindCfg.color} size="sm">{kindCfg.label}</Badge>
                      </Td>
                      <Td style={{ width: 140 }}>
                        <Progress
                          value={w.running}
                          max={w.capacity}
                          color={w.running >= w.capacity ? 'var(--warning)' : 'var(--info)'}
                          height={5}
                        />
                        <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4, display: 'inline-block' }}>
                          {w.running}/{w.capacity}
                        </span>
                      </Td>
                      <Td>
                        {currentTask ? (
                          <Link href={`/tasks/${currentTask.id}`} className="mono" style={{ fontSize: 11.5, color: 'var(--primary)' }}>
                            {currentTask.id}
                          </Link>
                        ) : (
                          <span style={{ color: 'var(--text-subtle)' }}>--</span>
                        )}
                      </Td>
                      <Td>
                        <span className="mono" style={{ fontSize: 12 }}>{w.cpu}%</span>
                      </Td>
                      <Td>
                        <span className="mono" style={{ fontSize: 12 }}>{w.mem}%</span>
                      </Td>
                      <Td>
                        <Badge color={statusCfg.color} size="sm" dot>{statusCfg.label}</Badge>
                      </Td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </Card>

        {/* RIGHT: sidebar */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* LLM quota placeholder */}
          <Card padded>
            <h4 style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 12 }}>
              LLM 配额（本月）
            </h4>
            {[
              { name: 'OpenAI Codex', used: 4_280_000, total: 8_000_000, color: 'var(--accent-teal)' },
              { name: 'Claude Sonnet 4.5', used: 6_720_000, total: 10_000_000, color: 'var(--primary)' },
              { name: 'OpenAI GPT-4', used: 1_240_000, total: 5_000_000, color: 'var(--info)' },
            ].map(q => (
              <div key={q.name} style={{ marginBottom: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                  <span>{q.name}</span>
                  <span className="mono" style={{ color: 'var(--text-muted)' }}>
                    {(q.used / 1e6).toFixed(2)}M / {(q.total / 1e6).toFixed(0)}M
                  </span>
                </div>
                <Progress value={q.used} max={q.total} color={q.color} height={5} />
              </div>
            ))}
          </Card>

          {/* 24h throughput */}
          <Card padded>
            <h4 style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 12 }}>
              近 24 小时吞吐
            </h4>
            <div className="mono" style={{ fontSize: 22, fontWeight: 600 }}>{completedToday + failedToday}</div>
            <div style={{ fontSize: 11, color: 'var(--text-subtle)', marginBottom: 8 }}>已完成任务</div>
            <Sparkline data={throughputData} width={260} height={50} color="var(--primary)" strokeWidth={2} />
          </Card>
        </div>
      </div>
    </div>
  )
}

/* ---------- table helpers ---------- */

function Th({ children, style }: { children?: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <th style={{
      fontSize: 11, fontWeight: 600,
      color: 'var(--text-muted)',
      textTransform: 'uppercase', letterSpacing: '0.04em',
      textAlign: 'left',
      padding: '10px 12px',
      ...style,
    }}>{children}</th>
  )
}

function Td({ children, style }: { children?: React.ReactNode; style?: React.CSSProperties }) {
  return <td style={{ padding: '12px', verticalAlign: 'middle', ...style }}>{children}</td>
}
