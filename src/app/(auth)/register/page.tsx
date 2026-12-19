'use client'

import Link from 'next/link'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/forms'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/icons'

export default function RegisterPage() {
  const router = useRouter()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (password.length < 6) return setError('密码长度至少 6 个字符')
    if (password !== confirmPassword) return setError('两次密码输入不一致')
    setLoading(true)
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      })
      const data = await res.json()
      if (!res.ok) return setError(data.error || '注册失败')
      router.push('/login')
    } catch {
      setError('网络错误')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 32 }}>
      <div style={{ width: '100%', maxWidth: 380 }}>
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 24 }}>
          <div style={{
            width: 40, height: 40, borderRadius: 'var(--radius-sm)',
            background: 'linear-gradient(135deg, var(--primary), color-mix(in oklch, var(--primary) 60%, var(--accent-teal)))',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            color: '#fff',
            boxShadow: '0 1px 3px color-mix(in oklch, var(--primary) 50%, transparent)',
          }}>
            <Icon name="layers" size={22} strokeWidth={2.2} />
          </div>
        </div>
        <Card padded>
          <h1 style={{ fontSize: 22, fontWeight: 600, letterSpacing: '-0.01em', textAlign: 'center', marginBottom: 6 }}>
            创建账号
          </h1>
          <p style={{ fontSize: 13, color: 'var(--text-muted)', textAlign: 'center', marginBottom: 24 }}>
            注册后默认为成员角色，由管理员授权使用 Skill
          </p>
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <Input label="用户名" icon="user" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="2-50 个字符" required />
            <Input label="密码" icon="lock" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="至少 6 位" required />
            <Input label="确认密码" icon="lock" type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} placeholder="再输入一次" required />
            {error && (
              <div style={{ fontSize: 12, color: 'var(--danger)', padding: '6px 10px', background: 'var(--danger-soft)', borderRadius: 'var(--radius-xs)' }}>
                {error}
              </div>
            )}
            <Button type="submit" variant="primary" size="lg" full loading={loading}>注册</Button>
          </form>
          <p style={{ marginTop: 20, fontSize: 13, color: 'var(--text-muted)', textAlign: 'center' }}>
            已有账号？ <Link href="/login" style={{ color: 'var(--primary)' }}>登录</Link>
          </p>
        </Card>
      </div>
    </div>
  )
}
