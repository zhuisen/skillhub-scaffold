'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Card, PageHeader } from '@/components/ui/card'
import { Button, IconButton } from '@/components/ui/button'
import { Badge, RoleBadge } from '@/components/ui/badge'
import { Input, Select } from '@/components/ui/forms'
import { Modal, Dropdown } from '@/components/ui/overlay'
import { EmptyState } from '@/components/ui/feedback'
import { Avatar } from '@/components/ui/avatar'
import { Icon } from '@/components/icons'
import { authFetcher, authHeaders } from '@/lib/client'
import { appConfirm } from '@/lib/app-confirm'
import { fmt } from '@/lib/format'
import { ROLE_LABELS, STAFF_ROLES, STAFF_ROLE_LABELS, type StaffRole } from '@/lib/ui-constants'
import type { UserRole } from '@/types'

interface UserRow {
  id: number
  username: string
  role: UserRole
  status: 'active' | 'disabled'
  createdAt: string
  lastActiveAt?: string | null
  avatarUrl?: string | null
  /* v1.8.0 — self-set 称谓; null/empty = task views fall back to username. */
  name?: string | null
  /* JOIN with tasks; rendered in the new "累计任务量" column */
  taskCount?: number
  /* v2.9.0 — admin-controlled cookie 并发上限（1-20）。 */
  /* v2.11.0 — 财务功能入口权限（侧栏「财务功能」块）。 */
  /* v2.11.3 — 岗位（职能，正交于 role）：dev/ops/finance/procurement。 */
  staffRole?: StaffRole | null
}

