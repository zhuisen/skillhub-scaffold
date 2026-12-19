/**
 * Local in-memory sandbox store for the pure-UI framework.
 * Zero Postgres / Redis / worker required — works immediately after `npm run dev`.
 */
import crypto from 'crypto'
import type {
  AuditLog,
  ChainEntry,
  DeviceTokenSummary,
  Notification,
  OutputFile,
  Task,
  TaskStatus,
  UiPrefs,
  User,
} from '@/types'

export interface StoredDeviceToken extends DeviceTokenSummary {
  userId: number
  tokenHash: string
}

export interface StoredUpload {
  id: string
  userId: number
  filename: string
  size: number
  mimeType: string
  uploadedAt: string
}

export interface SandboxState {
  users: User[]
  tasks: Task[]
  taskLogs: Record<string, string[]>
  taskOutputs: Record<string, OutputFile[]>
  taskChains: Record<string, ChainEntry[]>
  notifications: Notification[]
  auditLogs: AuditLog[]
  deviceTokens: StoredDeviceToken[]
  uploads: StoredUpload[]
  uiPrefsByUser: Record<number, UiPrefs>
  skillVisibility: Record<string, 'public' | 'admin_only'>
  nextId: number
}

function isoOffset(minutesAgo: number): string {
  return new Date(Date.now() - minutesAgo * 60_000).toISOString()
}

