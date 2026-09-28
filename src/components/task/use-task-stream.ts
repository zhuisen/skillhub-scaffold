'use client'
/* v2.6.7 — useTaskStream hook
 *
 * Maintains a single EventSource connection to /api/tasks/stream (per-user
 * channel) and triggers SWR `mutate()` on the relevant task keys when the
 * worker pushes an update. SWR refetches from PG, so DB stays the single
 * source of truth.
 *
 * Fallback strategy (per gemini review):
 *  - 3 reconnect failures within 60s → permanently downgrade to SWR poll
 *    (caller sees `connected=false` and starts its own refreshInterval)
 *  - Connection healthy → caller can reduce/disable polling
 *
 * Caller's SWR keys to mutate:
 *  - When event.taskId matches the page's taskId → mutate that task's key
 *  - List pages → mutate the list endpoint key (with debounce to coalesce
 *    burst of events during a 100-ASIN run)
 */
import { useEffect, useRef, useState } from 'react'
import { mutate as globalMutate } from 'swr'

const SSE_URL = '/api/tasks/stream'
const MAX_RECONNECT = 3
const RECONNECT_WINDOW_MS = 60_000

export interface TaskStreamEvent {
  taskId: string
  kind: string  // 'progress' | 'status.completed' | 'status.failed' | ...
  ts: string
}

export interface UseTaskStreamOptions {
  /** Called for every incoming event. Use this to debounce mutate() calls
   *  on list pages. Detail pages can leave it undefined. */
  onEvent?: (e: TaskStreamEvent) => void
  /** v2.13.12 性能第二批④ — mutate 防抖窗口（毫秒）。progress 事件最高 200ms 一发
   *  （worker tick throttle），逐事件 mutate 比轮询更重（codex 评审）。语义 =
   *  leading + trailing：窗口首个事件立即 mutate（及时性），窗口内后续合并为
   *  尾部一次。0 = 原行为。 */
  mutateDebounceMs?: number
  /** Set to false to disable SSE (caller wants pure SWR poll). */
  enabled?: boolean
  /** SWR keys to revalidate on every event. Detail page passes its own key. */
  mutateKeys?: string[]
  /** v2.6.14 — Filter which events should trigger mutateKeys. Detail page
   *  uses this to skip unrelated tasks (per-user channel may contain events
   *  for all tasks the user owns; detail page only cares about one). Return
   *  false to suppress mutate(); onEvent always fires regardless. */
  shouldMutate?: (e: TaskStreamEvent) => boolean
}

export interface TaskStreamState {
  connected: boolean
  /** True after MAX_RECONNECT failures — UI should show "走轮询模式" hint. */
  permanentlyDowngraded: boolean
}

/* 性能第二批④ — 详情 key 的事件驱动 mutator（配 useTaskStream 的 onEvent 用）。
 * globalMutate 按 key 命中任意深度子组件的订阅者（SWR 全局缓存），SOP 向导页顶层挂一次
 * 即可覆盖页内所有 `/api/tasks/<id>` 详情订阅（含子组件的核心词/趋势/activeTask），零 props 下钻。
 * 口径：`status.*`（状态迁移，低频关键）直通立即刷；`progress`（worker tick，最高 200ms 一发）
 * 按 taskId 节流——trailing 丢失无妨，终态一定有 status.* 兜底 + 详情自身保留低频轮询。 */
export function createTaskEventMutator(progressThrottleMs = 2_500): (e: TaskStreamEvent) => void {
  const lastByTask = new Map<string, number>()
  return (e: TaskStreamEvent) => {
    const now = Date.now()
    if (!e.kind.startsWith('status.') && now - (lastByTask.get(e.taskId) ?? 0) < progressThrottleMs) return
    lastByTask.set(e.taskId, now)
    globalMutate(`/api/tasks/${e.taskId}`)
  }
}

