'use client'

import { useLayoutEffect, type RefObject } from 'react'

export const GROW_LINE = 18
export const GROW_PAD_Y = 7
const BORDER_Y = 2

export interface AutoGrow { maxRows: number; minRows?: number }

export function growHeight(scrollHeight: number, g: AutoGrow): { height: number; scroll: boolean } {
  const rows = (n: number): number => GROW_PAD_Y * 2 + GROW_LINE * n + BORDER_Y
  const min = rows(Math.max(1, g.minRows ?? 1))
  const max = rows(Math.max(g.maxRows, g.minRows ?? 1))
  const need = scrollHeight + BORDER_Y
  return { height: Math.min(Math.max(need, min), max), scroll: need > max }
}

export function useAutoGrow(ref: RefObject<HTMLTextAreaElement | null>, value: string | undefined, g: AutoGrow | undefined): void {
  const maxRows = g?.maxRows
  const minRows = g?.minRows
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !maxRows) return
    const rows = (n: number): number => GROW_PAD_Y * 2 + GROW_LINE * n + BORDER_Y
    const min = rows(Math.max(1, minRows ?? 1))
    const max = rows(Math.max(maxRows, minRows ?? 1))
    if (typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('field-sizing', 'content')) {
      el.style.setProperty('field-sizing', 'content')
      el.style.minHeight = `${min}px`
      el.style.maxHeight = `${max}px`
      el.style.height = 'auto'
      el.style.overflowY = 'auto'
      return
    }
    el.style.height = 'auto'
    const r = growHeight(el.scrollHeight, { maxRows, minRows })
    el.style.height = `${r.height}px`
    el.style.overflowY = r.scroll ? 'auto' : 'hidden'
  }, [ref, value, maxRows, minRows])
}
