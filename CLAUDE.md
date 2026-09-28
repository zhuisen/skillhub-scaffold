> 深层工程规范 **path-scoped** 在 `.claude/rules/`（编辑匹配文件时自动注入，是权威版本）：
> `ui-design.md`（`src/**`：设计语言 / 表单布局 / 缓存头规则）·
> `worker-pipeline.md`（`worker/**`：stage-runner / Dockerfile 白名单 / 日志进度 / 接线点）·
> `xlsx-artifacts.md`（`worker/**` + `skills/**`：xlsx 字体 / 列宽 / 打包命名）。
>
> ★ Next.js 16 不是你训练数据里的版本 —— 写任何 Next 代码前先读
> `node_modules/next/dist/docs/` 对应篇（弃用告警要当真）。

# 项目速览

这是 **skillhub-framework**：内部工具平台的脚手架。把脚本包装成带登录 / 排队 / 进度 /
产物下载 / 审计的 Web 平台，你只写业务 skill。

- 前端 `src/`：Next.js 16（App Router）。skill 表单 `/skill/<name>`、SOP 向导 `/sop/<name>`、
  任务详情 `/tasks/<id>`
- 后端 `worker/`：Celery（Python）。skill 实现在 `worker/tasks/<skill>.py`，共用件 `worker/utils/`
- skill 文档资产 `skills/<name>/`：SKILL.md（60 秒 brief + 口径定稿）、VERSION、CHANGELOG
- **示例 skill = `example_export`**（`worker/tasks/example_export.py`）：新增 skill 照它抄

## 本地开发

```bash
docker compose up -d                     # 全栈
# 或：只起依赖，前端跑本机
docker compose up -d postgres redis && npm run dev
```

- 改 worker 代码后必须重启 worker（Celery prefork **不热载**）：
  `docker compose restart worker` 或 `pkill -TERM -f "celery -A worker.celery_app"` 再拉起。
- schema 改动后：`npx drizzle-kit generate` 生成迁移，`docker compose up migrator` 应用；
  本机开发库用 `npx drizzle-kit push`。
  ★ `push` 在「同时建表 + 删表」的 diff 上会卡交互式改名消歧（无 TTY 直接报错且**什么都没应用**）。
  正解是**两步走**：① 先只加新表 push ② backfill ③ 再删旧表 push。
  验证迁移永远查 DB（`information_schema.columns`），不要信命令的 exit 0。
- worker 单测凡走到 redis 的路径**必须 stub `worker.redis_client`** —— 否则会打到本机真 Redis，
  真实 INCR 让测试按计数周期性挂。
- **派发链**：resume/创建路由传的 dispatch payload 会被丢弃，**scheduler 是从 DB 的
  `input_params` 重建参数的** —— 要传给 worker 的键必须落库。

## 验证口径（比「测试绿」更高的闸）

- **pytest 全绿 ≠ 输出对**：产出报表 / 分析类的改动，必须跑一遍真实数据看产物，别拿测试通过当交付。
- **UI 改动必须渲染比对**：tsc / lint / HTTP 200 都是编译级，看不见像素。新按钮 / 布局 /
  文案交付前要把它和同类既有控件并排看（字号 / 字重 / 行高 / 边框），做不到就明说「未做视觉验证」。
- 数据口径改动先做**负面结论探测**（源头到底有没有这个数据），别拿覆盖率当换口径的理由。

## 版本与发版

- **Release = `X.Y.Z`**（唯一会打 tag / 发布的形态）；**本地构建 = `X.Y.Z+B`**
  （`next.config.ts` 的 `BUILD_META`，发版时清空；`X.Y.Z` 停在上次 release）。
- ★ `B` 的时机 = **每次提交用户可见的本地改动**（UI / 交互 / 文案 / 产物变化都算；
  纯基建 / 测试 / 文档不算），在同一个 commit 里 +1。忘了 bump = 侧栏版本号不动，
  用户分不清本地新旧。
- 发版清单：① 本地 HEAD == origin HEAD，选号先查 tag 占用 ② 测试闸全过
  （`pytest worker/` + `npm run test:ts` + `tsc --noEmit` + 干净 `npx next build`）
  ③ bump 版本 + CHANGELOG ④ **只显式路径 `git add`**（工作树常有别的会话的 WIP，
  绝不 `git add -A`）⑤ push + tag + release ⑥ 部署 + health-check。

## 防遗忘（agent 工作纪律）

靠回忆不可靠，靠**确定性查表**：

1. **动任何 skill 前**：先扫 `skills/README.md` 速查表定位它干什么 → 再读该 skill 的 `SKILL.md`。
2. **改既有行为 / 口径前**：`grep -n "定稿" skills/*/SKILL.md .claude/rules/*.md` ——
   命中的每一条都是用户拍板过的规矩，要改必须先问，不能以「覆盖率 / 更方便」为由自行推翻。
3. **改什么 → 先读什么**：

   | 改动类型 | 必读 |
   |---|---|
   | 任何 UI | `.claude/rules/ui-design.md` + 同视觉位的既有组件（复用优先于发明） |
   | 新增 skill | `.claude/rules/worker-pipeline.md` 接线点全表 |
   | worker 多阶段 / 断点 | `.claude/rules/worker-pipeline.md` stage-runner 规则 |
   | worker 日志 / 进度 | `.claude/rules/worker-pipeline.md` 日志+进度规范（步数双侧一致） |
   | xlsx 产物 | `.claude/rules/xlsx-artifacts.md` |
   | 发版 / 部署 | 本文件「版本与发版」+ `docs/DEPLOY_VPS.md` |

## 项目偏好

- 回复用户用中文；技术名词 / 命令 / 文件名保留英文。
- **产物文件名必须带任务 id 作区分符** —— 否则用户多次下载互相覆盖，也无法反查来源任务。
- **xlsx 默认字体 = 等线**：worker 侧走 `worker/utils/xlsx_font.py::enforce_dengxian`，
  或建表时显式 `Font(name='等线')`。新增任何产 xlsx 的代码不设等线 = 打回。
- 确认弹窗一律用 `appConfirm`，禁原生 `confirm()/alert()`；日期控件禁裸 `<input type="date">`。
- 列表输入框必须带「已识别 N 个 X」蓝色计数 + 提交前 `validateListInput` 错配拦截。
- 上传入口必须支持拖拽（含整个文件夹），遍历逻辑走 `src/lib/file-drop.ts` 单一来源。
- **UI 选型先出 demo**：视觉方案做 2~4 个变体的本地 HTML 给用户挑，选定后再落码，别直接上代码猜。
