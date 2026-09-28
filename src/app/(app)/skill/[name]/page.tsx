'use client'

import { use, useMemo, useState, useEffect, useRef, type ChangeEvent, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import useSWR from 'swr'
import { useTaskStream } from '@/components/task/use-task-stream'
import { Card, PageHeader } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge, StatusPill } from '@/components/ui/badge'
import { Input, Select, Textarea, Switch } from '@/components/ui/forms'
import { Modal } from '@/components/ui/overlay'
import { HowToModal, buildHowTo } from '@/components/skill/howto-modal'
import { SkillOverviewPreview, hasOverviewPreview } from '@/components/skill/skill-overview-preview'
import { EmptyState, Skeleton } from '@/components/ui/feedback'
import { MiniBars } from '@/components/ui/data-viz'
import { Avatar } from '@/components/ui/avatar'
import { Icon } from '@/components/icons'
import { authFetcher, authHeaders } from '@/lib/client'
import { filesFromEntry, entriesFromDragEvent } from '@/lib/file-drop'
import { optionColors } from '@/lib/option-style'
import { fmt, formatBytes, displayUserName } from '@/lib/format'
import { countByUnit, inferCountUnit, validateListInput } from '@/lib/field-count'
import { IdentifiedCount } from '@/components/ui/identified-count'
import { getSkillMeta, getSkillEmoji, RUNTIME_LABELS, RUNTIME_COLORS } from '@/lib/ui-constants'
import type { SkillDefinition, SkillField, FileField, Task } from '@/types'

type TabKey = 'run' | 'history' | 'config' | 'perms'

interface TaskWithUser extends Task {
  username?: string
  name?: string | null
}

/* dev-only 免下载回放的可选源：一个历史完成任务（任务名 + id + 产物）。 */
interface ReplaySource {
  id: string
  title: string | null
  product: string
  count: number
}

/* 自建全宽下拉（非原生 <select>，可样式化 + 每项两行：任务名 / id · 产物）。
   dev-only 的历史任务回放选择器。样式沿用系统设计 token。 */
