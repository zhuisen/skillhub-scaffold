'use client'

import { useEffect, useRef } from 'react'

/* SOP 工作区草稿持久化（用户定稿 2026-07-10）：向导表单内容 + 进行中的任务 id 落 localStorage，
   刷新/关页再开不丢——与 skill 页 `skill-form-<name>` 同范式（那边只存 formOverrides，这边存整个
   wizard state）。浅合并进 fallback：新增字段有默认值、旧草稿多余键被忽略（schema 演进安全）。 */

export function loadSopDraft<T extends object>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    const saved = JSON.parse(raw) as Partial<T>
    return { ...fallback, ...saved }
  } catch {
    /* localStorage 不可用（隐私模式）/ 草稿损坏 → 回退默认，不阻塞页面 */
    return fallback
  }
}

export function useSopDraftPersist(key: string, value: object): void {
  /* 2026-08-06 性能第三批：写盘防抖 300ms。此前每次 setS 同步 JSON.stringify(整个
     wizard state) + localStorage.setItem，点击/输入风暴时是主线程的隐形税。trailing
     写 + 卸载/隐藏页 flush，草稿语义不变（最多晚 300ms；关页走 pagehide 兜底）。
     ★key 必须是模块常量（当前 3 个调用点均是）——运行时换 key 会让旧 key 的卸载
     flush 写入新 key 的值（cross-review #6 指出的通用件陷阱，暂以约定守住）。 */
  const latestRef = useRef(value)
  const dirtyRef = useRef(false)
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    // cross-review #6：ref 赋值必须在 effect 内（render 期写 ref 在并发渲染下可读到
    // 未 commit 的快照，且 react-hooks/refs 报 error）
    latestRef.current = value
    dirtyRef.current = true
    if (timerRef.current != null) window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      try {
        localStorage.setItem(key, JSON.stringify(latestRef.current))
        dirtyRef.current = false
      } catch {
        /* 私有模式等 localStorage 写失败：静默——持久化是增强，不是功能前提 */
      }
    }, 300)
  }, [key, value])

  useEffect(() => {
    const flush = () => {
      if (timerRef.current != null) { window.clearTimeout(timerRef.current); timerRef.current = null }
      if (!dirtyRef.current) return  // 无脏数据不写——防旧组件卸载用陈旧快照覆盖（跨标签页/来回切换）
      try {
        localStorage.setItem(key, JSON.stringify(latestRef.current))
        dirtyRef.current = false
      } catch {
        /* 同上 */
      }
    }
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      flush()  // 组件卸载（路由切走）也落一次
    }
  }, [key])
}

export function clearSopDraft(key: string): void {
  try {
    localStorage.removeItem(key)
  } catch {
    /* 同上 */
  }
}
