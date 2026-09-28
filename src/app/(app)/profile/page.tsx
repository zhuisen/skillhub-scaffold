'use client'

import { useEffect, useRef, useState } from 'react'
import { Card, PageHeader, SectionHeading } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { appConfirm } from '@/lib/app-confirm'
import { Input } from '@/components/ui/forms'
import { Avatar } from '@/components/ui/avatar'
import { Icon } from '@/components/icons'
import { useAuthStore } from '@/stores/auth-store'

/* /profile — self-service: avatar upload + password rotation.
   No admin scope needed; this only edits the caller's own row. */
const MAX_AVATAR_BYTES = 2 * 1024 * 1024
const ALLOWED_AVATAR_MIMES = ['image/jpeg', 'image/png', 'image/webp']

export default function ProfilePage() {
  const { user, fetchUser } = useAuthStore()

  return (
    <div>
      <PageHeader title="个人资料" subtitle="自定义称谓、头像，并管理登录密码" />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 16, maxWidth: 720 }}>
        <Card padded>
          <SectionHeading title="称谓" subtitle="任务列表里的「提交者」会优先显示称谓；半年内只能修改一次" />
          <DisplayNameSection user={user} onChanged={() => { void fetchUser() }} />
        </Card>
        <Card padded>
          <SectionHeading title="头像" subtitle="支持 JPG / PNG / WebP，最大 2 MB" />
          <AvatarSection
            user={user}
            onChanged={() => { void fetchUser() }}
          />
        </Card>
        <Card padded>
          <SectionHeading title="修改密码" subtitle="修改后当前会话仍然有效，无需重新登录" />
          <PasswordSection />
        </Card>
      </div>
    </div>
  )
}

const SIX_MONTHS_MS = 1000 * 60 * 60 * 24 * 30 * 6
const MAX_NAME_LEN = 30

interface DisplayNameSectionProps {
  user: { username?: string; name?: string | null; nameUpdatedAt?: string | null } | null
  onChanged: () => void
}

function DisplayNameSection({ user, onChanged }: DisplayNameSectionProps) {
  const initial = user?.name ?? ''
  const [draft, setDraft] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  /* Sync draft when /me hydrates after a navigation. Without this the field
     stays empty on first paint because user is null until fetchUser resolves. */
  useEffect(() => { setDraft(user?.name ?? '') }, [user?.name])

  const lastChanged = user?.nameUpdatedAt ? new Date(user.nameUpdatedAt).getTime() : 0
  const unlockAt = lastChanged > 0 ? lastChanged + SIX_MONTHS_MS : 0
  const locked = unlockAt > Date.now()
  const daysUntilUnlock = locked ? Math.ceil((unlockAt - Date.now()) / (1000 * 60 * 60 * 24)) : 0

  const trimmed = draft.trim()
  const dirty = trimmed !== (user?.name ?? '')

  async function handleSave() {
    setMsg(null)
    if (trimmed.length > MAX_NAME_LEN) {
      return setMsg({ kind: 'err', text: `称谓不能超过 ${MAX_NAME_LEN} 个字符` })
    }
    setBusy(true)
    try {
      const res = await fetch('/api/auth/me/name', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed || null }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (res.status === 423 && data?.unlockAt) {
          const days = Math.ceil((new Date(data.unlockAt).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
          return setMsg({ kind: 'err', text: `称谓 6 个月内只能修改一次，${days} 天后可再次修改` })
        }
        return setMsg({ kind: 'err', text: data?.error ?? '修改失败' })
      }
      setMsg({ kind: 'ok', text: trimmed ? '称谓已更新' : '称谓已清除（任务列表将显示用户名）' })
      onChanged()
    } catch {
      setMsg({ kind: 'err', text: '网络错误' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxWidth: 420 }}>
      <Input
        label="称谓"
        icon="user"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder={user?.username ?? '留空则使用用户名'}
        hint={`最多 ${MAX_NAME_LEN} 个字符；留空则任务列表回落到用户名`}
        disabled={locked || busy}
      />
      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
        {locked
          ? `上次修改于 ${new Date(lastChanged).toLocaleDateString('zh-CN')}，还需 ${daysUntilUnlock} 天才能再次修改`
          : lastChanged > 0
            ? `上次修改于 ${new Date(lastChanged).toLocaleDateString('zh-CN')}`
            : '尚未设置称谓'}
      </div>
      {msg && (
        <div style={{
          fontSize: 12,
          color: msg.kind === 'ok' ? 'var(--success)' : 'var(--danger)',
          display: 'inline-flex', alignItems: 'center', gap: 6,
        }}>
          <Icon name={msg.kind === 'ok' ? 'check-circle' : 'alert-triangle'} size={13} />
          {msg.text}
        </div>
      )}
      <div>
        <Button
          variant="primary"
          icon="check"
          loading={busy}
          disabled={locked || !dirty}
          onClick={handleSave}
        >
          保存称谓
        </Button>
      </div>
    </div>
  )
}

interface AvatarSectionProps {
  user: { username?: string; avatarUrl?: string | null } | null
  onChanged: () => void
}

function AvatarSection({ user, onChanged }: AvatarSectionProps) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  async function handleFile(file: File) {
    setMsg(null)
    if (!ALLOWED_AVATAR_MIMES.includes(file.type)) {
      return setMsg({ kind: 'err', text: '仅支持 JPG / PNG / WebP' })
    }
    if (file.size > MAX_AVATAR_BYTES) {
      return setMsg({ kind: 'err', text: `文件超过 2 MB（当前 ${(file.size / 1024 / 1024).toFixed(2)} MB）` })
    }
    setBusy(true)
    try {
      const fd = new FormData()
      fd.append('file', file)
      const res = await fetch('/api/auth/me/avatar', { method: 'PUT', body: fd })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        return setMsg({ kind: 'err', text: data?.error ?? '上传失败' })
      }
      setMsg({ kind: 'ok', text: '头像已更新' })
      onChanged()
    } catch {
      setMsg({ kind: 'err', text: '网络错误' })
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  async function handleRemove() {
    if (!user?.avatarUrl) return
    if (!(await appConfirm({
      title: '移除头像',
      body: '确认移除当前头像？将恢复为默认首字母头像。',
      confirmText: '移除',
      danger: true,
    }))) return
    setBusy(true)
    setMsg(null)
    try {
      const res = await fetch('/api/auth/me/avatar', { method: 'DELETE' })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        return setMsg({ kind: 'err', text: data?.error ?? '移除失败' })
      }
      setMsg({ kind: 'ok', text: '头像已移除' })
      onChanged()
    } catch {
      setMsg({ kind: 'err', text: '网络错误' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 20, flexWrap: 'wrap' }}>
      <Avatar
        user={{ username: user?.username, avatarUrl: user?.avatarUrl }}
        size={88}
        ring
      />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          style={{ display: 'none' }}
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void handleFile(f)
          }}
        />
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button
            variant="primary"
            icon="upload"
            loading={busy}
            onClick={() => fileRef.current?.click()}
          >
            上传新头像
          </Button>
          {user?.avatarUrl && (
            <Button variant="ghost" icon="trash" onClick={handleRemove} disabled={busy}>
              移除
            </Button>
          )}
        </div>
        {msg && (
          <div style={{
            fontSize: 12,
            color: msg.kind === 'ok' ? 'var(--success)' : 'var(--danger)',
            display: 'inline-flex', alignItems: 'center', gap: 6,
          }}>
            <Icon name={msg.kind === 'ok' ? 'check-circle' : 'alert-triangle'} size={13} />
            {msg.text}
          </div>
        )}
      </div>
    </div>
  )
}