function createInitialState(): SandboxState {
  const users: User[] = [
    {
      id: 1,
      username: 'admin',
      name: '示例管理员',
      role: 'admin',
      status: 'active',
      email: 'admin@example.com',
      departmentId: 1,
      departmentName: '平台研发组',
      staffRole: 'dev',
      createdAt: isoOffset(60 * 24 * 30),
      lastActiveAt: isoOffset(2),
      avatarUrl: null,
      nameUpdatedAt: null,
    },
    {
      id: 2,
      username: 'member',
      name: '示例成员',
      role: 'user',
      status: 'active',
      email: 'member@example.com',
      departmentId: 2,
      departmentName: '数据分析组',
      staffRole: 'ops',
      createdAt: isoOffset(60 * 24 * 14),
      lastActiveAt: isoOffset(18),
      avatarUrl: null,
      nameUpdatedAt: null,
    },
  ]

  const tasks: Task[] = [
    {
      id: '202612190001',
      skill: 'example_export',
      status: 'completed',
      userId: 1,
      username: 'admin',
      name: '示例管理员',
      title: '季度 SKU 清单去重汇总',
      priority: 'normal',
      inputParams: { items: 'SKU-1001\nSKU-1002\nSKU-1003\nSKU-1004', uppercase: true, sheet_name: 'Q4明细' },
      inputFiles: null,
      outputFile: 'example_export-202612190001.csv',
      error: null,
      progress: {
        step: 3,
        total: 3,
        percent: 100,
        stepLabel: '生成导出文件',
        detail: '已去重 4 条记录并输出文件',
        itemDone: 4,
        itemTotal: 4,
        itemLabel: '条目',
        lastUpdate: isoOffset(12),
      },
      workload: { n: 4, key: '条目' },
      inputFileCount: 0,
      createdAt: isoOffset(15),
      startedAt: isoOffset(14),
      finishedAt: isoOffset(12),
      source: 'mock',
    },
    {
      id: '202612190002',
      skill: 'data_normalizer',
      status: 'processing',
      userId: 1,
      username: 'admin',
      name: '示例管理员',
      title: '多表字段清洗与标准映射',
      priority: 'high',
      inputParams: { items: 'order_2026_10\norder_2026_11\norder_2026_12', mode: 'strict' },
      inputFiles: { files: ['orders_q4.csv'] },
      outputFile: null,
      error: null,
      progress: {
        step: 2,
        total: 4,
        percent: 62,
        stepLabel: '校验与字段对齐',
        detail: '正在处理第 186 / 300 行',
        itemDone: 186,
        itemTotal: 300,
        itemLabel: '行',
        etaSeconds: 42,
        ratePerMin: 240,
        lastUpdate: isoOffset(1),
      },
      workload: { n: 300, key: '行' },
      inputFileCount: 1,
      createdAt: isoOffset(6),
      startedAt: isoOffset(5),
      finishedAt: null,
      source: 'mock',
    },
    {
      id: '202612190003',
      skill: 'sample_pipeline',
      status: 'awaiting_input',
      userId: 1,
      username: 'admin',
      name: '示例管理员',
      title: '三步示例流程 · 待人工确认筛选条件',
      priority: 'normal',
      inputParams: { items: 'item-alpha\nitem-beta\nitem-gamma', threshold: 80 },
      inputFiles: null,
      outputFile: null,
      error: null,
      progress: {
        step: 2,
        total: 3,
        percent: 66,
        stepLabel: '人工确认筛选结果',
        detail: '已完成初筛（12 项候选），等待确认后继续生成汇总',
        itemDone: 12,
        itemTotal: 12,
        itemLabel: '候选',
        lastUpdate: isoOffset(25),
      },
      workload: { n: 12, key: '候选' },
      inputFileCount: 0,
      createdAt: isoOffset(40),
      startedAt: isoOffset(38),
      finishedAt: null,
      source: 'mock',
    },
    {
      id: '202612190004',
      skill: 'report_digest',
      status: 'completed',
      userId: 2,
      username: 'member',
      name: '示例成员',
      title: '周度经营指标快报',
      priority: 'normal',
      inputParams: { range: 'last_7d', group_by: 'channel' },
      inputFiles: null,
      outputFile: 'report_digest-202612190004.md',
      error: null,
      progress: {
        step: 3,
        total: 3,
        percent: 100,
        stepLabel: '汇总完成',
        detail: '已生成 Markdown 与 CSV 摘要',
        itemDone: 28,
        itemTotal: 28,
        itemLabel: '指标',
        lastUpdate: isoOffset(90),
      },
      workload: { n: 28, key: '指标' },
      inputFileCount: 0,
      createdAt: isoOffset(95),
      startedAt: isoOffset(94),
      finishedAt: isoOffset(90),
      source: 'mock',
    },
    {
      id: '202612190005',
      skill: 'example_export',
      status: 'queued',
      userId: 2,
      username: 'member',
      name: '示例成员',
      title: '批次导出测试 #5',
      priority: 'low',
      inputParams: { items: 'A01\nA02\nA03', uppercase: false },
      inputFiles: null,
      outputFile: null,
      error: null,
      progress: {
        step: 0,
        total: 3,
        percent: 0,
        stepLabel: '排队中',
        detail: '等待本地调度器接单',
        lastUpdate: isoOffset(3),
      },
      workload: { n: 3, key: '条目' },
      inputFileCount: 0,
      createdAt: isoOffset(3),
      startedAt: null,
      finishedAt: null,
      source: 'mock',
    },
    {
      id: '202612190006',
      skill: 'data_normalizer',
      status: 'failed',
      userId: 1,
      username: 'admin',
      name: '示例管理员',
      title: '空列校验失败示例（可点重试）',
      priority: 'normal',
      inputParams: { items: 'bad_row_1\nbad_row_2', mode: 'strict' },
      inputFiles: null,
      outputFile: null,
      error: '示例报错：输入数据第 2 行缺少必填列 `id`，可调整参数后重试',
      progress: {
        step: 2,
        total: 4,
        percent: 45,
        stepLabel: '校验与字段对齐',
        detail: '字段校验未通过',
        itemDone: 1,
        itemTotal: 2,
        itemFailed: 1,
        itemLabel: '行',
        lastUpdate: isoOffset(180),
      },
      workload: { n: 2, key: '行' },
      inputFileCount: 0,
      createdAt: isoOffset(185),
      startedAt: isoOffset(184),
      finishedAt: isoOffset(180),
      source: 'mock',
    },
  ]

  const taskLogs: Record<string, string[]> = {
    202612190001: [
      `[${isoOffset(14)}] INFO  开始执行 example_export（参数：4 条记录，大写=true）`,
      `[${isoOffset(13)}] INFO  Step 1/3 解析输入完成：识别 4 条有效记录，去重后 4 条`,
      `[${isoOffset(13)}] INFO  Step 2/3 清洗转换完成：字段格式校验通过`,
      `[${isoOffset(12)}] INFO  Step 3/3 导出完成：example_export-202612190001.csv（4 行）`,
    ],
    202612190002: [
      `[${isoOffset(5)}] INFO  开始执行 data_normalizer（严格模式，共 300 行）`,
      `[${isoOffset(4)}] INFO  Step 1/4 读取结构完成，匹配 8 个标准列`,
      `[${isoOffset(1)}] INFO  Step 2/4 正在校验第 186 / 300 行…`,
    ],
    202612190003: [
      `[${isoOffset(38)}] INFO  Step 1/3 拉取候选记录 12 项`,
      `[${isoOffset(25)}] INFO  Step 2/3 进入人工确认节点，等待选择保留项`,
    ],
    202612190004: [
      `[${isoOffset(94)}] INFO  开始汇总最近 7 天示例指标（28 项）`,
      `[${isoOffset(90)}] INFO  汇总完成，已产出 Markdown 报告与 CSV 附表`,
    ],
    202612190006: [
      `[${isoOffset(184)}] INFO  Step 1/4 读取输入（2 行）`,
      `[${isoOffset(180)}] ERROR 第 2 行缺少必填列 id，中止执行`,
    ],
  }

  const taskOutputs: Record<string, OutputFile[]> = {
    202612190001: [
      { filename: 'example_export-202612190001.csv', size: 1248 },
      { filename: 'summary-202612190001.json', size: 612 },
    ],
    202612190004: [
      { filename: 'report_digest-202612190004.md', size: 2840 },
      { filename: 'metrics-202612190004.csv', size: 1520 },
    ],
  }

  const taskChains: Record<string, ChainEntry[]> = {
    202612190001: [
      { id: '202612190001', version: 1, reason: '首次执行', status: 'completed', createdAt: isoOffset(15) },
    ],
  }

  const notifications: Notification[] = [
    {
      id: 1,
      userId: 1,
      type: 'task_completed',
      title: '任务「季度 SKU 清单去重汇总」已完成',
      detail: '共导出 4 条去重记录，可前往任务详情下载产物。',
      linkType: 'task',
      linkId: '202612190001',
      read: false,
      createdAt: isoOffset(12),
    },
    {
      id: 2,
      userId: 1,
      type: 'system',
      title: '纯 UI 脚手架已升级至 v3.9.80 视觉框架',
      detail: '支持离线 Mock 与本地 SkillHub Open API 只读双模式；可在侧栏进入「API 数据浏览器」测试线上只读数据。',
      linkType: 'page',
      linkId: '/explorer',
      read: false,
      createdAt: isoOffset(30),
    },
    {
      id: 3,
      userId: 1,
      type: 'task_failed',
      title: '任务「空列校验失败示例」执行失败',
      detail: '第 2 行缺少必填列 id，可在任务详情页点重试体验交互。',
      linkType: 'task',
      linkId: '202612190006',
      read: true,
      createdAt: isoOffset(180),
    },
  ]

  const auditLogs: AuditLog[] = [
    {
      id: 1,
      actorUserId: 1,
      actorUsername: 'admin',
      action: 'auth.login',
      target: 'user:1',
      detail: '本地演示登录',
      ip: 'localhost',
      success: true,
      createdAt: isoOffset(45),
    },
    {
      id: 2,
      actorUserId: 1,
      actorUsername: 'admin',
      action: 'task.create',
      target: 'task:202612190001',
      detail: 'skill=example_export',
      ip: 'localhost',
      success: true,
      createdAt: isoOffset(15),
    },
  ]

  return {
    users,
    tasks,
    taskLogs,
    taskOutputs,
    taskChains,
    notifications,
    auditLogs,
    deviceTokens: [],
    uploads: [],
    uiPrefsByUser: {
      1: { look: { theme: 'light' }, chrome: { sidebarWidth: 224, sidebarCollapsed: false }, dash: { range: '7d' } },
      2: { look: { theme: 'light' }, chrome: { sidebarWidth: 224, sidebarCollapsed: false }, dash: { range: '7d' } },
    },
    skillVisibility: {},
    nextId: 100,
  }
}