function ReplayPicker({
  value, sources, onChange,
}: {
  value: string
  sources: ReplaySource[]
  onChange: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const fn = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', fn)
    return () => document.removeEventListener('mousedown', fn)
  }, [open])

  const selected = sources.find((s) => s.id === value) || null
  const triggerLabel = selected
    ? (selected.title || '(未命名任务)')
    : '— 不回放（正常下载）—'
  const triggerSub = selected ? `${selected.id} · ${selected.product}` : ''

  return (
    <div ref={ref} style={{ position: 'relative', width: '100%' }}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        style={{
          width: '100%',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
          padding: '8px 10px',
          background: 'var(--surface)',
          border: '1px solid var(--border-strong)',
          borderRadius: 'var(--radius-sm)',
          fontSize: 13, color: 'var(--text)',
          textAlign: 'left', cursor: 'pointer',
        }}
      >
        <span style={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: selected ? 'var(--text)' : 'var(--text-muted)' }}>
            {triggerLabel}
          </span>
          {triggerSub && (
            <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-subtle)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {triggerSub}
            </span>
          )}
        </span>
        <Icon name="chevron-down" size={14} />
      </button>
      {open && (
        <div className="slide-up" style={{
          position: 'absolute', left: 0, right: 0, top: 'calc(100% + 4px)',
          maxHeight: 320, overflowY: 'auto',
          background: 'var(--surface)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius)',
          boxShadow: 'var(--shadow-lg)',
          padding: 4, zIndex: 100,
        }}>
          <ReplayOption
            active={!value}
            title="— 不回放（正常下载）—"
            sub=""
            onClick={() => { onChange(''); setOpen(false) }}
          />
          {sources.map((s) => (
            <ReplayOption
              key={s.id}
              active={s.id === value}
              title={s.title || '(未命名任务)'}
              sub={`${s.id} · ${s.product}`}
              onClick={() => { onChange(s.id); setOpen(false) }}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function ReplayOption({
  active, title, sub, onClick,
}: {
  active: boolean
  title: string
  sub: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        width: '100%',
        display: 'flex', flexDirection: 'column', gap: 1,
        padding: '7px 10px',
        background: active ? 'var(--primary-soft)' : 'transparent',
        borderRadius: 'var(--radius-xs)',
        textAlign: 'left', cursor: 'pointer',
      }}
      onMouseEnter={(e) => { if (!active) e.currentTarget.style.background = 'var(--surface-3)' }}
      onMouseLeave={(e) => { if (!active) e.currentTarget.style.background = 'transparent' }}
    >
      <span style={{ fontSize: 13, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {title}
      </span>
      {sub && (
        <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-subtle)' }}>{sub}</span>
      )}
    </button>
  )
}

export default function SkillPage({ params }: { params: Promise<{ name: string }> }) {
  const { name } = use(params)
  const router = useRouter()

  // v2.6.32 — 给 sidebar "常用排序" 攒数据：每访问 skill 页 +1
  useEffect(() => {
    if (typeof window === 'undefined' || !name) return
    try {
      const raw = localStorage.getItem('skillhub.skillUseCounts')
      const counts: Record<string, number> = raw ? JSON.parse(raw) : {}
      counts[name] = (counts[name] ?? 0) + 1
      localStorage.setItem('skillhub.skillUseCounts', JSON.stringify(counts))
    } catch {
      // 静默 — 不影响主流程
    }
  }, [name])

  const { data: skill, isLoading: skillLoading } = useSWR<SkillDefinition>(
    `/api/skills/${name}`,
    authFetcher,
    { revalidateOnFocus: false },
  )

  /* v2.6.1 smart poll + v2.6.8 SSE 接入。SSE 健康时 mutate 驱动 UI；poll 仅兜底。 */
  const tasksKey = `/api/tasks?skill=${encodeURIComponent(name)}&fields=summary`
  const { data: tasksRes } = useSWR<{ tasks: TaskWithUser[] }>(
    tasksKey,
    authFetcher,
    {
      refreshInterval: (latest) => {
        const list = latest?.tasks ?? []
        const hasActive = list.some(t => t.status === 'queued' || t.status === 'processing')
        return hasActive ? 2_000 : 30_000
      },
      dedupingInterval: 500,
    },
  )
  useTaskStream({ mutateKeys: [tasksKey], mutateDebounceMs: 1_500 })
  const tasks = useMemo(() => tasksRes?.tasks ?? [], [tasksRes])

  /* dev-only「免下载回放」：`SKILL_REPLAY_ENABLED=1`（本地 override）才显示，生产隐身。
     选一个过往完成任务 → worker 复用它已下载的数据重出产物，跳过下载。
     调 UI / 调分析口径时省配额省时间；哪些 skill 支持在下面 `replayUiEnabled` 里放行。 */
  const { data: replayCfg } = useSWR<{ enabled: boolean; sources: ReplaySource[] }>(
    `/api/dev/replay-sources?skill=${encodeURIComponent(name)}`, authFetcher, { revalidateOnFocus: false },
  )
  const REPLAY_SKILLS = new Set<string>([])   // 支持免下载回放的 skill
  const replayUiEnabled = !!replayCfg?.enabled && REPLAY_SKILLS.has(name)
  const replaySources = useMemo(() => replayCfg?.sources ?? [], [replayCfg])

  /* 「查看文档」效果示例用的**典型任务**：完成任务里输入 ASIN 最多的那个（最能展示完整产出效果，
     而非最近一次——最近的可能是小批量测试）。ASIN 数并列时取较新。 */
  const exampleTask = useMemo(() => {
    const done = tasks.filter((t) => t.status === 'completed')
    if (done.length === 0) return null
    const inputCount = (t: TaskWithUser): number => {
      // summary 模式（fields=summary）下 inputParams 已裁剪 → 用服务端预计算 workload.n
      if (t.workload?.n) return t.workload.n
      const p = t.inputParams as Record<string, unknown> | null
      const raw = String((p?.asins ?? p?.seeds ?? p?.keywords ?? '') || '')
      const asins = (raw.match(/B0[A-Z0-9]{8}/gi) || []).length
      // 关键词类输入无 B0 ASIN → 退化为非空条目数（行/逗号分隔），保证有意义的体量排序。
      return asins > 0 ? asins : raw.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean).length
    }
    return done.reduce((a, b) => {
      const ca = inputCount(a)
      const cb = inputCount(b)
      if (cb !== ca) return cb > ca ? b : a
      return new Date(b.finishedAt ?? b.createdAt).getTime() > new Date(a.finishedAt ?? a.createdAt).getTime() ? b : a
    })
  }, [tasks])

  const meta = getSkillMeta(name)
  const isComingSoon = !!meta.comingSoon

  const [tab, setTab] = useState<TabKey>('run')
  const [showDoc, setShowDoc] = useState(false)
  const LS_KEY = `skill-form-${name}`

  const [formOverrides, setFormOverrides] = useState<Record<string, unknown>>(() => {
    if (typeof window === 'undefined') return {}
    try {
      const saved = localStorage.getItem(LS_KEY)
      return saved ? JSON.parse(saved) : {}
    } catch { return {} }
  })
  const [files, setFiles] = useState<Record<string, File[]>>({})
  const [taskTitle, setTaskTitle] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [alertMessage, setAlertMessage] = useState('')

  // Defaults derived from skill, then overlaid with saved + user edits
  const formValues = useMemo<Record<string, unknown>>(() => {
    const defaults: Record<string, unknown> = {}
    if (skill) {
      for (const f of skill.fields ?? []) {
        if (f.default !== undefined) defaults[f.name] = f.default
      }
    }
    return { ...defaults, ...formOverrides }
  }, [skill, formOverrides])

  // Persist form values to localStorage on change
  useEffect(() => {
    try { localStorage.setItem(LS_KEY, JSON.stringify(formOverrides)) } catch {
      /* localStorage can be unavailable in private/locked-down browsers. */
    }
  }, [formOverrides, LS_KEY])

  /* -------- Stats: 近 30 天 调用次数 / 成功率 / 调用最多 5 人 -------- */
  const stats = useMemo(() => {
    const now = new Date()
    const horizon = now.getTime() - 30 * 86_400_000
    const recent = tasks.filter(t => new Date(t.createdAt).getTime() >= horizon)
    const completed = recent.filter(t => t.status === 'completed').length
    const failed = recent.filter(t => t.status === 'failed').length
    const finished = completed + failed
    const successRate = finished > 0 ? (completed / finished) * 100 : 0

    // Daily counts for last 14 days (mini bars)
    const days = 14
    const buckets = Array<number>(days).fill(0)
    const today = new Date(now)
    today.setHours(0, 0, 0, 0)
    for (const t of tasks) {
      const d = new Date(t.createdAt)
      d.setHours(0, 0, 0, 0)
      const diff = Math.floor((today.getTime() - d.getTime()) / 86_400_000)
      if (diff >= 0 && diff < days) buckets[days - 1 - diff]++
    }

    // Top callers
    const counter = new Map<string, { username: string; userId: number; count: number }>()
    for (const t of tasks) {
      const key = String(t.userId)
      const prev = counter.get(key)
      if (prev) prev.count++
      else counter.set(key, { username: displayUserName(t), userId: t.userId, count: 1 })
    }
    const topCallers = [...counter.values()].sort((a, b) => b.count - a.count).slice(0, 5)

    return { count30d: recent.length, successRate, daily: buckets, topCallers }
  }, [tasks])

  function handleFieldChange(fieldName: string, value: unknown) {
    setFormOverrides(prev => {
      const next = { ...prev, [fieldName]: value }
      // Remove keys that match defaults to keep localStorage lean
      if (skill) {
        const field = skill.fields.find(f => f.name === fieldName)
        if (field && field.default !== undefined && value === field.default) {
          delete next[fieldName]
        }
      }
      return next
    })
  }

  function handleFileChange(fieldName: string, fileList: FileList | null) {
    /* 2026-07-31 — 文件夹拖/选进文件框会变成一个几十字节的假 File（不可读），大小显示
       离谱且提交时 fetch 直接抛错只留一句「网络错误」，极具误导。intake 统一做可读性
       探针：读不出第 1 字节 = 文件夹（或已被移走的文件）→ 明确报错并剔除。 */
    const list = fileList ? Array.from(fileList) : []
    void (async () => {
      const ok: File[] = []
      const dirs: string[] = []
      for (const f of list) {
        try {
          await f.slice(0, 1).arrayBuffer()
          ok.push(f)
        } catch {
          dirs.push(f.name)
        }
      }
      if (dirs.length) {
        setError(`「${dirs.join('、')}」是文件夹，无法直接上传——请先压缩成 zip（右键 → 压缩）再上传`)
      }
      setFiles(prev => ({ ...prev, [fieldName]: ok }))
    })()
  }

  async function handlePreSubmit(e: FormEvent) {
    e.preventDefault()
    if (!skill) return
    // 免下载回放：选了历史任务 → 用其已下载产物重出，跳过 ASIN/文件等输入校验
    if (String(formValues['replay_task'] ?? '').trim()) {
      setConfirmOpen(true)
      return
    }
    // Check required fields (schema-driven)
    for (const f of skill.fields) {
      if (f.required && !formValues[f.name] && formValues[f.name] !== 0) {
        setError(`请填写「${f.label}」`)
        return
      }
    }
    // ★列表框错配前置拦截（AGENTS.md §5）：ASIN 框粘了关键词 / 关键词框粘了 ASIN →
    //   提交前硬拦（错配任务跑一段时间才报错 = 浪费时间和配额）。单位口径与
    //   IdentifiedCount 蓝色计数同源：有 input_type 段控的 keywords 框跟段控走。
    for (const f of skill.fields) {
      if (f.type !== 'textarea') continue
      const toggle = f.name === 'keywords' ? String(formValues['input_type'] ?? '') : ''
      const unit = toggle ? (toggle === 'asin' ? 'ASIN' : '关键词') : inferCountUnit(f)
      const mismatch = validateListInput(String(formValues[f.name] ?? ''), unit)
      if (mismatch) {
        setAlertMessage(`「${f.label}」${mismatch}`)
        return
      }
    }
    /* per-skill 提交前校验放这里。原则：**跑起来才会失败、且要烧时间/配额的输入错误，
       必须在提交按钮这一步拦掉**（worker 侧仍要兜底 raise，前端只是体验优化）。例：

         if (skill.name === 'my_skill' && !(formValues['items'] as string || '').trim()) {
           setAlertMessage('请先填写条目列表')
           return
         }
     */
    setError('')
    setConfirmOpen(true)
  }

  async function handleSubmit() {
    if (!skill) return
    setConfirmOpen(false)
    setError('')
    setSubmitting(true)

    try {
      const uploadedFiles: Record<string, string[]> = {}

      for (const field of skill.fileFields) {
        const fieldFiles = files[field.name]
        if (!fieldFiles || fieldFiles.length === 0) continue

        const formData = new FormData()
        formData.append('skill', skill.name)
        for (const f of fieldFiles) formData.append('files', f)

        const uploadRes = await fetch('/api/upload', {
          method: 'POST',
          headers: authHeaders(),
          body: formData,
        })

        if (!uploadRes.ok) {
          const data = await uploadRes.json().catch(() => ({}))
          setError(data.error || '文件上传失败')
          return
        }

        const uploadData = await uploadRes.json() as { files: { name: string }[] }
        uploadedFiles[field.name] = uploadData.files.map(f => f.name)
      }

      const inputParams: Record<string, unknown> = { ...formValues }
      const taskRes = await fetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({
          skill: skill.name,
          title: taskTitle.trim() || undefined,
          inputParams,
          inputFiles: uploadedFiles,
          priority: 'normal',
        }),
      })

      if (!taskRes.ok) {
        const data = await taskRes.json().catch(() => ({}))
        setError(data.error || '创建任务失败')
        return
      }

      const taskData = await taskRes.json() as { id: string }
      router.push(`/tasks/${taskData.id}`)
    } catch {
      setError('网络错误')
    } finally {
      setSubmitting(false)
    }
  }

  /* -------- Loading / Not found states -------- */
  if (skillLoading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <Skeleton height={28} width={240} />
        <Skeleton height={16} width={420} />
        <Skeleton height={300} />
      </div>
    )
  }

  if (!skill) {
    return (
      <Card padded>
        <EmptyState
          icon="alert-circle"
          title="Skill 不存在"
          subtitle={`找不到名为 ${name} 的 Skill`}
          action={<Button variant="secondary" icon="arrow-right" onClick={() => router.push('/')}>返回首页</Button>}
        />
      </Card>
    )
  }

  return (
    <div>
      <PageHeader
        breadcrumb={[
          /* 三段式（2026-07-30 导航重构，对齐 SOP 向导）：末段 pill = 清表单新开一单 */
          { label: 'Skills', href: '/skills' },
          { label: skill.displayName },
          { label: skill.displayName, onClick: () => {
            setFormOverrides({}); setFiles({}); setTaskTitle('')
            setError(''); setAlertMessage(''); setTab('run')
          } },
        ]}
        title={
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 12 }}>
            <span
              aria-hidden
              style={{
                fontSize: 32,
                lineHeight: 1,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 40,
                height: 40,
                flexShrink: 0,
              }}
            >
              {getSkillEmoji(name)}
            </span>
            {skill.displayName}
          </span>
        }
        subtitle={skill.description}
        actions={
          <>
            <Button variant="secondary" icon="star">收藏</Button>
            <Button variant="secondary" icon="file-text" onClick={() => setShowDoc(true)}>查看文档</Button>
          </>
        }
        tabs={[
          { label: '运行', icon: 'play', active: tab === 'run', onClick: () => setTab('run') },
          { label: '历史任务', icon: 'list-checks', badge: tasks.length, active: tab === 'history', onClick: () => setTab('history') },
          { label: '配置', icon: 'settings', active: tab === 'config', onClick: () => setTab('config') },
          { label: '权限', icon: 'shield', active: tab === 'perms', onClick: () => setTab('perms') },
        ]}
      />

      <HowToModal
        open={showDoc}
        onClose={() => setShowDoc(false)}
        displayName={skill.displayName}
        emoji={getSkillEmoji(name)}
        howto={buildHowTo(name, skill.fields, skill.fileFields)}
        overview={exampleTask && hasOverviewPreview(name)
          ? <SkillOverviewPreview skill={name} taskId={exampleTask.id} />
          : null}
      />

      {tab === 'run' && (
        <RunTab
          skill={skill}
          name={name}
          meta={meta}
          isComingSoon={isComingSoon}
          formValues={formValues}
          files={files}
          taskTitle={taskTitle}
          setTaskTitle={setTaskTitle}
          submitting={submitting}
          error={error}
          stats={stats}
          replayUiEnabled={replayUiEnabled}
          replaySources={replaySources}
          handleFieldChange={handleFieldChange}
          handleFileChange={handleFileChange}
          handlePreSubmit={handlePreSubmit}
          handleSubmit={handleSubmit}
          confirmOpen={confirmOpen}
          setConfirmOpen={setConfirmOpen}
          alertMessage={alertMessage}
          setAlertMessage={setAlertMessage}
        />
      )}

      {tab === 'history' && <HistoryTab tasks={tasks} skillDisplay={skill.displayName} />}

      {tab === 'config' && (
        <Card padded>
          <EmptyState
            icon="settings"
            title="配置面板 · Coming Soon"
            subtitle="Skill 全局配置（启用开关、配额、超时、环境变量）将在 P4 阶段开放，仅维护者和管理员可修改。"
          />
        </Card>
      )}

      {tab === 'perms' && (
        <Card padded>
          <EmptyState
            icon="shield"
            title="权限管理 · Coming Soon"
            subtitle="按角色 / 部门设置 Skill 访问权限将在 P4 阶段开放。"
          />
        </Card>
      )}
    </div>
  )
}

