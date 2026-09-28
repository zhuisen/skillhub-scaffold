'use client'

/**
 * Pagination — Ant-Design 风格分页组件。
 *
 * Layout（matches 客户给的图）:
 *   共 N 条  <  1 2 3 4 5 6 ... 12  >  [20条/页 ▾]  前往 [_] 页
 *
 * 设计:
 * - 页码窗口：当前页 ±2 + 首末页 + ellipsis 折叠（Ant 默认行为）
 * - pageSize 选项：20 / 50 / 100 / 200
 * - 切 pageSize 自动跳回第 1 页（避免 offset 超出 total 触发 0 行返回）
 * - 跳页 input：按 Enter 提交 + 失焦提交，输入越界 clamp 到 [1, totalPages]
 */
import { useState, useMemo, type KeyboardEvent, type FormEvent } from 'react'
import { Icon } from '@/components/icons'

interface PaginationProps {
  total: number
  page: number          // 1-indexed
  pageSize: number
  onPageChange: (next: number) => void
  onPageSizeChange: (next: number) => void
  pageSizeOptions?: number[]
}

export function Pagination({
  total,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [20, 50, 100, 200],
}: PaginationProps) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const clampedPage = Math.min(Math.max(1, page), totalPages)
  const [jumpValue, setJumpValue] = useState('')
  const [sizeOpen, setSizeOpen] = useState(false)

  /* 页码窗口：[1, ..., page-2, page-1, page, page+1, page+2, ..., totalPages]
     当 page 靠近边界时窗口收紧。 */
  const pageItems = useMemo<(number | 'left-ellipsis' | 'right-ellipsis')[]>(() => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1)
    }
    const items: (number | 'left-ellipsis' | 'right-ellipsis')[] = []
    items.push(1)
    const windowStart = Math.max(2, clampedPage - 2)
    const windowEnd = Math.min(totalPages - 1, clampedPage + 2)
    if (windowStart > 2) items.push('left-ellipsis')
    for (let i = windowStart; i <= windowEnd; i += 1) items.push(i)
    if (windowEnd < totalPages - 1) items.push('right-ellipsis')
    items.push(totalPages)
    return items
  }, [totalPages, clampedPage])

  const handleJumpSubmit = (raw: string) => {
    const n = parseInt(raw, 10)
    if (!Number.isFinite(n)) {
      setJumpValue('')
      return
    }
    const next = Math.min(Math.max(1, n), totalPages)
    onPageChange(next)
    setJumpValue('')
  }

  const handleJumpKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      handleJumpSubmit(jumpValue)
    }
  }

  const handleJumpBlur = (e: FormEvent<HTMLInputElement>) => {
    handleJumpSubmit((e.target as HTMLInputElement).value)
  }

  return (
    <div style={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      gap: 12,
      padding: '12px 18px',
      fontSize: 13,
      color: 'var(--text)',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
        <span style={{ color: 'var(--text-muted)' }}>共 {total} 条</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {/* prev */}
          <PageBtn
            disabled={clampedPage <= 1}
            onClick={() => onPageChange(clampedPage - 1)}
            ariaLabel="上一页"
          >
            <Icon name="chevron-left" size={14} />
          </PageBtn>

          {/* page numbers */}
          {pageItems.map((it, i) => {
            if (it === 'left-ellipsis' || it === 'right-ellipsis') {
              return (
                <span
                  key={`${it}-${i}`}
                  style={{
                    width: 32, height: 32,
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                    color: 'var(--text-subtle)',
                  }}
                >
                  •••
                </span>
              )
            }
            const isActive = it === clampedPage
            return (
              <PageBtn
                key={it}
                active={isActive}
                onClick={() => onPageChange(it)}
                ariaLabel={`第 ${it} 页`}
              >
                {it}
              </PageBtn>
            )
          })}

          {/* next */}
          <PageBtn
            disabled={clampedPage >= totalPages}
            onClick={() => onPageChange(clampedPage + 1)}
            ariaLabel="下一页"
          >
            <Icon name="chevron-right" size={14} />
          </PageBtn>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        {/* page size selector */}
        <div style={{ position: 'relative' }}>
          <button
            type="button"
            onClick={() => setSizeOpen(o => !o)}
            onBlur={() => setTimeout(() => setSizeOpen(false), 150)}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 4,
              height: 32, padding: '0 10px',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--surface)',
              color: 'var(--text)',
              fontSize: 13, cursor: 'pointer',
            }}
          >
            {pageSize}条/页
            <Icon name="chevron-down" size={12} />
          </button>
          {sizeOpen && (
            <div
              style={{
                position: 'absolute',
                bottom: 'calc(100% + 4px)',
                left: 0,
                minWidth: 100,
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--surface)',
                boxShadow: 'var(--shadow-md)',
                padding: 4,
                zIndex: 10,
              }}
              onMouseDown={(e) => e.preventDefault()} // 防 blur 抢先关闭
            >
              {pageSizeOptions.map(sz => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => {
                    onPageSizeChange(sz)
                    setSizeOpen(false)
                  }}
                  style={{
                    display: 'block', width: '100%',
                    padding: '6px 12px',
                    textAlign: 'left',
                    fontSize: 13,
                    color: sz === pageSize ? 'var(--primary)' : 'var(--text)',
                    background: sz === pageSize ? 'var(--primary-soft)' : 'transparent',
                    fontWeight: sz === pageSize ? 600 : 400,
                    border: 'none',
                    cursor: 'pointer',
                    borderRadius: 'var(--radius-xs)',
                  }}
                  onMouseEnter={(e) => {
                    if (sz !== pageSize) e.currentTarget.style.background = 'var(--surface-3)'
                  }}
                  onMouseLeave={(e) => {
                    if (sz !== pageSize) e.currentTarget.style.background = 'transparent'
                  }}
                >
                  {sz}条/页
                </button>
              ))}
            </div>
          )}
        </div>

        {/* jump to page */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, color: 'var(--text-muted)' }}>
          <span>前往</span>
          <input
            type="number"
            min={1}
            max={totalPages}
            value={jumpValue}
            onChange={(e) => setJumpValue(e.target.value)}
            onKeyDown={handleJumpKey}
            onBlur={handleJumpBlur}
            style={{
              width: 50, height: 32,
              padding: '0 8px',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--surface)',
              color: 'var(--text)',
              fontSize: 13,
              textAlign: 'center',
            }}
          />
          <span>页</span>
        </div>
      </div>
    </div>
  )
}