const globalStore = globalThis as unknown as { __skillhubScaffoldStore?: SandboxState }

export function getSandboxStore(): SandboxState {
  if (!globalStore.__skillhubScaffoldStore) {
    globalStore.__skillhubScaffoldStore = createInitialState()
  }
  return globalStore.__skillhubScaffoldStore
}

export function resetSandboxStore(): SandboxState {
  globalStore.__skillhubScaffoldStore = createInitialState()
  return globalStore.__skillhubScaffoldStore
}

export function allocId(): number {
  const s = getSandboxStore()
  s.nextId += 1
  return s.nextId
}

export function generateDemoTaskId(): string {
  const d = new Date()
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
  const rand = crypto.randomBytes(8).toString('hex')
  return `${ymd}-${rand}`
}

export function appendAudit(actor: { userId: number; username: string } | null, action: string, target: string | null, detail: string | null, success = true): void {
  const store = getSandboxStore()
  store.auditLogs.unshift({
    id: allocId(),
    actorUserId: actor?.userId ?? null,
    actorUsername: actor?.username ?? null,
    action,
    target,
    detail,
    ip: 'localhost',
    success,
    createdAt: new Date().toISOString(),
  })
  if (store.auditLogs.length > 200) store.auditLogs.length = 200
}

export function createMockTask(opts: {
  user: User
  skill: string
  title?: string
  params: Record<string, unknown>
  priority?: Task['priority']
}): Task {
  const store = getSandboxStore()
  const id = generateDemoTaskId()
  const now = new Date().toISOString()
  const task: Task = {
    id,
    skill: opts.skill,
    status: 'completed',
    userId: opts.user.id,
    username: opts.user.username,
    name: opts.user.name ?? opts.user.username,
    title: opts.title?.trim() || `${opts.skill} 本地沙盒演示`,
    priority: opts.priority ?? 'normal',
    inputParams: opts.params,
    inputFiles: null,
    outputFile: `${opts.skill}-${id}.csv`,
    error: null,
    progress: {
      step: 3,
      total: 3,
      percent: 100,
      stepLabel: '本地沙盒完成',
      detail: '纯 UI 脚手架模式：已生成示例产物与日志（未触碰外部生产后端）',
      itemDone: 3,
      itemTotal: 3,
      itemLabel: '条目',
      lastUpdate: now,
    },
    workload: { n: 3, key: '条目' },
    inputFileCount: 0,
    createdAt: now,
    startedAt: now,
    finishedAt: now,
    source: 'mock',
  }
  store.tasks.unshift(task)
  store.taskLogs[id] = [
    `[${now}] INFO  [Sandbox] 收到任务提交：skill=${opts.skill}`,
    `[${now}] INFO  [Sandbox] 纯 UI 脚手架未运行真实后端，已模拟 3/3 步执行`,
    `[${now}] INFO  [Sandbox] 生成示例产物：${task.outputFile}`,
  ]
  store.taskOutputs[id] = [
    { filename: task.outputFile!, size: 960 },
    { filename: `summary-${id}.json`, size: 420 },
  ]
  store.taskChains[id] = [
    { id, version: 1, reason: '本地沙盒提交', status: 'completed', createdAt: now },
  ]
  appendAudit({ userId: opts.user.id, username: opts.user.username }, 'task.create', `task:${id}`, `skill=${opts.skill}`)
  return task
}

