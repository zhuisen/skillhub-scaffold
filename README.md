# skillhub-scaffold

Web scaffold for internal tools. Login, roles, a Celery queue, resumable multi-stage jobs, live SSE progress, artifact download, and Docker Compose are already in the box. Add a business skill. The example skill is `example_export`.

MIT license.

---

# skillhub-framework

**内部工具平台的脚手架** —— 把「一堆各跑各的脚本」变成一个有登录、有权限、有排队、有进度、
有产物下载、有审计的 Web 平台。你只写业务逻辑（skill），平台部分已经就位。

从 skill-hub 抽取而来：保留全部平台能力，业务 skill / SOP / 业务表全部清空，只留一个可运行的示例。

## 它解决什么

写一个新内部工具时，真正的业务逻辑常常只占 20%，剩下 80% 每次都要重造：

| 你不用再写一遍的 | 框架里已经有 |
|---|---|
| 登录 / 会话 / 权限 | JWT + HttpOnly cookie、user/admin 角色、部门、审计日志 |
| 任务排队 | Celery + Redis，独立 scheduler 做公平调度与背压 |
| 长任务不能白跑 | StageRunner 多阶段 + 断点续跑 + 参数指纹 |
| 用户要看到「跑到哪了」 | 进度条（步进 + 元素级）、实时运行日志、SSE 推送 |
| 产物管理 | 上传、下载（Range 断点续传）、产物列表、任务概览 |
| 出问题要能自愈 | 卡死任务回收、重投断路器、任务锁防双跑、健康巡检告警 |
| 部署 | Docker Compose 全栈 + 零停机部署脚本 + 健康检查 |

## 技术栈

| 层 | 技术 |
|---|---|
| 前端 | Next.js 16（App Router）· React 19 · Tailwind CSS 4 |
| 后端 API | Next.js Route Handlers · Drizzle ORM |
| 异步任务 | Python 3.12 + Celery · FastAPI dispatch sidecar |
| 数据库 | PostgreSQL 16 |
| 队列 / 缓存 | Redis 7 |
| 鉴权 | jose JWT（HttpOnly cookie）· bcryptjs |
| 部署 | Docker Compose + Caddy |

## 快速开始

```bash
git clone <this-repo> my-platform && cd my-platform
cp .env.example .env          # 至少填 AUTH_SECRET / DISPATCH_TOKEN / DATABASE_URL

docker compose up -d          # 起全栈（含建表 migrator）
open http://localhost:3000    # 首个注册的账号自动成为管理员
```

**跑通验证**：登录后打开 `/skill/example_export`，粘三行文字提交 —— 应能看到 3 步进度条走完、
运行日志有逐条打点、产物里有一个 xlsx 可下载。这条链通了，说明前端 / DB / 队列 / worker /
产物下载全部就位。

### 只跑前端 + 数据库（不起 worker）

```bash
docker compose up -d postgres redis
npm install && npx drizzle-kit push && npm run dev
```

## 目录结构

```
src/                     Next.js 前端 + API
├── app/(auth)/          登录
├── app/(app)/           dashboard / skills / skill/[name] / sops / tasks / tasks/[id]
│                        / notifications / profile / admin/*
├── app/api/             auth · tasks · skills · sops · upload · users · admin · notifications
├── components/          ui/（设计系统）· chrome/（侧栏页头）· task/ · skill/ · sop/
└── lib/                 auth · db · redis · audit · task-* · skills-registry · sops-registry

worker/                  Celery worker
├── celery_app.py            Celery 配置 + beat 定时任务
├── scheduler.py             调度 sidecar：公平派发 + 背压 + 卡死自愈
├── stage_runner.py          多阶段 / 断点续跑 / 任务锁 / 参数指纹
├── progress.py              进度上报（步进 / 元素级 / 子任务 / ETA）
├── tasks/dispatch.py        ★ 新增 skill 在这里登记 TASK_MAP
├── tasks/example_export.py  ★ 示例 skill（照它抄）
└── utils/                   通用件（文件名、xlsx 字体、图片压缩）

skills/                  skill 文档资产（SKILL.md / README / CHANGELOG / VERSION）
├── _template/           新 skill 起手模板
└── example_export/      示例

.claude/rules/           工程规范（Claude Code 编辑匹配文件时自动注入）
├── ui-design.md         设计语言、表单布局、缓存头规则
├── worker-pipeline.md   stage-runner 规则、日志进度规范、新增 skill 接线点
└── xlsx-artifacts.md    xlsx 产物规范（字体 / 列宽 / 打包命名）
```

## 加一个自己的 skill

1. 复制 `worker/tasks/example_export.py` 改成你的逻辑
2. `worker/tasks/dispatch.py` 加 import + `TASK_MAP` 一行
3. `src/lib/skills-registry.ts` 加卡片和表单字段
4. `src/lib/ui-constants.ts` 加 `SKILL_UI_META` + `SKILL_EMOJI`
5. `src/components/task/progress-steps.tsx` 加 `SKILL_STEPS`（**步数必须等于 worker 的 `TOTAL_STEPS`**）
6. `worker/tests/test_dispatch_guard.py` 的 stub 列表加一行
7. `skills/<name>/` 从 `_template/` 复制文档
8. 若 worker 要进程内 import 自己的 `code/`：`Dockerfile.worker` 加 COPY

完整清单和每条的理由见 `.claude/rules/worker-pipeline.md`。这些不变量有测试守着
（`pytest worker/`），漏登记会在测试就红，不用等线上炸。

## 验证

```bash
npm run typecheck                # tsc --noEmit
npm run test:ts                  # 前端单测
python3 -m pytest worker/ -q     # worker 测试
npx next build                   # 生产构建
bash scripts/health-check.sh     # 部署后健康检查
```

## 部署

```bash
sudo bash scripts/vps-bootstrap.sh                      # 新机器初始化（Docker / 防火墙 / fail2ban）
sudo bash scripts/safe-deploy.sh --prod --wait --yes    # 零停机部署（等在途任务跑完）
```

细节见 `docs/DEPLOY_VPS.md`、`docs/safe-deploy.md`、`docs/CLOUDFLARE_TUNNEL.md`。

## 框架里**没有**、需要你按项目补的

- **外部凭证池**：原项目有一整套 cookie / API key 池（健康探测、日配额、跨用户借用、
  lane 级锁）。那套是为特定外部平台建的，框架版**故意没带**。要抓外部服务的项目，
  在 `src/app/api/tasks/route.ts` 的凭证注入点按注释接自己的实现
  （关键约束都写在注释里：注入键要以 `_` 开头、必须落库）。
- **具体的 SOP**：SOP 的壳（注册表、stepper 组件、任务 rail、resume 路由）都在，
  但没有具体 SOP。`src/lib/sops-registry.ts` 里留了注释掉的模板。

## 约定

- UI 文案 / 文档用中文；技术名词、命令、文件名保留英文。
- 版本号：**Release = `X.Y.Z`**（只有它打 tag / 发布）；本地构建 = `X.Y.Z+B`
  （`next.config.ts` 的 `BUILD_META`，发版时清空）。

## License

[MIT](LICENSE)
