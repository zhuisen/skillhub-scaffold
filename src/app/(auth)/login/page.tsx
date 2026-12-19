'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { DotGrid } from '@/components/auth/dot-grid'
import { Icon } from '@/components/icons'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/forms'
import { useAuthStore } from '@/stores/auth-store'

export default function LoginPage() {
  const router = useRouter()
  const { setAuth } = useAuthStore()
  const [username, setUsername] = useState('admin')
  const [password, setPassword] = useState('demo1234')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function doLogin(targetUser: string) {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: targetUser, password }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data?.error ?? '登录失败')
        return
      }
      setAuth(data.user)
      router.push('/dashboard')
    } catch {
      setError('网络错误，请重试')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div
      style={{
        position: 'relative',
        isolation: 'isolate',
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        padding: 20,
        overflow: 'hidden',
      }}
    >
      <DotGrid />
      <div
        data-dots-clear=""
        style={{
          width: '100%',
          maxWidth: 420,
          background: 'var(--surface)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-lg)',
          boxShadow: 'var(--shadow-lg)',
          padding: '28px 26px',
          display: 'flex',
          flexDirection: 'column',
          gap: 18,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span
              className="app-logo-badge"
              style={{
                width: 34,
                height: 34,
                borderRadius: 'var(--radius-sm)',
                background: 'var(--primary)',
                color: 'var(--primary-fg)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 700,
                fontSize: 14,
              }}
            >
              SH
            </span>
            <div>
              <h1 style={{ fontSize: 18, fontWeight: 700 }}>SkillHub UI Scaffold</h1>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>纯 UI 框架 · 本地沙盒 & Open API 联调</div>
            </div>
          </div>
          <Badge color="info" size="sm">v{process.env.NEXT_PUBLIC_APP_VERSION ?? '1.0.0'}</Badge>
        </div>

        <form
          onSubmit={(e) => { e.preventDefault(); void doLogin(username) }}
          style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
        >
          <Input
            label="演示账号"
            icon="user"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="admin 或 member"
          />
          <Input
            label="密码（本地沙盒任意值）"
            type="password"
            icon="lock"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {error && (
            <div style={{ fontSize: 12, color: 'var(--danger)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Icon name="alert-triangle" size={13} />
              <span>{error}</span>
            </div>
          )}
          <Button type="submit" variant="primary" loading={loading} style={{ width: '100%', marginTop: 4 }}>
            进入工作台
          </Button>
        </form>

        <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 14 }}>
          <div style={{ fontSize: 11.5, color: 'var(--text-subtle)', marginBottom: 8 }}>一键切换演示身份</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <Button size="sm" variant="secondary" icon="crown" disabled={loading} onClick={() => { void doLogin('admin') }}>
              示例管理员
            </Button>
            <Button size="sm" variant="secondary" icon="user" disabled={loading} onClick={() => { void doLogin('member') }}>
              示例成员
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
