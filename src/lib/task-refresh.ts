/* 任务列表 SWR 轮询节奏 —— 单一来源（2026-08-05 用户定稿：任务版块必须动态更新，
 * 不能整页刷新才看到进展）。
 *
 * 范式与 /tasks 列表页一致：列表里有活跃任务（queued/processing）→ 快轮询；
 * 空闲 → 慢轮询兜底（新任务出现 / 他人提交也能自动进列表，不需要刷新页面）。
 * SOP 向导的历史 tab / 运行页任务列表统一走这里，别各写一份间隔。
 */

interface HasStatus { status: string }

const ACTIVE = new Set(['queued', 'processing'])

export function taskListRefreshInterval<T>(
  fastMs = 3_000,
  idleMs = 30_000,
): (latest: T | undefined) => number {
  return (latest: T | undefined) => {
    const list: HasStatus[] = Array.isArray(latest)
      ? (latest as unknown as HasStatus[])
      : ((latest as { tasks?: HasStatus[] } | undefined)?.tasks ?? [])
    return list.some((t) => ACTIVE.has(t.status)) ? fastMs : idleMs
  }
}

/** 默认档共享实例：SWR options 每次渲染换新函数会重置轮询定时器，统一用这一个引用。 */
export const taskListRefresh = taskListRefreshInterval()

/** SSE 在线时的兜底档（性能第二批④）：事件推送负责及时性，轮询放宽为兜底
 *  （15s active / 60s idle）；SSE 断线/降级则回退 taskListRefresh（3s/30s）。 */
export const taskListRefreshSlow = taskListRefreshInterval(15_000, 60_000)

export function streamAwareRefresh(connected: boolean) {
  return connected ? taskListRefreshSlow : taskListRefresh
}
