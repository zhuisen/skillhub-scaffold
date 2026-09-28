import { pgTable, serial, varchar, text, integer, timestamp, jsonb, boolean, index } from 'drizzle-orm/pg-core'

/* ── Departments ──────────────────────────────────────── */
export const departments = pgTable('departments', {
  id: serial('id').primaryKey(),
  name: varchar('name', { length: 100 }).unique().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
})

/* ── Users ────────────────────────────────────────────── */
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  username: varchar('username', { length: 50 }).unique().notNull(),
  passwordHash: varchar('password_hash', { length: 255 }).notNull(),
  role: varchar('role', { length: 20 }).default('user').notNull(),
  status: varchar('status', { length: 20 }).default('active').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  
  name: varchar('name', { length: 100 }),
  email: varchar('email', { length: 200 }),
  departmentId: integer('department_id').references(() => departments.id),
  lastActiveAt: timestamp('last_active_at'),
  /* 头像：文件落 data/avatars/<id>.<ext>，这里存对外 URL
     （/api/avatars/<id>.<ext>?v=<mtime>，带 mtime 破缓存）。 */
  avatarUrl: varchar('avatar_url', { length: 500 }),
  /* 改名节流：NULL = 从未改过（首次可改）；每次改名成功写 NOW()。节流窗口在路由里判。 */
  nameUpdatedAt: timestamp('name_updated_at'),
  /* 岗位（职能角色，与 role 的 user/admin 权限维度正交）。驱动侧栏排序等展示逻辑；
     nullable = 未分配。取值见 `src/lib/ui-constants.ts` 的 STAFF_ROLES。 */
  staffRole: varchar('staff_role', { length: 20 }),
})

/* ── Tasks ────────────────────────────────────────────── */
export const tasks = pgTable(
  'tasks',
  {
    id: varchar('id', { length: 30 }).primaryKey(),
    skill: varchar('skill', { length: 50 }).notNull(),
    status: varchar('status', { length: 20 }).default('queued').notNull(),
    userId: integer('user_id').references(() => users.id).notNull(),
    inputParams: jsonb('input_params'),
    inputFiles: jsonb('input_files'),
    outputFile: varchar('output_file', { length: 255 }),
    error: text('error'),
    progress: jsonb('progress'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    startedAt: timestamp('started_at'),
    finishedAt: timestamp('finished_at'),
    
    title: varchar('title', { length: 200 }),
    priority: varchar('priority', { length: 10 }).default('normal').notNull(),
    assignedTo: integer('assigned_to').references(() => users.id),
    deletedAt: timestamp('deleted_at'),
  },
  (t) => ({
    userCreatedIdx: index('tasks_user_created_idx').on(t.userId, t.createdAt.desc()),
    statusCreatedIdx: index('tasks_status_created_idx').on(t.status, t.createdAt.desc()),
    skillCreatedIdx: index('tasks_skill_created_idx').on(t.skill, t.createdAt.desc()),
  }),
)

/* ── Audit logs ───────────────────────────────────────── */
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    actorUserId: integer('actor_user_id').references(() => users.id),
    action: varchar('action', { length: 60 }).notNull(),
    target: varchar('target', { length: 100 }),
    detail: text('detail'),
    ip: varchar('ip', { length: 45 }),
    success: boolean('success').default(true).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => ({
    createdIdx: index('audit_logs_created_idx').on(t.createdAt.desc()),
  }),
)

/* ── Notifications ────────────────────────────────────── */
export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id).notNull(),
    type: varchar('type', { length: 30 }).notNull(),
    title: varchar('title', { length: 200 }).notNull(),
    detail: text('detail'),
    linkType: varchar('link_type', { length: 30 }),
    linkId: varchar('link_id', { length: 60 }),
    read: boolean('read').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => ({
    userReadCreatedIdx: index('notifications_user_read_created_idx').on(
      t.userId,
      t.read,
      t.createdAt.desc(),
    ),
  }),
)

/* ── Skill 可见性（超管控制 per-skill 权限）─────────────────
   v2.8.0 — 超管可把某 skill 设为「仅超管可见」。无行 = 公开（默认全员可见可跑）。
   /api/skills 按当前用户过滤 + 去 CDN 缓存；/api/skills/[name] + /api/tasks 建任务 403 拦截。 */
export const skillVisibility = pgTable('skill_visibility', {
  skill: varchar('skill', { length: 50 }).primaryKey(),
  adminOnly: boolean('admin_only').default(false).notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
})