interface PageBtnProps {
  children: React.ReactNode
  onClick: () => void
  active?: boolean
  disabled?: boolean
  ariaLabel?: string
}

function PageBtn({ children, onClick, active, disabled, ariaLabel }: PageBtnProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-current={active ? 'page' : undefined}
      style={{
        minWidth: 32, height: 32,
        padding: '0 8px',
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        border: `1px solid ${active ? 'var(--primary)' : 'var(--border)'}`,
        borderRadius: 'var(--radius-sm)',
        background: active ? 'var(--primary)' : 'var(--surface)',
        color: active ? '#fff' : disabled ? 'var(--text-subtle)' : 'var(--text)',
        fontSize: 13,
        fontWeight: active ? 600 : 400,
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.5 : 1,
        transition: 'background 100ms, border-color 100ms',
      }}
      onMouseEnter={(e) => {
        if (!active && !disabled) {
          e.currentTarget.style.background = 'var(--surface-3)'
          e.currentTarget.style.borderColor = 'var(--primary-soft)'
        }
      }}
      onMouseLeave={(e) => {
        if (!active && !disabled) {
          e.currentTarget.style.background = 'var(--surface)'
          e.currentTarget.style.borderColor = 'var(--border)'
        }
      }}
    >
      {children}
    </button>
  )
}