export function buildMockArtifactContent(taskId: string, filename: string): { content: string; contentType: string } {
  if (filename.endsWith('.json')) {
    return {
      content: JSON.stringify({ taskId, filename, mode: 'mock', generatedAt: new Date().toISOString(), rows: 4 }, null, 2),
      contentType: 'application/json; charset=utf-8',
    }
  }
  if (filename.endsWith('.md')) {
    return {
      content: `# 示例分析报告 (${taskId})\n\n> 由 skillhub-scaffold 本地沙盒生成。\n\n- 状态：已完成\n- 数据源：离线 Mock\n`,
      contentType: 'text/markdown; charset=utf-8',
    }
  }
  return {
    content: `index,item,task_id,note\n1,SKU-1001,${taskId},mock_sample\n2,SKU-1002,${taskId},mock_sample\n3,SKU-1003,${taskId},mock_sample\n`,
    contentType: 'text/csv; charset=utf-8',
  }
}

export function updateMockTaskStatus(taskId: string, status: TaskStatus, error: string | null = null): Task | null {
  const store = getSandboxStore()
  const task = store.tasks.find((t) => t.id === taskId)
  if (!task) return null
  task.status = status
  task.error = error
  if (status === 'completed' || status === 'cancelled' || status === 'failed') {
    task.finishedAt = new Date().toISOString()
  }
  return task
}
