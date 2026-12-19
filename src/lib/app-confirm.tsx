'use client'
/* Tokenized Promise-based confirmation modal (`await appConfirm({...})`).
 * Replaces browser-native confirm() with the shared Modal component. */
import { createRoot } from 'react-dom/client'
import { Modal } from '@/components/ui/overlay'
import { Button } from '@/components/ui/button'

export interface AppConfirmOptions {
  title?: string
  /** 正文；`\n` 按行渲染（whiteSpace: pre-line），与原生 confirm 的多行文案兼容 */
  body: string
  confirmText?: string
  cancelText?: string
  /** 删除等不可逆动作 → 红色主按钮 */
  danger?: boolean
}

export function appConfirm(opts: AppConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    let settled = false
    const done = (v: boolean) => {
      if (settled) return
      settled = true
      window.removeEventListener('pagehide', onGone)
      resolve(v)
      // 事件回调里同步 unmount 自身 root 会触发 React 警告 → 推到下一帧
      setTimeout(() => { root.unmount(); host.remove() }, 0)
    }
    // SPA 路由切换/关页时未决弹窗按取消收场，防跨页残留
    const onGone = () => done(false)
    window.addEventListener('pagehide', onGone)
    root.render(
      <Modal
        open
        onClose={() => done(false)}
        title={opts.title ?? '请确认'}
        width={460}
        align="center"
        footer={
          <>
            <Button variant="secondary" onClick={() => done(false)}>{opts.cancelText ?? '取消'}</Button>
            <Button variant={opts.danger ? 'danger' : 'primary'} onClick={() => done(true)}>
              {opts.confirmText ?? '确定'}
            </Button>
          </>
        }
      >
        <div style={{ fontSize: 13, color: 'var(--text)', whiteSpace: 'pre-line', lineHeight: 1.7 }}>
          {opts.body}
        </div>
      </Modal>,
    )
  })
}