export default function AdminUsersPage() {
  const [users, setUsers] = useState<UserRow[]>([])
  const [loading, setLoading] = useState(true)
  const [q, setQ] = useState('')
  const [filterRole, setFilterRole] = useState<string>('all')
  const [showCreate, setShowCreate] = useState(false)
  const [form, setForm] = useState<{ username: string; password: string; role: UserRole }>({ username: '', password: '', role: 'user' })
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)

  /* Admin force-reset password modal */
  const [resetTarget, setResetTarget] = useState<UserRow | null>(null)
  const [resetPwd, setResetPwd] = useState('')
  const [resetPwd2, setResetPwd2] = useState('')
  const [resetBusy, setResetBusy] = useState(false)
  const [resetError, setResetError] = useState('')
  const [resetOk, setResetOk] = useState('')

  const fetchUsers = useCallback(async () => {
    try {
      const data = await authFetcher<UserRow[] | { users: UserRow[] }>('/api/admin/users')
      setUsers(Array.isArray(data) ? data : data.users ?? [])
    } catch { /* ignore */ }
  }, [])

  useEffect(() => { fetchUsers().finally(() => setLoading(false)) }, [fetchUsers])

  const filtered = useMemo(() => {
    return users.filter(u => {
      if (filterRole !== 'all' && u.role !== filterRole) return false
      if (q && !u.username.toLowerCase().includes(q.toLowerCase())) return false
      return true
    })
  }, [users, filterRole, q])

  const roleCounts = useMemo(() => {
    const counts: Record<string, number> = { admin: 0, user: 0 }
    for (const u of users) counts[u.role] = (counts[u.role] ?? 0) + 1
    return counts
  }, [users])

  async function handleCreate() {
    setError('')
    if (!form.username || form.username.length < 2) return setError('用户名至少 2 个字符')
    if (!form.password || form.password.length < 6) return setError('密码至少 6 位')
    setCreating(true)
    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify(form),
      })
      const data = await res.json()
      if (!res.ok) return setError(data.error || '创建失败')
      setForm({ username: '', password: '', role: 'user' })
      setShowCreate(false)
      fetchUsers()
    } catch {
      setError('网络错误')
    } finally {
      setCreating(false)
    }
  }

  async function handleRoleChange(userId: number, newRole: UserRole) {
    await fetch(`/api/admin/users/${userId}/role`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ role: newRole }),
    })
    fetchUsers()
  }

  async function handleToggle(userId: number) {
    await fetch(`/api/admin/users/${userId}/toggle`, { method: 'POST', headers: authHeaders() })
    fetchUsers()
  }

  /* 岗位（职能）设置。乐观更新 + 失败回滚。 */
  async function handleStaffRoleChange(u: UserRow, staffRole: StaffRole | null) {
    const prevRole = u.staffRole ?? null
    setUsers(prev => prev.map(x => (x.id === u.id ? { ...x, staffRole } : x)))
    try {
      const res = await fetch(`/api/admin/users/${u.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ staffRole }),
      })
      if (!res.ok) throw new Error()
    } catch {
      setUsers(prev => prev.map(x => (x.id === u.id ? { ...x, staffRole: prevRole } : x)))
      window.alert('岗位更新失败')
    }
  }

  /* v2.10.x — 称谓 (name) inline edit（超管代改）。乐观更新，失败回滚。头像跟称谓走。 */
  const [editingName, setEditingName] = useState<number | null>(null)
  const [nameDraft, setNameDraft] = useState<string>('')
  const [nameBusy, setNameBusy] = useState(false)

  function openNameEdit(u: UserRow) {
    setEditingName(u.id)
    setNameDraft(u.name ?? '')
  }
  function cancelNameEdit() {
    setEditingName(null)
    setNameDraft('')
  }
  async function submitName(userId: number) {
    const nm = nameDraft.trim().slice(0, 100)
    setNameBusy(true)
    try {
      const res = await fetch(`/api/admin/users/${userId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ name: nm }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { window.alert(data.error || '更新称谓失败'); return }
      setUsers(prev => prev.map(u => (u.id === userId ? { ...u, name: nm || null } : u)))
      cancelNameEdit()
    } catch {
      window.alert('网络错误')
    } finally {
      setNameBusy(false)
    }
  }

  async function handleDelete(userId: number, username: string) {
    if (!(await appConfirm({
      title: '删除用户',
      body: `确认删除用户「${username}」？此操作不可撤销。`,
      confirmText: '删除',
      danger: true,
    }))) return
    await fetch(`/api/admin/users/${userId}`, { method: 'DELETE', headers: authHeaders() })
    fetchUsers()
  }

  function openResetPassword(u: UserRow) {
    setResetTarget(u)
    setResetPwd('')
    setResetPwd2('')
    setResetError('')
    setResetOk('')
  }
  async function submitResetPassword() {
    if (!resetTarget) return
    setResetError('')
    setResetOk('')
    if (resetPwd.length < 6) return setResetError('密码至少 6 位')
    if (resetPwd !== resetPwd2) return setResetError('两次输入的密码不一致')
    setResetBusy(true)
    try {
      const res = await fetch(`/api/admin/users/${resetTarget.id}/password`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ password: resetPwd }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) return setResetError(data.error || '修改失败')
      setResetOk(`已重置「${resetTarget.username}」的密码`)
      setResetPwd('')
      setResetPwd2('')
    } catch {
      setResetError('网络错误')
    } finally {
      setResetBusy(false)
    }
  }

  if (loading) return <EmptyState icon="users" title="加载中..." />

  return (
    <div>
      <PageHeader
        title="用户管理"
        subtitle="管理团队成员的账号、角色与状态"
        actions={<Button variant="primary" icon="user-plus" onClick={() => { setShowCreate(true); setError('') }}>邀请成员</Button>}
      />

      {/* Role tiles */}
      <div className="grid-form-mobile-stack" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 10, marginBottom: 16 }}>
        {(Object.keys(ROLE_LABELS) as UserRole[]).map(role => {
          const r = ROLE_LABELS[role]
          const colorMap = { danger: 'var(--danger)', info: 'var(--info)', warning: 'var(--warning)', neutral: 'var(--text-muted)' }
          const fg = colorMap[r.color]
          const bg = `color-mix(in oklch, ${fg} 12%, transparent)`
          return (
            <Card key={role} padded>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div style={{
                  width: 36, height: 36, borderRadius: 'var(--radius-sm)',
                  background: bg, color: fg,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}>
                  <Icon name={r.icon} size={16} />
                </div>
                <div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{r.label}</div>
                  <div className="mono" style={{ fontSize: 22, fontWeight: 600, marginTop: 2 }}>{roleCounts[role] ?? 0}</div>
                </div>
              </div>
            </Card>
          )
        })}
      </div>

      {/* Filters */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        <div style={{ flex: 1 }}>
          <Input icon="search" placeholder="搜索用户名..." value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div style={{ width: 160 }}>
          <Select
            value={filterRole}
            onChange={(e) => setFilterRole(e.target.value)}
            options={[
              { value: 'all', label: '所有角色' },
              ...Object.entries(ROLE_LABELS).map(([k, v]) => ({ value: k, label: v.label })),
            ]}
          />
        </div>
      </div>

      <Card padded={false}>
        {filtered.length === 0 ? (
          <EmptyState icon="users" title="没有匹配的用户" subtitle="试试清除筛选或新建一个" />
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ background: 'var(--surface-2)' }}>
                <Th style={{ paddingLeft: 18 }}>成员</Th>
                <Th>称谓</Th>
                <Th>角色</Th>
                <Th>状态</Th>
                <Th>累计任务量</Th>
                <Th>最近活跃</Th>
                <Th>注册时间</Th>
                <Th style={{ width: 120 }} />
              </tr>
            </thead>
            <tbody>
              {filtered.map(u => (
                <tr key={u.id} style={{ borderTop: '1px solid var(--border-subtle)' }}
                  onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--surface-2)' }}
                  onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent' }}
                >
                  <Td style={{ paddingLeft: 18 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <Avatar user={{ username: u.username, name: u.name, avatarUrl: u.avatarUrl }} size={32} />
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 500 }}>{u.username}</div>
                        <div className="mono" style={{ fontSize: 11, color: 'var(--text-subtle)' }}>#{u.id}</div>
                      </div>
                    </div>
                  </Td>
                  <Td>
                    {editingName === u.id ? (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <input
                          type="text"
                          autoFocus
                          maxLength={100}
                          value={nameDraft}
                          onChange={(e) => setNameDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') submitName(u.id)
                            if (e.key === 'Escape') cancelNameEdit()
                          }}
                          disabled={nameBusy}
                          placeholder="输入称谓…"
                          style={{
                            width: 130, padding: '4px 8px', fontSize: 13,
                            border: '1px solid var(--border-strong)', borderRadius: 'var(--radius-xs)',
                            background: 'var(--surface)', color: 'var(--text)',
                          }}
                        />
                        <IconButton icon="check" size={24} disabled={nameBusy} onClick={() => submitName(u.id)} tooltip="保存" />
                        <IconButton icon="x" size={24} disabled={nameBusy} onClick={cancelNameEdit} tooltip="取消" />
                      </span>
                    ) : (
                      <span onClick={() => openNameEdit(u)} title="点击编辑称谓"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                        {u.name && u.name.trim()
                          ? <span style={{ fontSize: 13 }}>{u.name}</span>
                          : <span style={{ fontSize: 12, color: 'var(--text-subtle)' }}>—</span>}
                        <Icon name="edit" size={12} style={{ color: 'var(--text-subtle)' }} />
                      </span>
                    )}
                  </Td>
                  <Td>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <RoleBadge role={u.role} />
                    </span>
                    {/* v2.11.3 — 岗位（职能，正交于权限 role）：驱动侧栏 skill 排序 + 财务入口默认。 */}
                    <div style={{ marginTop: 4, maxWidth: 120 }}>
                      <Select
                        full={false}
                        value={u.staffRole ?? ''}
                        placeholder="未设岗位"
                        onChange={e => handleStaffRoleChange(u, (e.target.value || null) as StaffRole | null)}
                        options={STAFF_ROLES.map(r => ({ value: r, label: STAFF_ROLE_LABELS[r] }))}
                      />
                    </div>
                  </Td>
                  <Td>
                    {u.status === 'active'
                      ? <Badge color="success" size="sm" dot>正常</Badge>
                      : <Badge color="danger" size="sm" dot>已禁用</Badge>}
                  </Td>
                  <Td>
                    <span className="mono" style={{ fontSize: 13 }}>{u.taskCount ?? 0}</span>
                  </Td>
                  <Td>
                    <span style={{ color: 'var(--text-muted)' }}>
                      {u.lastActiveAt ? fmt(u.lastActiveAt) : <span style={{ color: 'var(--text-subtle)' }}>从未</span>}
                    </span>
                  </Td>
                  <Td><span style={{ color: 'var(--text-muted)' }}>{fmt(u.createdAt)}</span></Td>
                  <Td>
                    <div style={{ display: 'inline-flex', gap: 4 }}>
                      <Button
                        size="sm"
                        variant="ghost"
                        icon="key"
                        onClick={() => openResetPassword(u)}
                      >
                        改密码
                      </Button>
                      <Dropdown
                        align="right"
                        trigger={<IconButton icon="more" size={26} />}
                        items={[
                          ...(u.role === 'admin'
                            ? [{ label: '降为成员', icon: 'user' as const, onClick: () => handleRoleChange(u.id, 'user') }]
                            : [{ label: '设为管理员', icon: 'crown' as const, onClick: () => handleRoleChange(u.id, 'admin') }]
                          ),
                          { label: u.status === 'active' ? '禁用账号' : '启用账号', icon: u.status === 'active' ? 'lock' : 'unlock', onClick: () => handleToggle(u.id) },
                          { divider: true },
                          { label: '删除', icon: 'trash', onClick: () => handleDelete(u.id, u.username), danger: true },
                        ]}
                      />
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Modal
        open={showCreate}
        onClose={() => setShowCreate(false)}
        title="邀请新成员"
        subtitle="创建一个新的账号"
        footer={
          <>
            <Button variant="ghost" onClick={() => setShowCreate(false)}>取消</Button>
            <Button variant="primary" onClick={handleCreate} loading={creating}>确认创建</Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Input label="用户名" placeholder="2-50 个字符" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} icon="user" />
          <Input label="密码" type="password" placeholder="至少 6 位" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} icon="lock" />
          <Select
            label="角色"
            value={form.role}
            onChange={(e) => setForm({ ...form, role: e.target.value as UserRole })}
            options={[
              { value: 'user', label: '成员（默认）' },
              { value: 'admin', label: '超级管理员（可访问全部管理页）' },
            ]}
          />
          {error && <div style={{ fontSize: 12, color: 'var(--danger)', padding: '6px 10px', background: 'var(--danger-soft)', borderRadius: 'var(--radius-xs)' }}>{error}</div>}
        </div>
      </Modal>

      {/* Admin force-reset password modal */}
      <Modal
        open={!!resetTarget}
        onClose={() => setResetTarget(null)}
        title={resetTarget ? `重置「${resetTarget.username}」的密码` : '重置密码'}
        subtitle="管理员可不验证旧密码直接重置"
        footer={
          <>
            <Button variant="ghost" onClick={() => setResetTarget(null)}>关闭</Button>
            <Button variant="primary" onClick={submitResetPassword} loading={resetBusy}>确认重置</Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Input
            label="新密码"
            type="password"
            placeholder="至少 6 位"
            icon="key"
            value={resetPwd}
            onChange={(e) => setResetPwd(e.target.value)}
          />
          <Input
            label="确认新密码"
            type="password"
            placeholder="再输入一次"
            icon="key"
            value={resetPwd2}
            onChange={(e) => setResetPwd2(e.target.value)}
            error={resetPwd2 && resetPwd2 !== resetPwd ? '两次密码不一致' : undefined}
          />
          {resetError && (
            <div style={{ fontSize: 12, color: 'var(--danger)', padding: '6px 10px', background: 'var(--danger-soft)', borderRadius: 'var(--radius-xs)' }}>{resetError}</div>
          )}
          {resetOk && (
            <div style={{ fontSize: 12, color: 'var(--success)', padding: '6px 10px', background: 'color-mix(in oklch, var(--success) 12%, transparent)', borderRadius: 'var(--radius-xs)' }}>{resetOk}</div>
          )}
        </div>
      </Modal>
    </div>
  )
}

function Th({ children, style, title }: { children?: React.ReactNode; style?: React.CSSProperties; title?: string }) {
  return <th title={title} style={{
    fontSize: 11, fontWeight: 600,
    color: 'var(--text-muted)',
    textTransform: 'uppercase', letterSpacing: '0.04em',
    textAlign: 'left',
    padding: '10px 12px',
    ...style,
  }}>{children}</th>
}

function Td({ children, style, ...rest }: { children?: React.ReactNode; style?: React.CSSProperties }) {
  return <td style={{ padding: '12px', verticalAlign: 'middle', ...style }} {...rest}>{children}</td>
}
