'use client'

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/icons'
import { authHeaders } from '@/lib/client'
import { optionColors } from '@/lib/option-style'
import type { SopLogStep } from '@/lib/sop-log-steps'

interface RunLogViewerProps {
  taskId: string
  /* When the surrounding task is still running, we open an SSE connection
     to tail the log live. When it's already terminal, just fetch once. */
  isLive: boolean
  /* SOP 分步过滤（2026-07-30 用户定稿）：传入该 skill 的日志步骤标记表
     （src/lib/sop-log-steps.ts）→ 工具条出现步骤 chips，点某步只看该步日志。 */
  logSteps?: SopLogStep[]
}

/* v2.2.0 — task run log viewer.
   Live mode: EventSource → SSE 'snapshot' / 'append' / 'eof' events.
   Static mode: GET /api/tasks/<id>/log → full text once.
   Auto-scroll sticks to bottom unless the user manually scrolls up. */
export function RunLogViewer({ taskId, isLive, logSteps }: RunLogViewerProps) {
  const [text, setText] = useState('')
  const [status, setStatus] = useState<'connecting' | 'live' | 'eof' | 'error' | 'static'>('connecting')
  const [autoScroll, setAutoScroll] = useState(true)
  const [filter, setFilter] = useState('')
  const [stepKey, setStepKey] = useState('all')
  const preRef = useRef<HTMLPreElement>(null)
  const userScrolledRef = useRef(false)

  /* Subscribe / fetch based on isLive */
  useEffect(() => {
    let cancelled = false
    if (!isLive) {
      // Static fetch
      ;(async () => {
        try {
          const res = await fetch(`/api/tasks/${taskId}/log`, { headers: authHeaders() })
          if (!res.ok) {
            setStatus('error')
            setText(res.status === 404 ? '日志文件尚未生成' : `加载日志失败 (${res.status})`)
            return
          }
          const body = await res.text()
          if (cancelled) return
          setText(body)
          setStatus('static')
        } catch (e) {
          if (!cancelled) {
            setStatus('error')
            setText(e instanceof Error ? e.message : '网络错误')
          }
        }
      })()
      return () => { cancelled = true }
    }

    // Live SSE
    const es = new EventSource(`/api/tasks/${taskId}/log/stream`, { withCredentials: true })
    es.addEventListener('snapshot', (ev) => {
      if (cancelled) return
      setText((ev as MessageEvent).data + '\n')
      setStatus('live')
    })
    es.addEventListener('append', (ev) => {
      if (cancelled) return
      setText((prev) => prev + (ev as MessageEvent).data + '\n')
    })
    es.addEventListener('eof', () => {
      if (cancelled) return
      setStatus('eof')
      es.close()
    })
    es.addEventListener('ping', () => { /* heartbeat — ignore */ })
    es.addEventListener('error', () => {
      if (cancelled) return
      setStatus('error')
      es.close()
    })
    return () => { cancelled = true; es.close() }
  }, [taskId, isLive])

  /* Track manual scroll — when user scrolls up, stop auto-scrolling so they
     can read history without the viewer yanking them back to the bottom. */
  function onScroll() {
    const el = preRef.current
    if (!el) return
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 8
    userScrolledRef.current = !atBottom
    setAutoScroll(atBottom)
  }

  useEffect(() => {
    if (!autoScroll) return
    const el = preRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [text, autoScroll])

  /* Sticky step bucketing: lines matching a step marker start that bucket;
     initial bootstrap lines stay visible under the 'all' filter. */
  const stepCounts = useMemo(() => {
    if (!logSteps?.length) return null
    const counts = new Map<string, number>()
    let cur = ''
    for (const line of text.split('\n')) {
      for (const s of logSteps) {
        if (s.res.some((re) => re.test(line))) { cur = s.key; break }
      }
      if (cur) counts.set(cur, (counts.get(cur) ?? 0) + 1)
    }
    return counts
  }, [text, logSteps])

  const stepFiltered = useMemo(() => {
    if (!logSteps?.length || stepKey === 'all') return text
    const out: string[] = []
    let cur = ''
    for (const line of text.split('\n')) {
      for (const s of logSteps) {
        if (s.res.some((re) => re.test(line))) { cur = s.key; break }
      }
      if (cur === stepKey) out.push(line)
    }
    return out.join('\n')
  }, [text, logSteps, stepKey])

  /* Per-line filter — case-insensitive substring match. */
  const visible = filter
    ? stepFiltered.split('\n').filter(l => l.toLowerCase().includes(filter.toLowerCase())).join('\n')
    : stepFiltered

  const stepChip = (selected: boolean): CSSProperties => ({
    ...optionColors(selected, false),
    display: 'inline-flex', alignItems: 'center', gap: 4,
    height: 24, padding: '0 10px', fontSize: 11, fontWeight: selected ? 600 : 500,
    borderRadius: 999, cursor: 'pointer', whiteSpace: 'nowrap', userSelect: 'none',
  })

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {logSteps && logSteps.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <button type="button" style={stepChip(stepKey === 'all')} onClick={() => setStepKey('all')}>全部</button>
          {logSteps.map((s) => {
            const n = stepCounts?.get(s.key) ?? 0
            return (
              <button key={s.key} type="button" style={{ ...stepChip(stepKey === s.key), opacity: n ? 1 : 0.45 }}
                title={n ? `${n} 行` : '该步暂无日志'} onClick={() => setStepKey(s.key)}>
                {s.label}{n ? <span className="mono" style={{ fontSize: 10 }}>{n}</span> : null}
              </button>
            )
          })}
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <StatusPill status={status} />
        <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
          {text.length === 0 ? '0 字节' : `${text.split('\n').length - 1} 行 · ${(text.length / 1024).toFixed(1)} KB`}
        </span>
        <input
          type="text"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="过滤关键字..."
          style={{
            flex: 1, minWidth: 160,
            padding: '4px 8px', fontSize: 12,
            border: '1px solid var(--border-strong)',
            borderRadius: 'var(--radius-sm)',
            background: 'var(--surface)',
            color: 'var(--text)',
          }}
        />
        <Button
          size="sm"
          variant="ghost"
          icon="download"
          onClick={() => {
            const blob = new Blob([text], { type: 'text/plain' })
            const a = document.createElement('a')
            a.href = URL.createObjectURL(blob)
            a.download = `task_${taskId}_run.log`
            a.click()
            URL.revokeObjectURL(a.href)
          }}
        >
          下载
        </Button>
        {!autoScroll && (
          <Button
            size="sm"
            variant="ghost"
            icon="arrow-down"
            onClick={() => {
              setAutoScroll(true)
              const el = preRef.current
              if (el) el.scrollTop = el.scrollHeight
            }}
          >
            回到底部
          </Button>
        )}
      </div>
      <pre
        ref={preRef}
        onScroll={onScroll}
        className="mono"
        style={{
          background: 'oklch(0.16 0.02 260)',
          color: 'oklch(0.92 0.01 260)',
          padding: 12,
          borderRadius: 'var(--radius-sm)',
          border: '1px solid var(--border)',
          fontSize: 11.5,
          lineHeight: 1.55,
          maxHeight: 520,
          minHeight: 200,
          overflow: 'auto',
          margin: 0,
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-all',
        }}
      >
        {visible || (
          <span style={{ color: 'oklch(0.55 0.02 260)' }}>
            {status === 'connecting' ? '正在连接日志流…' : '暂无日志内容'}
          </span>
        )}
      </pre>
    </div>
  )
}

function StatusPill({ status }: { status: 'connecting' | 'live' | 'eof' | 'error' | 'static' }) {
  const cfg = {
    connecting: { color: 'var(--text-muted)', bg: 'var(--surface-3)', label: '连接中', dot: true, pulse: true },
    live:       { color: 'var(--success)',    bg: 'var(--success-soft)', label: '实时', dot: true, pulse: true },
    eof:        { color: 'var(--text-muted)', bg: 'var(--surface-3)', label: '已结束', dot: false, pulse: false },
    error:      { color: 'var(--danger)',     bg: 'var(--danger-soft)', label: '连接异常', dot: true, pulse: false },
    static:     { color: 'var(--text-muted)', bg: 'var(--surface-3)', label: '历史日志', dot: false, pulse: false },
  }[status]
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 5,
      padding: '3px 8px',
      fontSize: 11, fontWeight: 600,
      color: cfg.color, background: cfg.bg,
      border: `1px solid color-mix(in oklch, ${cfg.color} 30%, transparent)`,
      borderRadius: 999,
    }}>
      {cfg.dot && (
        <span
          className={cfg.pulse ? 'pulse-dot' : ''}
          style={{ width: 6, height: 6, borderRadius: '50%', background: cfg.color }}
        />
      )}
      {cfg.label}
      {status === 'eof' && <Icon name="check" size={11} />}
    </span>
  )
}
