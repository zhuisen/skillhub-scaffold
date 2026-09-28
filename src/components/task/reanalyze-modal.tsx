'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Modal } from '@/components/ui/overlay'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/forms'
import { authHeaders } from '@/lib/client'
import type { Task, ChainEntry } from '@/types'

interface ReanalyzeModalProps {
  open: boolean
  onClose: () => void
  task: Task
  chain?: ChainEntry[]
  currentVersion?: number
}

const RESIDUAL_LABELS: Record<string, string> = {
  bad: '差评',
  mid: '中评',
  good: '好评',
}

export function ReanalyzeModal({ open, onClose, task, chain, currentVersion }: ReanalyzeModalProps) {
  const router = useRouter()
  const [reason, setReason] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  function reset() {
    setReason('')
    setError('')
    setLoading(false)
  }

  function handleClose() {
    if (loading) return
    reset()
    onClose()
  }

  async function handleSubmit() {
    if (reason.trim().length < 10) return
    setLoading(true)
    setError('')
    try {
      const res = await fetch(`/api/tasks/${task.id}/reanalyze`, {
        method: 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: reason.trim() }),
      })
      const data = await res.json()
      if (res.ok && data.taskId) {
        reset()
        onClose()
        router.push(`/tasks/${data.taskId}`)
      } else {
        setError(data.error || '提交失败')
      }
    } catch {
      setError('网络错误')
    } finally {
      setLoading(false)
    }
  }

  const residual = task.progress?.residual_pct
  const subtitle = chain && chain.length > 0 && currentVersion != null
    ? `这是第 ${chain.length + 1} 次分析（当前为 v${currentVersion}）`
    : undefined

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="智能重新分析"
      subtitle={subtitle}
      width={520}
      footer={
        <>
          <Button variant="ghost" onClick={handleClose} disabled={loading}>取消</Button>
          <Button
            variant="primary"
            icon="sparkles"
            onClick={handleSubmit}
            loading={loading}
            disabled={reason.trim().length < 10}
          >
            {loading ? '分析中…' : '提交重新分析'}
          </Button>
        </>
      }
    >
      {residual && Object.keys(residual).length > 0 && (
        <div style={{ marginBottom: 16 }}>
          <h4 style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 8 }}>
            当前残留率
          </h4>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
            {Object.entries(residual).map(([band, pct]) => (
              <div key={band} style={{
                padding: 12, textAlign: 'center',
                background: 'var(--surface-2)',
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius-sm)',
              }}>
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{RESIDUAL_LABELS[band] || band}</div>
                <div className="mono" style={{ fontSize: 18, fontWeight: 600, marginTop: 4 }}>{pct.toFixed(1)}%</div>
              </div>
            ))}
          </div>
        </div>
      )}

      <Textarea
        label={<>反馈原因 <span style={{ color: 'var(--danger)' }}>*</span></>}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="请描述对分析结果不满意的地方，例如：中评的物流相关评论没有被正确分类、差评中关于尺寸的评论被遗漏..."
        rows={5}
        hint={`至少 10 个字符（当前 ${reason.trim().length}）`}
      />

      {error && (
        <div style={{
          marginTop: 12,
          padding: '8px 12px',
          fontSize: 12,
          color: 'var(--danger)',
          background: 'var(--danger-soft)',
          border: '1px solid var(--danger)',
          borderRadius: 'var(--radius-sm)',
        }}>
          {error}
        </div>
      )}
    </Modal>
  )
}