function PasswordSection() {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  async function handleSubmit() {
    setMsg(null)
    if (!current) return setMsg({ kind: 'err', text: '请输入当前密码' })
    if (next.length < 6) return setMsg({ kind: 'err', text: '新密码至少 6 位' })
    if (next !== confirm) return setMsg({ kind: 'err', text: '两次输入的新密码不一致' })
    if (next === current) return setMsg({ kind: 'err', text: '新密码不能与当前密码相同' })

    setBusy(true)
    try {
      const res = await fetch('/api/auth/me/password', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        return setMsg({ kind: 'err', text: data?.error ?? '修改失败' })
      }
      setCurrent('')
      setNext('')
      setConfirm('')
      setMsg({ kind: 'ok', text: '密码已更新' })
    } catch {
      setMsg({ kind: 'err', text: '网络错误' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 420 }}>
      <Input
        label="当前密码"
        type="password"
        icon="lock"
        value={current}
        onChange={(e) => setCurrent(e.target.value)}
        placeholder="输入当前登录密码"
      />
      <Input
        label="新密码"
        type="password"
        icon="key"
        value={next}
        onChange={(e) => setNext(e.target.value)}
        placeholder="至少 6 位"
        hint="建议使用字母 + 数字 + 符号组合"
      />
      <Input
        label="确认新密码"
        type="password"
        icon="key"
        value={confirm}
        onChange={(e) => setConfirm(e.target.value)}
        placeholder="再输入一次新密码"
        error={confirm && confirm !== next ? '两次密码不一致' : undefined}
      />
      {msg && (
        <div style={{
          fontSize: 12,
          color: msg.kind === 'ok' ? 'var(--success)' : 'var(--danger)',
          display: 'inline-flex', alignItems: 'center', gap: 6,
        }}>
          <Icon name={msg.kind === 'ok' ? 'check-circle' : 'alert-triangle'} size={13} />
          {msg.text}
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
        <Button variant="primary" icon="check" loading={busy} onClick={handleSubmit}>
          确认修改
        </Button>
      </div>
    </div>
  )
}
