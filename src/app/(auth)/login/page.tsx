'use client'

import Link from 'next/link'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuthStore } from '@/stores/auth-store'
import { Input } from '@/components/ui/forms'
import { Button, IconButton } from '@/components/ui/button'
import { Icon } from '@/components/icons'

export default function LoginPage() {
  const router = useRouter()
  const setAuth = useAuthStore((s) => s.setAuth)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPwd, setShowPwd] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data.error || '登录失败')
        return
      }
      setAuth(data.user)
      router.push('/dashboard')
    } catch {
      setError('网络错误')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="login-grid" style={{ minHeight: '100vh', display: 'grid', gridTemplateColumns: '1fr 1fr', background: 'var(--bg)' }}>
      {/* Hero */}
      <div
        className="bg-grid login-hero"
        style={{
          position: 'relative',
          background: 'linear-gradient(135deg, color-mix(in oklch, var(--primary) 92%, black) 0%, color-mix(in oklch, var(--primary) 70%, var(--accent-teal)) 100%)',
          color: '#fff',
          padding: '48px 56px',
          display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
          overflow: 'hidden',
        }}
      >
        <div style={{
          position: 'absolute', inset: 0,
          background: 'radial-gradient(ellipse at top right, rgba(255,255,255,0.18), transparent 60%)',
          pointerEvents: 'none',
        }} />
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, position: 'relative' }}>
          <div style={{
            width: 32, height: 32, borderRadius: 8,
            background: 'rgba(255,255,255,0.18)',
            backdropFilter: 'blur(8px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            border: '1px solid rgba(255,255,255,0.3)',
          }}>
            <Icon name="layers" size={17} strokeWidth={2.2} />
          </div>
          <div>
            <div style={{ fontSize: 16, fontWeight: 600, letterSpacing: '-0.01em' }}>Skill Hub</div>
            <div style={{ fontSize: 10.5, opacity: 0.7, fontWeight: 500, letterSpacing: '0.06em' }}>ENTERPRISE EDITION</div>
          </div>
        </div>

        <div style={{ position: 'relative' }}>
          <p style={{ fontSize: 14, lineHeight: 1.6, color: 'rgba(255,255,255,0.78)', maxWidth: 460 }}>
            把 Python 脚本、Codex CLI、Claude Code 工作流，统一封装成 Skill。
            团队按权限调用、按部门分配、按配额执行。
          </p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 28 }}>
            {[
              { icon: 'cpu', label: 'Worker 池调度' },
              { icon: 'users', label: '多角色权限' },
              { icon: 'archive', label: '完整审计日志' },
              { icon: 'message', label: '飞书 / 企微通知' },
            ].map(f => (
              <span
                key={f.label}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 6,
                  padding: '6px 10px',
                  fontSize: 12, fontWeight: 500,
                  background: 'rgba(255,255,255,0.12)',
                  backdropFilter: 'blur(8px)',
                  border: '1px solid rgba(255,255,255,0.18)',
                  borderRadius: 999,
                }}
              >
                <Icon name={f.icon} size={12} />
                {f.label}
              </span>
            ))}
          </div>
        </div>

        <div style={{ position: 'relative', fontSize: 11.5, color: 'rgba(255,255,255,0.65)' }}>
          v2 · © 2026 公司内部系统
        </div>
      </div>

      {/* Form */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 32 }}>
        <form onSubmit={handleSubmit} style={{ width: '100%', maxWidth: 360 }}>
          <h2 style={{ fontSize: 22, fontWeight: 600, letterSpacing: '-0.01em' }}>欢迎回来</h2>
          <p style={{ marginTop: 6, fontSize: 13, color: 'var(--text-muted)' }}>使用公司账号登录 Skill Hub</p>

          <div style={{ marginTop: 28, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <Input
              label="用户名"
              icon="user"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="admin"
              required
            />
            <Input
              label="密码"
              icon="lock"
              type={showPwd ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              required
              suffix={
                <IconButton
                  icon={showPwd ? 'eye-off' : 'eye'}
                  size={22}
                  onClick={() => setShowPwd(s => !s)}
                />
              }
            />
            {error && (
              <div style={{ fontSize: 12, color: 'var(--danger)', padding: '6px 10px', background: 'var(--danger-soft)', borderRadius: 'var(--radius-xs)' }}>
                {error}
              </div>
            )}
            <Button type="submit" variant="primary" size="lg" full loading={loading}>登录</Button>
          </div>

          <p style={{ marginTop: 20, fontSize: 13, color: 'var(--text-muted)', textAlign: 'center' }}>
            没有账号？{' '}
            <Link href="/register" style={{ color: 'var(--primary)' }}>注册</Link>
          </p>
        </form>
      </div>
    </div>
  )
}