export function useTaskStream(options: UseTaskStreamOptions = {}): TaskStreamState {
  const { onEvent, enabled = true, mutateKeys = [], shouldMutate, mutateDebounceMs = 0 } = options
  const [connected, setConnected] = useState(false)
  const [permanentlyDowngraded, setDowngraded] = useState(false)

  const eventSourceRef = useRef<EventSource | null>(null)
  const reconnectAttemptsRef = useRef<number[]>([])

  /* v2.6.13 — caller 通常传 `[taskKey]` / 内联箭头函数，每渲染新引用；不能进
   * useEffect deps，否则 EventSource 每渲染重建 → error 累加触发永久降级。
   * 用 ref 持有最新值，useEffect 只依赖 enabled / permanentlyDowngraded。*/
  const onEventRef = useRef(onEvent)
  const mutateDebounceRef = useRef(mutateDebounceMs)
  const lastMutateRef = useRef(0)
  const trailingTimerRef = useRef<number | null>(null)
  const mutateKeysRef = useRef(mutateKeys)
  const shouldMutateRef = useRef(shouldMutate)
  useEffect(() => {
    onEventRef.current = onEvent
    mutateKeysRef.current = mutateKeys
    shouldMutateRef.current = shouldMutate
    mutateDebounceRef.current = mutateDebounceMs
  })

  useEffect(() => {
    if (!enabled || permanentlyDowngraded) return

    const es = new EventSource(SSE_URL, { withCredentials: false })
    eventSourceRef.current = es

    es.addEventListener('connected', () => {
      setConnected(true)
    })
    es.addEventListener('task.update', (evt) => {
      try {
        const data = JSON.parse((evt as MessageEvent<string>).data) as TaskStreamEvent
        onEventRef.current?.(data)
        // v2.6.14 — caller 可通过 shouldMutate 过滤不相关任务，避免详情页因
        // 同用户其它任务事件触发当前 task 的无效 refetch。
        const filter = shouldMutateRef.current
        if (!filter || filter(data)) {
          const keys = [...mutateKeysRef.current]  // 事件时刻快照，防 trailing 时 keys 已漂移
          const fire = () => keys.forEach(key => { globalMutate(key) })
          const win = mutateDebounceRef.current
          // status.*（终态迁移，低频关键）直通不防抖——评审：terminal 不该等 trailing 窗口
          if (win <= 0 || data.kind.startsWith('status.')) { fire(); return }
          const now = Date.now()
          if (now - lastMutateRef.current >= win) {
            lastMutateRef.current = now
            fire()                                   // leading：窗口首事件立即刷
          } else if (trailingTimerRef.current == null) {
            trailingTimerRef.current = window.setTimeout(() => {
              trailingTimerRef.current = null
              lastMutateRef.current = Date.now()
              fire()                                 // trailing：窗口内 burst 合并一次
            }, win - (now - lastMutateRef.current))
          }
        }
      } catch {
        // bad JSON — ignore
      }
    })
    es.addEventListener('error', () => {
      setConnected(false)
      // Track recent failures within rolling 60s window
      const now = Date.now()
      reconnectAttemptsRef.current = [
        ...reconnectAttemptsRef.current.filter(t => now - t < RECONNECT_WINDOW_MS),
        now,
      ]
      if (reconnectAttemptsRef.current.length >= MAX_RECONNECT) {
        // Browser will auto-retry forever; we ask it to stop and switch to poll.
        es.close()
        setDowngraded(true)
      }
      // EventSource auto-reconnects on transient errors otherwise (built-in).
    })

    return () => {
      es.close()
      eventSourceRef.current = null
      if (trailingTimerRef.current != null) {
        window.clearTimeout(trailingTimerRef.current)
        trailingTimerRef.current = null
      }
      // v2.6.13 — 不重置 setConnected(false)：unmount 时无所谓；strict-mode 双
      // 调用 / mutate 触发的 re-run 已经不会发生（deps 收紧）。但保险起见仍清零，
      // 避免 stale connected:true 让 SWR 误用 5s poll。
      setConnected(false)
    }
  }, [enabled, permanentlyDowngraded])

  return { connected, permanentlyDowngraded }
}