/* ============================================================
 * Run tab
 * ============================================================ */

interface StatsBundle {
  count30d: number
  successRate: number
  daily: number[]
  topCallers: { username: string; userId: number; count: number }[]
}

interface RunTabProps {
  skill: SkillDefinition
  name: string
  meta: ReturnType<typeof getSkillMeta>
  isComingSoon: boolean
  formValues: Record<string, unknown>
  files: Record<string, File[]>
  taskTitle: string
  setTaskTitle: (v: string) => void
  submitting: boolean
  error: string
  stats: StatsBundle
  replayUiEnabled: boolean
  replaySources: ReplaySource[]
  handleFieldChange: (name: string, value: unknown) => void
  handleFileChange: (name: string, files: FileList | null) => void
  handlePreSubmit: (e: FormEvent) => void
  handleSubmit: () => void
  confirmOpen: boolean
  setConfirmOpen: (open: boolean) => void
  alertMessage: string
  setAlertMessage: (msg: string) => void
}

/* 「从历史任务重新分析」：选一个已完成的任务，复用它上传的输入 + 当前表单参数跑一遍。 */
function RunTab(props: RunTabProps) {
  const {
    skill, name, meta, isComingSoon,
    formValues, files, taskTitle, setTaskTitle, submitting, error, stats,
    replayUiEnabled, replaySources,
    handleFieldChange, handleFileChange, handlePreSubmit, handleSubmit,
    confirmOpen, setConfirmOpen,
    alertMessage, setAlertMessage,
  } = props

  /* 走两栏表单布局的 skill：左侧大 textarea（列表输入），右侧其余字段 + 文件上传。
     列宽固定在 globals.css 的 `.skill-form-split`（唯一来源，禁 inline 改比例）。 */
  const SPLIT_LAYOUT_SKILLS = new Set([
    'example_export',
  ])
  /* 字段定义保留（程序化调用仍可传）但在表单上隐藏；formValues 仍会带 schema default 提交。 */
  const HIDDEN_FORM_FIELDS: Record<string, Set<string>> = {}
  const hiddenForThis = HIDDEN_FORM_FIELDS[skill.name] ?? new Set<string>()
  /* files-right 变体下，默认所有非 file 字段堆左栏；这里指定哪些提升到右栏（文件卡之上）。 */
  const EXTRA_RIGHT_FIELDS: Record<string, Set<string>> = {}
  const extraRight = EXTRA_RIGHT_FIELDS[skill.name] ?? new Set<string>()
  const useSplitLayout = SPLIT_LAYOUT_SKILLS.has(skill.name)
  /* split 布局下「哪个字段是左侧大 textarea」。不登记 = split 退化。 */
  const splitTextareaName: Record<string, string> = {
    example_export: 'items',
  }
  /* files-right 变体：右栏**只**放文件上传，所有非 file 字段堆在左栏大 textarea 之下。
     多文件 + 长中文标签的场景用它；其余用经典 split。 */
  const FILES_RIGHT_ONLY_SKILLS = new Set<string>([])
  const filesOnlyRight = FILES_RIGHT_ONLY_SKILLS.has(skill.name)
  const hideSubmitMeta = false
  const restrictMonthsToNearly = false
  const bigTextareaFieldName = splitTextareaName[skill.name]
  const bigTextareaField = useSplitLayout
    ? skill.fields.find(f => f.name === bigTextareaFieldName)
    : undefined
  const leftSideFields = useSplitLayout && filesOnlyRight
    ? skill.fields.filter(f =>
        f.name !== bigTextareaFieldName
        && !hiddenForThis.has(f.name)
        && !extraRight.has(f.name))
    : []
  // 高级参数收进默认折叠区，保持默认视图清爽
  const leftBasicFields = leftSideFields.filter(f => !f.advanced)
  const leftAdvancedFields = leftSideFields.filter(f => f.advanced)
  const rightSideFields = useSplitLayout
    ? (filesOnlyRight
        ? skill.fields.filter(f => extraRight.has(f.name) && !hiddenForThis.has(f.name))
        : skill.fields.filter(f => f.name !== bigTextareaFieldName && !hiddenForThis.has(f.name)))
    : skill.fields.filter(f => !hiddenForThis.has(f.name))
  const rightBasicFields = rightSideFields.filter(f => !f.advanced)
  const rightAdvancedFields = rightSideFields.filter(f => f.advanced)

  return (
    <div className="grid-side-mobile-stack" style={{ display: 'grid', gridTemplateColumns: '1fr 280px', gap: 20 }}>
      {/* LEFT */}
      <div>

        {isComingSoon ? (
          <Card padded>
            <EmptyState
              icon="sparkles"
              title="此 Skill 正在开发中，敬请期待 (P4)"
              subtitle={skill.description}
            />
          </Card>
        ) : (
          <Card padded>
            <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 4 }}>运行参数</h3>
            <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 16 }}>
              填写参数后提交。任务将进入排队，可在「任务」页面查看进度。
            </p>

            <form onSubmit={handlePreSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {replayUiEnabled && (
                <div style={{
                  padding: 12,
                  background: 'var(--surface-2)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-sm)',
                }}>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 500, marginBottom: 6 }}>
                    🧪 复用历史任务
                    <span style={{ color: 'var(--text-subtle)', fontWeight: 400 }}>（免下载 · 本地测试）</span>
                  </label>
                  <ReplayPicker
                    value={String(formValues['replay_task'] ?? '')}
                    sources={replaySources}
                    onChange={(id) => handleFieldChange('replay_task', id)}
                  />
                  <p style={{ fontSize: 11, color: 'var(--text-subtle)', marginTop: 4, lineHeight: 1.5 }}>
                    选一个过往完成任务 → 用它已下载的数据重出产物（跳过下载）。ASIN 框可留空。
                  </p>
                </div>
              )}
              {/* Task name — saved to DB so user can find this task later in the list. */}
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 500, marginBottom: 6 }}>
                  任务名称 <span style={{ color: 'var(--text-subtle)', fontWeight: 400 }}>（选填，用于历史记录区分）</span>
                </label>
                <input
                  type="text"
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder={`例如：${skill.displayName} - 2026年5月批次`}
                  maxLength={200}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    fontSize: 13,
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--surface)',
                    color: 'var(--text)',
                    outline: 'none',
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              {useSplitLayout && bigTextareaField ? (
                <div className="skill-form-split">
                  {/* 左侧：大 textarea + 可选的小字段堆叠（files-right 变体下用） */}
                  <div className="skill-form-split__left">
                    <SkillFormField
                      field={bigTextareaField}
                      value={formValues[bigTextareaField.name]}
                      onChange={(v) => handleFieldChange(bigTextareaField.name, v)}
                      bigRows={12}
                      inputType={typeof formValues['input_type'] === 'string' ? formValues['input_type'] as string : undefined}
                    />
                    {filesOnlyRight && leftBasicFields.map(field => (
                      <SkillFormField
                        key={field.name}
                        field={field}
                        value={formValues[field.name]}
                        onChange={(v) => handleFieldChange(field.name, v)}
                      />
                    ))}
                    {filesOnlyRight && leftAdvancedFields.length > 0 && (
                      <AdvancedFieldsSection
                        fields={leftAdvancedFields}
                        formValues={formValues}
                        onChange={handleFieldChange}
                      />
                    )}
                  </div>
                  {/* 右侧 280px：经典 variant 是「小字段+文件」，files-right variant 仅文件 */}
                  <div className="skill-form-split__right">
                    {rightBasicFields.map(field => (
                      <SkillFormField
                        key={field.name}
                        field={field}
                        value={formValues[field.name]}
                        onChange={(v) => handleFieldChange(field.name, v)}
                        restrictMonthsToNearly={field.name === 'months' && restrictMonthsToNearly}
                      />
                    ))}
                    {rightAdvancedFields.length > 0 && (
                      <AdvancedFieldsSection
                        fields={rightAdvancedFields}
                        formValues={formValues}
                        onChange={handleFieldChange}
                      />
                    )}
                    {(skill.fileFields ?? []).map(field => (
                      <FileFieldDrop
                        key={field.name}
                        field={field}
                        files={files[field.name] ?? []}
                        onChange={(fl) => handleFileChange(field.name, fl)}
                      />
                    ))}
                  </div>
                </div>
              ) : (
                <>
                  {skill.fields.map(field => (
                    <SkillFormField
                      key={field.name}
                      field={field}
                      value={formValues[field.name]}
                      onChange={(v) => handleFieldChange(field.name, v)}
                    />
                  ))}

                  {(skill.fileFields ?? []).map(field => (
                    <FileFieldDrop
                      key={field.name}
                      field={field}
                      files={files[field.name] ?? []}
                      onChange={(fl) => handleFileChange(field.name, fl)}
                    />
                  ))}
                </>
              )}

              {error && (
                <div style={{
                  padding: '8px 12px',
                  background: 'var(--danger-soft)',
                  color: 'var(--danger)',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: 12.5,
                }}>
                  {error}
                </div>
              )}

              <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 12,
                flexWrap: 'wrap',
                paddingTop: 12,
                borderTop: '1px solid var(--border-subtle)',
              }}>
                {!hideSubmitMeta && (
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '4px 8px',
                    minWidth: 0,
                    fontSize: 11.5,
                    lineHeight: 1.45,
                    color: 'var(--text-subtle)',
                  }}>
                    {meta.cost && (
                      <span style={{ whiteSpace: 'nowrap' }}>
                        成本 <b style={{ color: 'var(--text)' }}>{meta.cost}</b>
                      </span>
                    )}
                    <span style={{ whiteSpace: 'nowrap' }}>
                      运行时 {RUNTIME_LABELS[meta.runtime]}
                    </span>
                  </div>
                )}
                <div style={{ display: 'flex', gap: 8, marginLeft: 'auto' }}>
                  <Button type="submit" variant="primary" icon="play" loading={submitting} disabled={submitting}>
                    {submitting ? '提交中...' : '提交任务'}
                  </Button>
                </div>
              </div>
            </form>
          </Card>
        )}
      </div>

      {/* RIGHT — sidebar */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <Card padded>
          <SidebarTitle>关于此 Skill</SidebarTitle>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12.5 }}>
            <KvRow k="内部 ID" v={<span className="mono" style={{ fontSize: 11.5 }}>{name}</span>} />
            {meta.version && <KvRow k="版本" v={<span className="mono">{meta.version}</span>} />}
            <KvRow k="运行时" v={<Badge color={RUNTIME_COLORS[meta.runtime]} size="sm">{RUNTIME_LABELS[meta.runtime]}</Badge>} />
            {meta.cost && <KvRow k="成本" v={meta.cost} />}
            <KvRow k="状态" v={
              meta.comingSoon
                ? <Badge color="warning" size="sm">即将上线</Badge>
                : <Badge color="success" size="sm" dot>已上线</Badge>
            } />
            {meta.beta && <KvRow k="阶段" v={<Badge color="warning" size="sm">Beta</Badge>} />}
          </div>
        </Card>

        <Card padded>
          <SidebarTitle>近 30 天</SidebarTitle>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
            <div>
              <div className="mono" style={{ fontSize: 22, fontWeight: 600, letterSpacing: '-0.02em' }}>
                {stats.count30d}
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>调用次数</div>
            </div>
            <div>
              <div className="mono" style={{
                fontSize: 22, fontWeight: 600, letterSpacing: '-0.02em',
                color: stats.successRate >= 80 ? 'var(--success)' : stats.successRate >= 50 ? 'var(--warning)' : 'var(--danger)',
              }}>
                {stats.count30d === 0 ? '—' : `${stats.successRate.toFixed(0)}%`}
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>成功率</div>
            </div>
          </div>
          {stats.daily.some(v => v > 0) ? (
            <MiniBars data={stats.daily} width={232} height={32} color="var(--primary)" />
          ) : (
            <div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>近 14 天无调用</div>
          )}
        </Card>

        <Card padded>
          <SidebarTitle>调用最多 5 人</SidebarTitle>
          {stats.topCallers.length === 0 ? (
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>暂无调用记录</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {stats.topCallers.map(u => (
                <div key={u.userId} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Avatar user={{ username: u.username }} size={22} />
                  <span style={{ flex: 1, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {u.username}
                  </span>
                  <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>{u.count} 次</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Confirmation dialog */}
      {confirmOpen && (
        <div
          style={{
            position: 'fixed', inset: 0, zIndex: 100,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: 'rgba(0,0,0,0.4)', backdropFilter: 'blur(4px)',
          }}
          onClick={() => setConfirmOpen(false)}
        >
          <div
            style={{
              background: 'var(--surface)', borderRadius: 'var(--radius)',
              border: '1px solid var(--border)', boxShadow: 'var(--shadow-lg)',
              padding: 24, width: 380, maxWidth: '90vw',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ fontSize: 15, fontWeight: 600, marginBottom: 8 }}>确认提交任务</h3>
            <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 16 }}>
              即将提交「{skill.displayName}」任务，提交后不可修改参数。
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 16, fontSize: 12.5 }}>
              {skill.fields.filter(f => !hiddenForThis.has(f.name)).map(f => {
                const v = formValues[f.name]
                if (v === undefined || v === '') return null
                const display = formatSkillFieldValue(f, v)
                return (
                  <div key={f.name} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <span style={{ color: 'var(--text-muted)', flexShrink: 0 }}>{f.label}</span>
                    <span style={{ color: 'var(--text)', textAlign: 'right', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 200 }}>{display}</span>
                  </div>
                )
              })}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button variant="secondary" onClick={() => setConfirmOpen(false)}>取消</Button>
              <Button variant="primary" icon="play" loading={submitting} disabled={submitting} onClick={handleSubmit}>
                {submitting ? '提交中...' : '确认提交'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* 校验提示（居中 Modal，与全站弹窗同款） */}
      <Modal
        open={!!alertMessage}
        onClose={() => setAlertMessage('')}
        align="center"
        title="缺少必填项"
        width={380}
        footer={
          <Button variant="primary" onClick={() => setAlertMessage('')}>知道了</Button>
        }
      >
        <p style={{ fontSize: 13, color: 'var(--text)', lineHeight: 1.6 }}>{alertMessage}</p>
      </Modal>
    </div>
  )
}

function SidebarTitle({ children }: { children: React.ReactNode }) {
  return (
    <h4 style={{
      fontSize: 11.5, fontWeight: 600, color: 'var(--text-muted)',
      textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 10,
    }}>
      {children}
    </h4>
  )
}

function KvRow({ k, v }: { k: React.ReactNode; v: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
      <span style={{ color: 'var(--text-muted)', flexShrink: 0 }}>{k}</span>
      <span style={{ color: 'var(--text)', textAlign: 'right', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{v}</span>
    </div>
  )
}

/* ============================================================
 * 多板块工作台版式（三栏）
 * 市场数据(MARKET) / 尺寸数据(DIM TAG) / 最高成本(MAX COST)，可多选。
 * boards = 纳入板块的单一真源；各板块 config 独立持久化。
 * ============================================================ */

function AdvancedFieldsSection({ fields, formValues, onChange }: {
  fields: SkillField[]
  formValues: Record<string, unknown>
  onChange: (name: string, value: unknown) => void
}) {
  const [open, setOpen] = useState(true)  // 默认展开（用户定稿 2026-07-02）
  const gridFields = fields.filter(f => f.type !== 'boolean')
  const boolFields = fields.filter(f => f.type === 'boolean')
  return (
    <div style={{
      marginTop: 8,
      background: 'var(--surface-2)',
      border: '1px solid var(--border-strong)',
      borderRadius: 'var(--radius-sm)',
      padding: '10px 14px',
    }}>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        style={{
          display: 'flex', alignItems: 'center', gap: 6, background: 'none', border: 'none',
          cursor: 'pointer', color: 'var(--primary)', fontSize: 12, fontWeight: 600, padding: 0,
        }}
      >
        <Icon name={open ? 'chevron-down' : 'chevron-right'} size={14} />
        高级设置（默认无需改）
      </button>
      {open && (
        <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {gridFields.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px 16px' }}>
              {gridFields.map(f => (
                <SkillFormField key={f.name} field={f} value={formValues[f.name]}
                  onChange={(v) => onChange(f.name, v)} />
              ))}
            </div>
          )}
          {boolFields.map(f => (
            <SkillFormField key={f.name} field={f} value={formValues[f.name]}
              onChange={(v) => onChange(f.name, v)} />
          ))}
        </div>
      )}
    </div>
  )
}

interface SkillFormFieldProps {
  field: SkillField
  value: unknown
  onChange: (value: unknown) => void
  bigRows?: number
  /* 某些模式下后端会忽略月份 → UI 把 month_multi 锁死到「近 30 天」单选。 */
  restrictMonthsToNearly?: boolean
  /* 有 input_type 单选的 skill：把大 textarea 的计数单位按模式切换
     （'asin'→ASIN、'keyword'→关键词），覆盖 inferCountUnit。undefined = 不覆盖，走字段推断。 */
  inputType?: string
}

function SkillFormField({ field, value, onChange, bigRows, restrictMonthsToNearly, inputType }: SkillFormFieldProps) {
  const labelNode = (
    <>
      {field.label}
      {field.required && <span style={{ color: 'var(--danger)', marginLeft: 2 }}>*</span>}
    </>
  )

  switch (field.type) {
    case 'text':
      return (
        <Input
          label={labelNode}
          value={(value as string | undefined) ?? ''}
          placeholder={field.placeholder}
          hint={field.description}
          required={field.required}
          onChange={(e: ChangeEvent<HTMLInputElement>) => onChange(e.target.value)}
        />
      )
    case 'number':
      return (
        <Input
          label={labelNode}
          type="number"
          value={value === undefined || value === null ? '' : String(value)}
          placeholder={field.placeholder}
          hint={field.description}
          required={field.required}
          onChange={(e: ChangeEvent<HTMLInputElement>) => onChange(e.target.value === '' ? undefined : Number(e.target.value))}
        />
      )
    case 'textarea': {
      const text = (value as string | undefined) ?? ''
      // input_type 单选存在时按模式定计数单位（ASIN 抓信息→ASIN、关键词找竞品→关键词）；否则按字段推断。
      const unit = inputType ? (inputType === 'asin' ? 'ASIN' : '关键词') : inferCountUnit(field)
      const count = unit ? countByUnit(text, unit) : null
      return (
        <Textarea
          label={labelNode}
          value={text}
          placeholder={field.placeholder}
          hint={
            unit !== null
              ? <IdentifiedCount count={count ?? 0} unit={unit} suffix={field.description} />
              : field.description
          }
          rows={bigRows}
          onChange={(e) => onChange(e.target.value)}
        />
      )
    }
    case 'month_multi':
      return (
        <MonthMultiSelectField
          label={labelNode}
          value={Array.isArray(value) ? value.map(String) : []}
          onChange={onChange}
          hint={field.description}
          restrictToNearly={restrictMonthsToNearly}
          latelyChips={field.latelyChips}
          earliestMonth={field.earliestMonth}
          chipsOnly={field.chipsOnly}
        />
      )
    case 'select':
      return (
        <Select
          label={labelNode}
          value={(value as string | undefined) ?? ''}
          placeholder={field.required ? undefined : '请选择'}
          hint={field.description}
          options={field.options ?? []}
          onChange={(e) => onChange(e.target.value)}
        />
      )
    case 'radio':
      if (field.name === 'platform') {
        return (
          <PlatformChoiceField
            label={labelNode}
            value={(value as string | undefined) ?? ''}
            onChange={onChange}
            hint={field.description}
          />
        )
      }
      return (
        <div>
          <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--text)', marginBottom: 6 }}>{labelNode}</div>
          <div style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
            {(field.options ?? []).map(opt => {
              const selected = String(value ?? '') === opt.value
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onChange(opt.value)}
                  style={{
                    ...optionColors(selected),
                    height: 34,
                    padding: '0 14px',
                    fontSize: 13,
                    borderRadius: 'var(--radius-sm)',
                    transition: 'all 120ms',
                  }}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>
          {field.description && <div style={{ fontSize: 11, color: 'var(--text-subtle)', marginTop: 4 }}>{field.description}</div>}
        </div>
      )
    case 'boolean':
      return (
        <div>
          <Switch
            checked={!!value}
            label={labelNode}
            onChange={(next) => onChange(next)}
          />
        </div>
      )
    default:
      return null
  }
}

function formatSkillFieldValue(field: SkillField, value: unknown): string {
  if (field.type === 'boolean') return value ? '是' : '否'
  if (Array.isArray(value)) return value.join(', ')
  return String(value)
}

function PlatformChoiceField({
  label,
  value,
  onChange,
  hint,
}: {
  label: React.ReactNode
  value: string
  onChange: (value: unknown) => void
  hint?: React.ReactNode
}) {
  /* 「选数据源 / 选通道」类字段的卡片式选择器（`type: 'platform_choice'`）。
     按项目改这里的选项即可；两项以上会自动排成网格。 */
  const options = [
    {
      value: 'primary',
      label: '主通道',
      badge: '推荐',
      icon: 'zap',
      accent: '#06b6d4',
      soft: 'color-mix(in oklch, #06b6d4 16%, transparent)',
      description: '默认数据源',
    },
    {
      value: 'secondary',
      label: '备用通道',
      badge: '备用',
      icon: 'trending-up',
      accent: '#f97316',
      soft: 'color-mix(in oklch, #f97316 16%, transparent)',
      description: '主通道不可用时的回退',
    },
  ] as const

  return (
    <div>
      <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--text)', marginBottom: 8 }}>{label}</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
        {options.map(opt => {
          const selected = value === opt.value
          return (
            <button
              key={opt.value}
              type="button"
              aria-pressed={selected}
              onClick={() => onChange(opt.value)}
              style={{
                minHeight: 76,
                padding: '11px 12px',
                borderRadius: 'var(--radius-sm)',
                border: `1.5px solid ${selected ? opt.accent : 'var(--option-border)'}`,
                background: selected ? opt.soft : 'var(--option-unselected)',
                color: selected ? opt.accent : 'var(--text)',
                boxShadow: selected ? `0 0 0 3px color-mix(in oklch, ${opt.accent} 14%, transparent)` : 'none',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-start',
                justifyContent: 'space-between',
                gap: 8,
                transition: 'border-color 140ms, background 140ms, box-shadow 140ms, transform 140ms',
                textAlign: 'left',
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: 8 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 13, fontWeight: 700 }}>
                  <Icon name={opt.icon} size={15} />
                  {opt.label}
                </span>
                {selected && <Icon name="check-circle" size={15} />}
              </span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <span style={{
                  fontSize: 10.5,
                  fontWeight: 700,
                  color: selected ? opt.accent : 'var(--text-subtle)',
                  background: selected ? 'var(--surface)' : 'var(--option-unselected)',
                  border: '1px solid color-mix(in oklch, currentColor 22%, transparent)',
                  borderRadius: 999,
                  padding: '2px 6px',
                }}>
                  {opt.badge}
                </span>
                <span style={{ fontSize: 11.5, color: selected ? opt.accent : 'var(--text-muted)' }}>
                  {opt.description}
                </span>
              </span>
            </button>
          )
        })}
      </div>
      {hint && <div style={{ fontSize: 11, color: 'var(--text-subtle)', marginTop: 6 }}>{hint}</div>}
    </div>
  )
}

function buildMonthGroups(earliestMonth?: string) {
  const now = new Date()
  const currentYear = now.getFullYear()
  const currentMonth = now.getMonth() + 1
  const lastCompleted = currentYear * 12 + currentMonth - 1
  // Default floor = 近 36 个月；earliestMonth ('YYYY-MM') 提供时改用它（如 sif 的 2024-01）。
  let firstSupported = lastCompleted - 35
  let earliestYear = currentYear - 3
  const m = earliestMonth ? /^(\d{4})-(\d{2})$/.exec(earliestMonth) : null
  if (m) {
    firstSupported = Number(m[1]) * 12 + Number(m[2])
    earliestYear = Number(m[1])
  }
  const groups: { year: number; months: { value: string; label: string; disabled?: boolean }[] }[] = []
  for (let year = currentYear; year >= earliestYear; year -= 1) {
    const months = []
    for (let month = 12; month >= 1; month -= 1) {
      const monthIndex = year * 12 + month
      const disabled = monthIndex > lastCompleted || monthIndex < firstSupported
      const value = `${year}${String(month).padStart(2, '0')}`
      months.push({ value, label: `${month}月`, disabled })
    }
    groups.push({ year, months })
  }
  return groups
}

function MonthMultiSelectField({
  label,
  value,
  onChange,
  hint,
  restrictToNearly,
  latelyChips,
  earliestMonth,
  chipsOnly,
}: {
  label: React.ReactNode
  value: string[]
  onChange: (value: unknown) => void
  hint?: React.ReactNode
  restrictToNearly?: boolean
  latelyChips?: { value: string; label: string }[]
  earliestMonth?: string
  chipsOnly?: boolean
}) {
  const groups = useMemo(() => buildMonthGroups(earliestMonth), [earliestMonth])
  // latelyChips 提供时（如 sif 的 最近7天/最近30天）渲染这组 chip；否则默认单个「近 30 天」(nearly)。
  const chips = latelyChips ?? [{ value: 'nearly', label: '近 30 天' }]
  const selected = new Set(value)

  /* 后端忽略 months 的模式下，UI 把月份锁死到「近 30 天」。
     若当前值不是恰好 ['nearly']（例如从关键词模式切过来、或 localStorage 残留多月），
     纠正回 ['nearly']。用 effect 避免 render 期间 setState。 */
  useEffect(() => {
    if (restrictToNearly && !(value.length === 1 && value[0] === 'nearly')) {
      onChange(['nearly'])
    }
  }, [restrictToNearly, value, onChange])

  if (restrictToNearly) {
    return (
      <div>
        <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--text)', marginBottom: 8 }}>{label}</div>
        <div
          style={{
            width: '100%',
            minHeight: 40,
            borderRadius: 'var(--radius-sm)',
            border: '1.5px solid #f97316',
            background: 'color-mix(in oklch, #f97316 18%, transparent)',
            color: '#f97316',
            fontSize: 13,
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
          }}
        >
          <Icon name="check-circle" size={14} />
          近 30 天
        </div>
        <div style={{ fontSize: 11, color: 'var(--text-subtle)', marginTop: 6, lineHeight: 1.45 }}>
          ASIN 模式仅抓近 30 天信息，月份固定为「近 30 天」。
        </div>
      </div>
    )
  }
  const toggle = (month: string) => {
    const next = selected.has(month)
      ? value.filter((v) => v !== month)
      : [...value, month]
    onChange(next)
  }
  const selectYear = (months: { value: string; disabled?: boolean }[]) => {
    const enabled = months.filter((m) => !m.disabled).map((m) => m.value)
    const allSelected = enabled.every((m) => selected.has(m))
    const next = allSelected
      ? value.filter((m) => !enabled.includes(m))
      : [...value, ...enabled.filter((m) => !selected.has(m))]
    onChange(next)
  }

  return (
    <div>
      <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--text)', marginBottom: 8 }}>{label}</div>
      <div style={{
        border: '1px solid var(--border)',
        borderRadius: 'var(--radius)',
        padding: 10,
        background: 'var(--surface-2)',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}>
        <div style={{ display: 'flex', gap: 8 }}>
          {chips.map((chip) => {
            const on = selected.has(chip.value)
            return (
              <button
                key={chip.value}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(chip.value)}
                style={{
                  flex: 1,
                  minHeight: 40,
                  borderRadius: 'var(--radius-sm)',
                  border: `1.5px solid ${on ? '#f97316' : 'var(--border-strong)'}`,
                  background: on ? 'color-mix(in oklch, #f97316 18%, transparent)' : 'var(--surface)',
                  color: on ? '#f97316' : 'var(--text)',
                  fontSize: 13,
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  whiteSpace: 'nowrap',
                }}
              >
                <Icon name={on ? 'check-circle' : 'clock'} size={14} />
                {chip.label}
              </button>
            )
          })}
        </div>
        {!chipsOnly && groups.map((group) => {
          const enabled = group.months.filter((m) => !m.disabled)
          const allSelected = enabled.length > 0 && enabled.every((m) => selected.has(m.value))
          return (
            <div key={group.year} style={{ display: 'grid', gridTemplateColumns: '46px minmax(0, 1fr)', gap: 8, alignItems: 'start' }}>
              <button
                type="button"
                onClick={() => selectYear(group.months)}
                style={{
                  height: 30,
                  borderRadius: 'var(--radius-sm)',
                  border: `1px solid ${allSelected ? '#0ea5e9' : 'var(--border-strong)'}`,
                  background: allSelected ? 'color-mix(in oklch, #0ea5e9 16%, transparent)' : 'var(--surface)',
                  color: allSelected ? '#0ea5e9' : 'var(--text-muted)',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {String(group.year).slice(2)}年
              </button>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, minmax(42px, 1fr))', gap: 6 }}>
                {group.months.map((month) => {
                  const isSelected = selected.has(month.value)
                  return (
                    <button
                      key={month.value}
                      type="button"
                      disabled={month.disabled}
                      aria-pressed={isSelected}
                      onClick={() => toggle(month.value)}
                      style={{
                        height: 30,
                        borderRadius: 'var(--radius-sm)',
                        border: `1px solid ${isSelected ? '#22c55e' : 'var(--option-border)'}`,
                        background: month.disabled
                          ? 'var(--surface-3)'
                          : isSelected
                            ? 'color-mix(in oklch, #22c55e 18%, transparent)'
                            : 'var(--surface)',
                        color: month.disabled ? 'var(--text-subtle)' : isSelected ? '#16a34a' : 'var(--text)',
                        fontSize: 12,
                        fontWeight: isSelected ? 700 : 500,
                        cursor: month.disabled ? 'not-allowed' : 'pointer',
                        opacity: month.disabled ? 0.45 : 1,
                      }}
                    >
                      {month.label}
                    </button>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr) auto',
        alignItems: 'start',
        gap: 8,
        marginTop: 6,
      }}>
        <div style={{
          fontSize: 11,
          lineHeight: 1.45,
          color: 'var(--text-subtle)',
          minWidth: 0,
          overflowWrap: 'anywhere',
        }}>
          {hint}
        </div>
        <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)', flexShrink: 0 }}>
          已选 {value.length}
        </div>
      </div>
    </div>
  )
}

interface FileFieldDropProps {
  field: FileField
  files: File[]
  onChange: (files: FileList | null) => void
}

function FileFieldDrop({ field, files, onChange }: FileFieldDropProps) {
  const [drag, setDrag] = useState(false)
  const folderRef = useRef<HTMLInputElement>(null)

  const acceptExts = (field.accept ?? '').split(',')
    .map((s) => s.trim().toLowerCase()).filter((s) => s.startsWith('.'))
  const matchesAccept = (name: string) =>
    acceptExts.length === 0 || acceptExts.some((ext) => name.toLowerCase().endsWith(ext))

  /* 追加合并（按 名称:大小 去重）——文件夹展开/多次拖放是「往里加」，不是覆盖 */
  function mergeFiles(add: File[]) {
    const dt = new DataTransfer()
    const seen = new Set(files.map((f) => `${f.name}:${f.size}`))
    for (const f of files) dt.items.add(f)
    for (const f of add) {
      const k = `${f.name}:${f.size}`
      if (!seen.has(k)) { seen.add(k); dt.items.add(f) }
    }
    onChange(dt.files)
  }

  function onDrop(e: React.DragEvent<HTMLLabelElement>) {
    e.preventDefault()
    setDrag(false)
    const entries = entriesFromDragEvent(e)
    if (entries.some((en) => en.isDirectory)) {
      /* 拖进来的是文件夹 → 递归展开收下所有符合 accept 的文件 */
      void (async () => {
        const all: File[] = []
        for (const en of entries) all.push(...await filesFromEntry(en))
        mergeFiles(all.filter((f) => matchesAccept(f.name)))
      })()
      return
    }
    mergeFiles(Array.from(e.dataTransfer.files).filter((f) => matchesAccept(f.name)))
  }

  function removeFile(index: number) {
    const dt = new DataTransfer()
    files.forEach((f, i) => { if (i !== index) dt.items.add(f) })
    onChange(dt.files)
  }

  function clearAll() {
    onChange(new DataTransfer().files)
  }

  return (
    <label style={{ display: 'block' }}
      onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
      onDragLeave={() => setDrag(false)}
      onDrop={onDrop}
    >
      <div style={{ fontSize: 12, fontWeight: 500, marginBottom: 6, color: 'var(--text)' }}>{field.label}</div>
      <div style={{
        border: `1.5px dashed ${drag ? 'var(--primary)' : 'var(--border-strong)'}`,
        background: drag ? 'var(--primary-soft)' : 'var(--surface-2)',
        borderRadius: 'var(--radius)',
        padding: 18,
        textAlign: 'center',
        color: 'var(--text-muted)',
        transition: 'all 150ms',
        cursor: 'pointer',
      }}>
        <Icon name="upload" size={20} style={{ color: 'var(--text-subtle)', marginBottom: 6 }} />
        <div style={{ fontSize: 13, color: 'var(--text)', marginBottom: 4 }}>
          {files.length > 0
            ? <>已选择 <b>{files.length}</b> 个文件</>
            : <>拖放文件或<span style={{ color: 'var(--primary)' }}> 点击上传</span></>
          }
        </div>
        <div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>
          支持 {field.accept}{field.multiple ? ' · 可多选' : ''}
          {field.multiple && (
            <>
              {' · 可拖入整个文件夹，或 '}
              <button
                type="button"
                onClick={(e) => { e.preventDefault(); e.stopPropagation(); folderRef.current?.click() }}
                style={{
                  background: 'transparent', border: 'none', padding: 0,
                  color: 'var(--primary)', fontSize: 11, cursor: 'pointer', fontWeight: 600,
                }}
              >选择文件夹</button>
            </>
          )}
        </div>
        <input
          type="file"
          accept={field.accept}
          multiple={field.multiple}
          onChange={(e) => onChange(e.target.files)}
          style={{ display: 'none' }}
        />
        <input
          ref={folderRef}
          type="file"
          multiple
          {...({ webkitdirectory: '' } as Record<string, string>)}
          onChange={(e) => {
            const picked = Array.from(e.target.files ?? [])
              .filter((f) => matchesAccept(f.name) && !f.name.startsWith('._'))
            mergeFiles(picked)
            if (folderRef.current) folderRef.current.value = ''
          }}
          style={{ display: 'none' }}
        />
      </div>
      {files.length > 0 && (
        <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
          {/* Header row: count + clear-all link. Stops propagation so clicking 清空
              doesn't re-trigger the file picker (label wraps everything). */}
          <div
            onClick={(e) => e.preventDefault()}
            style={{
              display: 'flex', justifyContent: 'space-between', alignItems: 'center',
              fontSize: 11, color: 'var(--text-subtle)', padding: '0 4px',
            }}>
            <span>{files.length} 个文件</span>
            <button
              type="button"
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); clearAll() }}
              style={{
                background: 'transparent', border: 'none',
                color: 'var(--danger)', fontSize: 11, cursor: 'pointer',
                padding: '2px 6px', borderRadius: 'var(--radius-xs)',
              }}
              onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--danger-soft)' }}
              onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent' }}
            >清空全部</button>
          </div>
          {/* 限高滚动（2026-07-31 用户定稿：多图上传不许把工作区拉成长图） */}
          <div style={{ maxHeight: 176, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
          {files.map((f, i) => (
            <div key={i}
              onClick={(e) => e.preventDefault()}
              style={{
                fontSize: 12, padding: '4px 4px 4px 10px',
                background: 'var(--surface-3)', borderRadius: 'var(--radius-xs)',
                display: 'flex', alignItems: 'center', gap: 8,
              }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0, flex: 1 }}>
                <Icon name="file" size={12} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.name}</span>
              </span>
              <span className="mono" style={{ color: 'var(--text-subtle)', flexShrink: 0 }}>{formatBytes(f.size)}</span>
              <button
                type="button"
                title="移除该文件"
                onClick={(e) => { e.preventDefault(); e.stopPropagation(); removeFile(i) }}
                style={{
                  background: 'transparent', border: 'none',
                  color: 'var(--text-subtle)', cursor: 'pointer',
                  padding: 4, borderRadius: 'var(--radius-xs)',
                  display: 'inline-flex', alignItems: 'center',
                  flexShrink: 0,
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'var(--danger-soft)'
                  e.currentTarget.style.color = 'var(--danger)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'transparent'
                  e.currentTarget.style.color = 'var(--text-subtle)'
                }}
              >
                <Icon name="x" size={12} />
              </button>
            </div>
          ))}
          </div>
        </div>
      )}
    </label>
  )
}

/* ============================================================
 * History tab
 * ============================================================ */

function HistoryTab({ tasks, skillDisplay }: { tasks: TaskWithUser[]; skillDisplay: string }) {
  const router = useRouter()

  if (tasks.length === 0) {
    return (
      <Card padded>
        <EmptyState
          icon="inbox"
          title="暂无历史任务"
          subtitle="该 Skill 还没有任何任务记录"
        />
      </Card>
    )
  }

  return (
    <Card padded={false}>
      <div className="app-table-scroll">
      <table style={{ width: '100%', minWidth: 640, fontSize: 13, borderCollapse: 'collapse' }}>
        <thead>
          <tr style={{
            background: 'var(--surface-2)',
            borderBottom: '1px solid var(--border)',
            color: 'var(--text-muted)',
            textAlign: 'left',
          }}>
            {/* v2.3.1 — 任务名列加在最前面（客户给任务起的名字最关键）。
                title 留空时回退到 skill displayName，再回退到 task ID。 */}
            <th style={{ padding: '10px 16px', fontWeight: 500, fontSize: 12 }}>任务名</th>
            <th style={{ padding: '10px 16px', fontWeight: 500, fontSize: 12 }}>任务 ID</th>
            <th style={{ padding: '10px 16px', fontWeight: 500, fontSize: 12 }}>状态</th>
            <th style={{ padding: '10px 16px', fontWeight: 500, fontSize: 12 }}>用户</th>
            <th style={{ padding: '10px 16px', fontWeight: 500, fontSize: 12 }}>创建时间</th>
            <th style={{ padding: '10px 16px', fontWeight: 500, fontSize: 12 }}>耗时</th>
            <th style={{ padding: '10px 16px', fontWeight: 500, fontSize: 12, textAlign: 'right' }}>操作</th>
          </tr>
        </thead>
        <tbody>
          {tasks.map((t, i) => {
            const dur = t.startedAt && t.finishedAt
              ? Math.round((new Date(t.finishedAt).getTime() - new Date(t.startedAt).getTime()) / 1000)
              : null
            const displayName = t.title?.trim() || skillDisplay || t.id
            return (
              <tr
                key={t.id}
                style={{
                  borderBottom: i === tasks.length - 1 ? 'none' : '1px solid var(--border-subtle)',
                  cursor: 'pointer',
                }}
                onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--surface-2)' }}
                onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent' }}
                onClick={() => router.push(`/tasks/${t.id}`)}
              >
                <td style={{ padding: '12px 16px' }}>
                  <span style={{
                    fontSize: 13, fontWeight: 500, color: 'var(--text)',
                    display: 'inline-block', maxWidth: 280,
                    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                    verticalAlign: 'middle',
                  }} title={displayName}>{displayName}</span>
                  {!t.title && (
                    <span style={{ fontSize: 10.5, color: 'var(--text-subtle)', marginLeft: 6 }}>
                      （未命名）
                    </span>
                  )}
                </td>
                <td style={{ padding: '12px 16px' }}>
                  <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-subtle)' }}>{t.id}</span>
                </td>
                <td style={{ padding: '12px 16px' }}>
                  <StatusPill status={t.status} size="sm" />
                </td>
                <td style={{ padding: '12px 16px' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Avatar user={{ name: t.name, username: t.username ?? `u${t.userId}` }} size={20} />
                    <span style={{ fontSize: 12.5 }}>{displayUserName(t)}</span>
                  </span>
                </td>
                <td style={{ padding: '12px 16px', color: 'var(--text-muted)', fontSize: 12.5 }}>
                  {fmt(t.createdAt)}
                </td>
                <td style={{ padding: '12px 16px', color: 'var(--text-muted)', fontSize: 12.5 }}>
                  <span className="mono">{dur != null ? `${dur}s` : '—'}</span>
                </td>
                <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                  <Button
                    size="sm"
                    variant="ghost"
                    iconRight="chevron-right"
                    onClick={(e) => { e.stopPropagation(); router.push(`/tasks/${t.id}`) }}
                  >
                    查看
                  </Button>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      </div>
    </Card>
  )
}
